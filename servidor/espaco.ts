import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { aplicar, normalizar, type OpEntrada } from '../src/operacoes.ts';
import { ehDocumento, novoId, resumir, type Biblioteca, type Pasta, type Quadro } from '../src/tipos.ts';
import { DOCUMENTO_MUDOU, Falha, ID, nomePasta, validar } from './dados.ts';
import { Eventos } from './eventos.ts';
import type { Autorizacao } from './google.ts';
import type { Drive } from './drive.ts';

const LEGADO = path.resolve(import.meta.dirname, '..', 'quadros');
const NAO_ENCONTRADO = 'Quadro indisponível. A sessão temporária pode ter terminado.';
const DURACAO = 12 * 60 * 60 * 1000;

async function local(id: string): Promise<Quadro | null> {
  if (!ID.test(id)) return null;
  try {
    const q = JSON.parse(await fs.readFile(path.join(LEGADO, id + '.json'), 'utf8'));
    return { ...validar(q), id, atualizadoEm: q.atualizadoEm, armazenamento: 'local', versao: 'local' };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Falha(422, 'Não foi possível ler o quadro local. O original foi preservado.');
  }
}

// Uma biblioteca por sessão do navegador.
export class Espaco {
  chave = randomBytes(32).toString('hex');
  visto = Date.now();
  eventos = new Eventos();
  aberto: string | null = null;
  drive?: Drive;
  login?: Autorizacao;
  private rascunhos = new Map<string, Quadro>();
  private pastas = new Map<string, Pasta>();
  private fila: Promise<unknown> = Promise.resolve();

  enfileirar<T>(tarefa: () => Promise<T>): Promise<T> {
    const proxima = this.fila.then(tarefa, tarefa);
    this.fila = proxima.catch(() => undefined);
    return proxima;
  }

  sair() {
    this.drive?.google.sair();
    this.drive = undefined;
    this.login = undefined;
    this.aberto = null;
    this.eventos.emitir({ tipo: 'sessao' });
  }

  async listar(): Promise<Biblioteca> {
    const b: Biblioteca = { pastas: [...this.pastas.values()], quadros: [...this.rascunhos.values()].map(resumir) };
    {
      const nomes = (await fs.readdir(LEGADO).catch(() => [] as string[])).filter((f) => f.endsWith('.json'));
      const locais = await Promise.allSettled(nomes.map((f) => local(f.slice(0, -5))));
      for (const l of locais) {
        if (l.status === 'rejected') b.aviso = 'Um quadro local não pôde ser aberto. O arquivo original foi preservado.';
        else if (l.value && !this.rascunhos.has(l.value.id)) b.quadros.push(resumir(l.value));
      }
    }
    if (this.drive) {
      try {
        const nuvem = await this.drive.listar();
        b.pastas.push(...nuvem.pastas);
        b.quadros.push(...nuvem.quadros);
      } catch (erro) {
        b.aviso = erro instanceof Falha ? erro.message : 'O Drive não respondeu. Tente atualizar a lista.';
      }
    }
    b.quadros.sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
    b.pastas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    return b;
  }

  async ler(id: string): Promise<Quadro> {
    if (!ID.test(id)) throw new Falha(400, 'Identificador inválido.');
    const q = this.rascunhos.get(id) ?? (this.drive?.tem(id)
      ? await this.drive.ler(id) : await local(id));
    if (!q) throw new Falha(404, NAO_ENCONTRADO);
    return q;
  }

  private async gravar(q: Quadro, criar = false): Promise<Quadro> {
    const novo = { ...q, ...validar(q), atualizadoEm: new Date().toISOString() };
    if (novo.armazenamento === 'drive') {
      if (!this.drive) throw new Falha(401, 'Entre com o Google para salvar no Drive.');
      return this.drive.gravar(novo, criar);
    }
    if (novo.pastaId && !this.pastas.has(novo.pastaId)) throw new Falha(404, 'Pasta temporária não encontrada.');
    // Editar um arquivo antigo cria uma cópia em memória. O original nunca é sobrescrito.
    novo.armazenamento = 'temporario';
    novo.versao = novoId();
    this.rascunhos.set(q.id, novo);
    return novo;
  }

  async criar(dados: unknown, abrir: boolean, pastaId?: string, temporario = false) {
    const conteudo = validar(dados);
    const armazenamento = this.drive && !temporario ? 'drive' : 'temporario';
    const q = await this.gravar({ ...conteudo, id: novoId(), armazenamento, pastaId, atualizadoEm: '' }, true);
    this.eventos.emitir({ tipo: 'lista' });
    if (abrir) {
      this.aberto = q.id;
      this.eventos.emitir({ tipo: 'abrir', quadroId: q.id });
    }
    return q;
  }

  async salvar(id: string, dados: Quadro, origem: string) {
    const antes = await this.ler(id);
    if (dados.versao !== antes.versao) {
      throw new Falha(409, 'O quadro mudou em outra tela. Baixe suas alterações antes de reabrir.');
    }
    const q = await this.gravar({ ...antes, ...validar(dados) });
    this.eventos.emitir({ tipo: 'salvo', quadroId: id, origem });
    if (antes.nome !== q.nome || antes.armazenamento !== q.armazenamento) this.eventos.emitir({ tipo: 'lista' });
    return resumir(q);
  }

  async aplicar(id: string, entradas: OpEntrada[], origem: string) {
    const q = await this.ler(id);
    const operacoes = normalizar(q, entradas);
    const quadro = await this.gravar({ ...q, ...aplicar(q, operacoes) });
    this.aberto = id;
    this.eventos.emitir({ tipo: 'operacoes', quadroId: id, operacoes, origem, versao: quadro.versao! });
    this.eventos.emitir({ tipo: 'lista' });
    return { quadro, operacoes };
  }

  // A escrita de um agente leva a revisão que ele leu. Edições feitas depois nunca são sobrescritas.
  async escreverBlocos(id: string, blocos: unknown, versao: unknown, origem: string) {
    const antes = await this.ler(id);
    if (!ehDocumento(antes.tipo)) throw new Falha(400, 'Este quadro não é um documento.');
    if (versao !== antes.versao) throw new Falha(409, DOCUMENTO_MUDOU);
    const q = await this.gravar({ ...antes, blocos: blocos as Quadro['blocos'] });
    this.aberto = id;
    this.eventos.emitir({ tipo: 'salvo', quadroId: id, origem });
    this.eventos.emitir({ tipo: 'lista' });
    this.eventos.emitir({ tipo: 'abrir', quadroId: id });
    return resumir(q);
  }

  async mover(id: string, pastaId?: string, paraDrive = false) {
    const q = await this.ler(id);
    if (paraDrive && !this.drive) throw new Falha(401, 'Entre com o Google antes de salvar no Drive.');
    if (paraDrive && q.armazenamento !== 'drive') {
      // Só remova o rascunho depois de confirmar a gravação. Arquivos antigos continuam no Mac.
      const salvo = await this.criar(q, false, pastaId);
      this.rascunhos.delete(id);
      this.eventos.emitir({ tipo: 'lista' });
      return salvo;
    }
    const salvo = await this.gravar({ ...q, pastaId });
    this.eventos.emitir({ tipo: 'lista' });
    this.eventos.emitir({ tipo: 'salvo', quadroId: id, origem: 'pasta' });
    return salvo;
  }

  async apagar(id: string) {
    const q = await this.ler(id);
    if (q.armazenamento === 'drive') await this.drive!.apagar(id);
    else if (q.armazenamento === 'local') {
      const lixeira = path.join(LEGADO, '.lixeira');
      await fs.mkdir(lixeira, { recursive: true });
      await fs.rename(path.join(LEGADO, id + '.json'), path.join(lixeira, id + '-' + Date.now() + '.json'));
    } else this.rascunhos.delete(id);
    if (this.aberto === id) this.aberto = null;
    this.eventos.emitir({ tipo: 'lista' });
  }

  async pasta(id: string | undefined, valor: unknown, temporaria = false) {
    const nuvem = id ? !this.pastas.has(id) : !!this.drive && !temporaria;
    if (nuvem && !this.drive) throw new Falha(404, 'Pasta não encontrada.');
    const nome = id && valor === null ? null : nomePasta(valor);
    let pasta: Pasta | undefined;
    if (nome) {
      const lista = nuvem ? (await this.drive!.listar()).pastas : [...this.pastas.values()];
      if (lista.some((p) => p.id !== id && p.nome.localeCompare(nome, 'pt-BR', { sensitivity: 'base' }) === 0)) {
        throw new Falha(409, 'Já existe uma pasta com este nome.');
      }
    }
    if (id && nuvem) await this.drive!.alterarPasta(id, nome);
    else if (nome === null) {
      if ([...this.rascunhos.values()].some((q) => q.pastaId === id)) throw new Falha(409, 'Mova os quadros antes de remover a pasta.');
      this.pastas.delete(id!);
    } else if (nuvem) pasta = await this.drive!.criarPasta(nome);
    else {
      pasta = { id: id ?? novoId(), nome, armazenamento: 'temporario' };
      this.pastas.set(pasta.id, pasta);
    }
    this.eventos.emitir({ tipo: 'lista' });
    return pasta;
  }
}

// Uma recarga de configuração do Vite reavalia os módulos no mesmo processo.
// Conserve a biblioteca por projeto, sem gravar os rascunhos ou o login no disco.
type Memoria = { sessoes: Map<string, Espaco>; atual?: Espaco; antesDaPrimeiraTela?: Espaco };
const chaveMemoria = Symbol.for('fluxos.espacos.' + LEGADO);
const processo = globalThis as typeof globalThis & { [k: symbol]: Memoria | undefined };
const memoria: Memoria = processo[chaveMemoria] ??= { sessoes: new Map() };
const { sessoes } = memoria;
for (const e of sessoes.values()) Object.setPrototypeOf(e, Espaco.prototype);

function expirar() {
  for (const [id, e] of sessoes) {
    if (e.eventos.ativo || Date.now() - e.visto < DURACAO) continue;
    e.sair();
    sessoes.delete(id);
    if (memoria.atual === e) memoria.atual = undefined;
    if (memoria.antesDaPrimeiraTela === e) memoria.antesDaPrimeiraTela = undefined;
  }
}

export function ativar(e: Espaco) {
  memoria.atual = e;
}

export function espaco(req: IncomingMessage, res: ServerResponse) {
  expirar();
  const origem = req.headers['x-origem'];
  const cli = !req.headers.origin && !req.headers['sec-fetch-site'] && !req.headers['sec-fetch-dest'];
  if (cli && (origem === 'mcp' || origem === 'ia')) {
    const chave = String(req.headers['x-fluxos-sessao'] ?? '');
    if (chave && !sessoes.has(chave)) throw new Falha(401, 'A sessão do editor terminou.');
    const e = chave ? sessoes.get(chave)! : (memoria.atual ??= memoria.antesDaPrimeiraTela ??= new Espaco());
    sessoes.set(e.chave, e);
    e.visto = Date.now();
    return e;
  }
  const id = /(?:^|;\s*)fluxos=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
  let e = id && sessoes.get(id);
  if (!e) {
    e = memoria.antesDaPrimeiraTela ?? new Espaco();
    memoria.antesDaPrimeiraTela = undefined;
    sessoes.set(e.chave, e);
    res.setHeader('Set-Cookie', 'fluxos=' + e.chave + '; HttpOnly; SameSite=Lax; Path=/');
  }
  e.visto = Date.now();
  return e;
}

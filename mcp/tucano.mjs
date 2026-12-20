// O conector roda no computador do Tucano. Só ele vê a pasta da equipe.
// O serviço de desenho recebe uma cópia somente para exibição e não é o armazenamento.
import { lstat, mkdir, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, dirname, resolve } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { DOCUMENTO_MUDOU, validar, nomePasta, ID } from '../servidor/dados.ts';
import { aplicar, normalizar } from '../src/operacoes.ts';
import { documento, ehDocumento } from '../src/tipos.ts';

export function conectorTucano(base, publicar) {
  let fila = Promise.resolve();
  let aberto = null;

  async function pasta() {
    if (!base || !isAbsolute(base) || resolve(base) !== base || !await lstat(join(base, 'tucano.db')).then((s) => s.isFile(), () => false)) {
      throw Error('A pasta da equipe do Tucano não está disponível. Nenhum arquivo foi criado.');
    }
    const nuvem = join(homedir(), '.capivara-web');
    if (base === nuvem || base.startsWith(nuvem + '/')) {
      if ((await stat(nuvem)).dev === (await stat(dirname(nuvem))).dev) {
        throw Error('O volume do Capivara não está montado. Abra a equipe antes de salvar.');
      }
    }
    const raiz = join(await realpath(base), 'fluxos');
    await mkdir(raiz, { recursive: true, mode: 0o700 });
    if (await realpath(raiz) !== raiz) throw Error('A pasta de fluxos não pode ser um atalho.');
    return raiz;
  }

  async function ler(arq, padrao) {
    try {
      if (!(await lstat(arq)).isFile()) throw Error('Arquivo de fluxo inválido.');
      return JSON.parse(await readFile(arq, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT' && padrao !== undefined) return padrao;
      if (e.code === 'ENOENT') throw Error('Quadro não encontrado nesta equipe.');
      throw e;
    }
  }

  async function gravar(arq, conteudo) {
    const tmp = arq + '.' + randomUUID() + '.tmp';
    await writeFile(tmp, JSON.stringify(conteudo, null, 2), { flag: 'wx', mode: 0o600 });
    await rename(tmp, arq);
  }

  async function executar(caminho, init) {
    const dir = await pasta();
    const dados = init.body ? JSON.parse(init.body) : {};
    const [grupo, id, sub] = caminho.split('/').slice(2);
    if (id && !ID.test(id)) throw Error('Identificador inválido.');
    const arquivo = (chave) => join(dir, chave + '.json');
    const pastas = await ler(join(dir, '.pastas.json'), []);
    const listar = async () => {
      const nomes = (await readdir(dir)).filter((f) => f.endsWith('.json') && ID.test(f.slice(0, -5)));
      const lista = await Promise.all(nomes.map(async (f) => {
        const { nome, atualizadoEm, pastaId, tipo } = await ler(join(dir, f));
        return { id: f.slice(0, -5), nome, atualizadoEm, pastaId, armazenamento: 'Tucano', tipo };
      }));
      return lista.sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
    };
    if (grupo === 'aberto') return { quadroId: aberto ?? (await listar())[0]?.id ?? null };
    if (grupo === 'pastas') {
      if (!init.method) return pastas;
      const nome = nomePasta(dados.nome);
      if (pastas.some((p) => !p.nome.localeCompare(nome, 'pt-BR', { sensitivity: 'base' }))) throw Error('Pasta já existe.');
      const nova = { id: randomUUID(), nome };
      await gravar(join(dir, '.pastas.json'), [...pastas, nova]);
      return nova;
    }
    if (grupo !== 'quadros') throw Error('Operação indisponível para o Tucano.');
    if (dados.pastaId && !pastas.some((p) => p.id === dados.pastaId)) throw Error('Pasta não encontrada.');
    if (!id && !init.method) return listar();
    if (id && !init.method) return documento(await ler(arquivo(id)));
    const q = id ? await ler(arquivo(id)) : {
      id: randomUUID(), nome: dados.nome || 'Sem título', tipo: dados.tipo, nodes: [], edges: [], pastaId: dados.pastaId,
      ...(dados.blocos !== undefined && { blocos: dados.blocos }), armazenamento: 'Tucano', painel: randomBytes(18).toString('hex'),
    };
    if (id && q.id !== id) throw Error('O identificador do quadro diverge do arquivo.');
    let operacoes;
    if (sub === 'operacoes') {
      operacoes = normalizar(q, dados.operacoes);
      Object.assign(q, aplicar(q, operacoes));
    } else if (sub === 'mover') q.pastaId = dados.pastaId;
    else if (sub === 'blocos') {
      if (!ehDocumento(q.tipo)) throw Error('Este quadro não é um documento.');
      // A equipe não guarda revisão: a data da última gravação faz esse papel.
      if (dados.versao !== q.atualizadoEm) throw Error(DOCUMENTO_MUDOU);
      q.blocos = dados.blocos;
    } else if (sub === 'mostrar' && ehDocumento(q.tipo)) {
      throw Error('O painel da conversa mostra fluxogramas e mapas mentais. Para um documento, use ler_documento e responda no chat.');
    } else if (id && sub !== 'mostrar') throw Error('Operação inválida.');
    if (sub !== 'mostrar') {
      Object.assign(q, validar(q));
      q.atualizadoEm = new Date().toISOString();
      await gravar(arquivo(q.id), q);
    }
    if (dados.abrir !== false) aberto = q.id;
    // O painel desenha só quadros de desenho. Um documento fica na equipe e é lido pelo agente.
    if (ehDocumento(q.tipo)) return { ...documento(q), armazenamento: 'Tucano', pastaId: q.pastaId };
    const aoVivo = await publicar({ ref: q.painel, quadro: documento(q) }).catch(() => false);
    const vista = { painel: q.painel, indisponivel: !aoVivo };
    return operacoes ? { quadro: documento(q), operacoes, ...vista } : { ...q, ...vista };
  }
  return (caminho, init = {}) => {
    const tarefa = fila.then(() => executar(caminho, init));
    fila = tarefa.catch(() => {});
    return tarefa;
  };
}

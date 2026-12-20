import { randomUUID } from 'node:crypto';
import { TIPOS_QUADRO, documento, novoId, type Biblioteca, type Pasta, type Quadro, type QuadroResumo, type TipoQuadro } from '../src/tipos.ts';
import { Falha, ID, MAX_BYTES, validar } from './dados.ts';
import type { Google } from './google.ts';

const API = '/drive/v3/files';
const PASTA = 'application/vnd.google-apps.folder';
const CAMPOS = 'id,name,mimeType,modifiedTime,appProperties,parents,version,trashed,size,webViewLink';
const TAG = "appProperties has { key='fluxos' and value='v1' }";
type Arquivo = {
  id: string; name: string; parents?: string[]; version: string; modifiedTime: string;
  mimeType: string; appProperties?: { fluxos?: string; tipo?: string; chave?: string; modo?: string };
  trashed?: boolean; size?: string; webViewLink?: string;
};
const marca = (tipo: string, chave?: string, modo?: TipoQuadro) => ({ fluxos: 'v1', tipo, chave, ...(modo && { modo }) });
const json = (data: unknown) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
const titulo = (nome: string) => nome.replace(/[\\/\u0000-\u001f]/g, '-').trim() + '.fluxos.json';
const conflito = () => new Falha(409, 'Este quadro mudou em outro lugar. Baixe suas alterações ou reabra o quadro.');
const semPasta = () => new Falha(404, 'A pasta não existe mais. Atualize a lista de quadros.');

// Usa o ID do app apenas como chave. O ID real e o pai são descobertos em arquivos marcados, nunca aceitos do cliente.
export class Drive {
  google: Google;
  private raiz!: Arquivo;
  private pastas = new Map<string, Arquivo>();
  private arquivos = new Map<string, Arquivo>();
  private constructor(g: Google) { this.google = g; }
  get link() { return this.raiz.webViewLink; }

  static async conectar(g: Google) {
    const drive = new Drive(g);
    const [raiz] = await drive.buscar(`${TAG} and appProperties has { key='tipo' and value='raiz' } and mimeType='${PASTA}'`);
    drive.raiz = raiz ?? await drive.novaPasta('Fluxos');
    await drive.listar();
    return drive;
  }

  private async buscar(q: string) {
    const itens: Arquivo[] = [];
    let token = '';
    do {
      const params = new URLSearchParams({
        q: 'trashed=false and ' + q, spaces: 'drive', fields: `nextPageToken,files(${CAMPOS})`,
        pageSize: '1000', orderBy: 'createdTime', ...(token && { pageToken: token }),
      });
      const res = await this.google.pedir(API + '?' + params);
      const pag = await res.json();
      itens.push(...pag.files);
      token = pag.nextPageToken;
    } while (token);
    return itens;
  }

  private async novaPasta(nome: string, chave?: string): Promise<Arquivo> {
    const res = await this.google.pedir(API + '?fields=' + CAMPOS, {
      method: 'POST', ...json({ name: nome, mimeType: PASTA, appProperties: marca(chave ? 'pasta' : 'raiz', chave),
        parents: [chave ? this.raiz.id : 'root'] }),
    });
    return res.json();
  }

  private pai(pastaId?: string) {
    if (!pastaId) return this.raiz.id;
    const pai = this.pastas.get(pastaId);
    if (!pai) throw semPasta();
    return pai.id;
  }

  private resumo(a: Arquivo): QuadroResumo {
    const pai = a.parents?.[0];
    const pastaId = [...this.pastas].find(([, p]) => p.id === pai)?.[0];
    const modo = a.appProperties?.modo;
    return { id: a.appProperties!.chave!, nome: a.name.replace(/\.fluxos\.json$/i, ''),
      atualizadoEm: a.modifiedTime, armazenamento: 'drive', pastaId, versao: a.version,
      ...(modo && Object.hasOwn(TIPOS_QUADRO, modo) && { tipo: modo as TipoQuadro }) };
  }

  async listar(): Promise<Biblioteca> {
    const itens = await this.buscar(TAG);
    const pastas = new Map<string, Arquivo>();
    const arquivos = new Map<string, Arquivo>();
    const pais = new Set([this.raiz.id]);
    for (const a of itens) {
      const { chave, tipo } = a.appProperties ?? {};
      if (tipo === 'pasta' && a.mimeType === PASTA && chave && ID.test(chave) && a.parents?.[0] === this.raiz.id && !pastas.has(chave)) {
        pastas.set(chave, a);
        pais.add(a.id);
      }
    }
    for (const a of itens) {
      const { chave, tipo } = a.appProperties ?? {};
      if (tipo === 'quadro' && a.mimeType === 'application/json' && chave && ID.test(chave) && pais.has(a.parents?.[0] ?? '') && !arquivos.has(chave)) {
        arquivos.set(chave, a);
      }
    }
    this.pastas = pastas;
    this.arquivos = arquivos;
    return {
      pastas: [...pastas].map(([id, p]) => ({ id, nome: p.name, armazenamento: 'drive' })),
      quadros: [...arquivos.values()].map((a) => this.resumo(a)),
    };
  }

  async criarPasta(nome: string): Promise<Pasta> {
    const id = novoId();
    this.pastas.set(id, await this.novaPasta(nome, id));
    return { id, nome, armazenamento: 'drive' };
  }

  async alterarPasta(id: string, nome: string | null) {
    const pasta = this.pastas.get(id);
    if (!pasta) throw semPasta();
    if (nome === null && (await this.buscar(`'${pasta.id}' in parents`)).length) {
      throw new Falha(409, 'Mova os quadros para outra pasta antes de removê-la.');
    }
    const res = await this.google.pedir(`${API}/${pasta.id}?fields=${CAMPOS}`, {
      method: 'PATCH', ...json(nome === null ? { trashed: true } : { name: nome }),
    });
    if (nome === null) this.pastas.delete(id);
    else this.pastas.set(id, await res.json());
  }

  tem(id: string) { return this.arquivos.has(id); }

  private async conferir(id: string, versao?: string) {
    const a = this.arquivos.get(id);
    if (!a) throw new Falha(404, 'Quadro não encontrado no Drive.');
    const res = await this.google.pedir(`${API}/${a.id}?fields=${CAMPOS}`);
    const meta: Arquivo = await res.json();
    if (meta.trashed || meta.appProperties?.chave !== id || meta.appProperties.tipo !== 'quadro' ||
        meta.appProperties.fluxos !== 'v1' || !meta.parents?.includes(this.pai(this.resumo(meta).pastaId)) ||
        (versao && meta.version !== versao)) throw conflito();
    if (Number(meta.size) > MAX_BYTES) throw new Falha(413, 'O arquivo do Drive ultrapassa 4 MB.');
    this.arquivos.set(id, meta);
    const etag = res.headers.get('etag');
    const headers = new Headers();
    if (etag) headers.set('If-Match', etag);
    return { meta, headers };
  }

  async ler(id: string): Promise<Quadro> {
    const { meta, headers } = await this.conferir(id);
    const res = await this.google.pedir(`${API}/${meta.id}?alt=media`, { headers });
    const corpo = await res.text();
    let dados;
    try { dados = validar(JSON.parse(corpo)); }
    catch { throw new Falha(422, 'O arquivo do Drive não é um quadro válido do Fluxos.'); }
    const { tipo: _etiqueta, ...resumo } = this.resumo(meta);
    return { ...dados, ...resumo };
  }

  async gravar(q: Quadro, criar = false): Promise<Quadro> {
    const pai = this.pai(q.pastaId);
    const anterior = criar ? null : await this.conferir(q.id, q.versao);
    const params = new URLSearchParams({ uploadType: 'multipart', fields: CAMPOS });
    if (anterior && anterior.meta.parents?.[0] !== pai) {
      params.set('addParents', pai);
      params.set('removeParents', anterior.meta.parents!.join(','));
    }
    const metadados = { name: titulo(q.nome), appProperties: marca('quadro', q.id, q.tipo ?? 'fluxo'),
      ...(criar && { parents: [pai], mimeType: 'application/json' }) };
    const borda = 'fluxos_' + randomUUID();
    const body = [metadados, documento(q)].map((parte) =>
      `--${borda}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(parte)}\r\n`).join('') + `--${borda}--\r\n`;
    const headers = anterior?.headers ?? new Headers();
    headers.set('Content-Type', 'multipart/related; boundary=' + borda);
    const caminho = '/upload' + API + (anterior ? '/' + anterior.meta.id : '');
    const res = await this.google.pedir(caminho + '?' + params, { method: criar ? 'POST' : 'PATCH', headers, body });
    const meta: Arquivo = await res.json();
    if (!meta.id || meta.appProperties?.chave !== q.id || meta.parents?.[0] !== pai) {
      throw new Falha(502, 'O Drive não confirmou o arquivo de destino. Atualize a lista.');
    }
    this.arquivos.set(q.id, meta);
    return { ...q, ...this.resumo(meta) };
  }

  async apagar(id: string) {
    const { meta, headers } = await this.conferir(id, this.arquivos.get(id)?.version);
    headers.set('Content-Type', 'application/json');
    await this.google.pedir(`${API}/${meta.id}?fields=trashed`,
      { method: 'PATCH', headers, body: JSON.stringify({ trashed: true }) });
    this.arquivos.delete(id);
  }
}

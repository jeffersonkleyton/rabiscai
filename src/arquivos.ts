import { documento, type Quadro } from './tipos.ts';
import { desenho } from './revisao.ts';

type Tipo = { description: string; accept: Record<string, string[]> };
type Escolha = { types: Tipo[]; suggestedName?: string; multiple?: false; id: string };
type JanelaArquivos = Window & {
  showOpenFilePicker?: (opcoes: Escolha) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (opcoes: Escolha) => Promise<FileSystemFileHandle>;
};
export type ArquivoAberto = { arquivo: File; acesso?: FileSystemFileHandle };
export type Vinculo = { acesso: FileSystemFileHandle; alterado: number; tamanho: number; nome: string; desenho: string };
export type Arquivos = Map<string, Vinculo>;

const filtro: Escolha = {
  id: 'fluxos',
  types: [{ description: 'Arquivo editável do Rabiscaí', accept: { 'application/json': ['.json', '.fluxos'] } }],
};
const abrirTambem = { description: 'Texto em Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } };
export const markdown = (nome: string) => /\.(?:md|markdown)$/i.test(nome);
export const limite = 4 * 1024 * 1024;
const bloqueado = (e: unknown) => e instanceof DOMException && ['SecurityError', 'NotAllowedError'].includes(e.name);
export const cancelou = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';
export const nomeArquivo = (nome: string) =>
  (nome.trim().replace(/[\\/\u0000-\u001f:*?"<>|]+/g, '-').replace(/\.(?:fluxos\.)?json$|\.fluxos$/i, '').slice(0, 165) || 'fluxo');
export function arquivoEditavel(q: Quadro) {
  const arquivo = new Blob([JSON.stringify(documento(q))], { type: 'application/json' });
  if (arquivo.size > limite) throw Error('O fluxo passa de 4 MB. Reduza o tamanho antes de salvar o arquivo editável.');
  return arquivo;
}

// A cópia que vai para a sessão não precisa de IDs de arquivo, referências privadas do painel ou pastas da equipe.
export function prepararImportacao(dados: unknown, arquivo: string) {
  const d = dados as Record<string, unknown> | null;
  if (!d || typeof d.nome !== 'string' || !Array.isArray(d.nodes) || !Array.isArray(d.edges)) {
    throw Error('Este arquivo não é um fluxo. Escolha um documento .fluxos.json salvo pelo Rabiscaí.');
  }
  const interno = Object.hasOwn(d, 'painel') || d.armazenamento === 'Tucano' ||
    (typeof d.id === 'string' && arquivo === d.id + '.json');
  return { interno, conteudo: { nome: d.nome, ...(d.tipo !== undefined && { tipo: d.tipo }), nodes: d.nodes, edges: d.edges, viewport: d.viewport,
    ...(d.blocos !== undefined && { blocos: d.blocos }) } };
}

export async function escolherArquivo(): Promise<ArquivoAberto | undefined> {
  const navegador = window as JanelaArquivos;
  if (!navegador.showOpenFilePicker) return;
  try {
    const [acesso] = await navegador.showOpenFilePicker({ ...filtro, types: [...filtro.types, abrirTambem], multiple: false });
    if (!acesso) throw new DOMException('Cancelado', 'AbortError');
    return { acesso, arquivo: await acesso.getFile() };
  } catch (e) {
    if (!bloqueado(e)) throw e;
  }
}

export function vinculo(acesso: FileSystemFileHandle, arquivo: File, q: Quadro): Vinculo {
  return { acesso, alterado: arquivo.lastModified, tamanho: arquivo.size, nome: q.nome, desenho: desenho(q) };
}

// Os identificadores de acesso pertencem só a esta aba. Nunca entram no quadro nem seguem para o MCP.
export async function salvarArquivo(q: Quadro, anterior?: Vinculo): Promise<Vinculo | undefined> {
  const navegador = window as JanelaArquivos;
  const arquivo = arquivoEditavel(q);
  let acesso = anterior?.acesso;
  if (!acesso) {
    if (!navegador.showSaveFilePicker) return;
    try {
      acesso = await navegador.showSaveFilePicker({ ...filtro, suggestedName: nomeArquivo(q.nome) + '.fluxos.json' });
    } catch (e) {
      if (bloqueado(e)) return;
      throw e;
    }
  }
  if (!/\.(json|fluxos)$/i.test(acesso.name)) throw Error('Use a extensão .fluxos.json para poder reabrir o fluxo.');
  if (anterior) {
    const atual = await acesso.getFile().catch(() => null);
    if (!atual || atual.lastModified !== anterior.alterado || atual.size !== anterior.tamanho) {
      throw Error('O arquivo mudou fora do Rabiscaí ou foi movido. Use Baixar → Salvar como para guardar outra cópia.');
    }
  }
  const destino = await acesso.createWritable();
  try {
    await destino.write(arquivo);
    await destino.close();
  } catch (e) {
    await destino.abort().catch(() => undefined);
    throw e;
  }
  return vinculo(acesso, await acesso.getFile(), q);
}

import { lotes, principais } from './lotes.ts';

// A tabela das divisões basta para exibir um quadro. O índice de busca é carregado à parte.
export type Desenho = [caminho: string, largura: number, preenchimento: 0 | 1 | 2][];
export type Lote = Record<string, Desenho>;
const destaques = new Set(principais);

export function arquivoDoIcone(id: string) {
  const lote = destaques.has(id) ? lotes[0] : lotes.find(([fim], i) => i > 0 && id <= fim);
  if (!lote) throw Error('Ícone desconhecido.');
  return lote[1] + '.json';
}

export function nomeBasico(id: string) {
  const nome = id.replace(/^[^:]+:/, '').replace(/^brand-/, '').replaceAll('-', ' ');
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

export function colecaoDe(id: string) {
  if (['people', 'swarm', 'computers'].includes(id)) return 'Rabiscaí';
  if (id.startsWith('simple-icons:')) return 'Simple Icons';
  if (id.startsWith('mdi:')) return 'Material Design';
  if (id.startsWith('tabler:')) return 'Tabler';
  return 'Lucide';
}

import type { Edge, Node, Viewport } from '@xyflow/react';

export const CORES = {
  branco: { nome: 'Branco', fundo: '#ffffff', borda: '#cdd4e0', texto: '#2b3140' },
  azul: { nome: 'Azul', fundo: '#e7f0ff', borda: '#93b4f2', texto: '#1f3a6b' },
  verde: { nome: 'Verde', fundo: '#e4f6eb', borda: '#8ccfa6', texto: '#1d4d33' },
  amarelo: { nome: 'Amarelo', fundo: '#fff5d4', borda: '#efcf70', texto: '#5c4710' },
  laranja: { nome: 'Laranja', fundo: '#ffecdc', borda: '#f3b382', texto: '#6b3a12' },
  rosa: { nome: 'Rosa', fundo: '#fde7ee', borda: '#efa3bc', texto: '#6b2238' },
  lilas: { nome: 'Lilás', fundo: '#efe9fd', borda: '#b6a3ee', texto: '#3b2a6b' },
  cinza: { nome: 'Cinza', fundo: '#f1f3f6', borda: '#b9c1cd', texto: '#3a4150' },
} as const;
export type CorId = keyof typeof CORES;

export const FORMAS = {
  retangulo: { nome: 'Retângulo', largura: 168, altura: 64, cor: 'branco' },
  pilula: { nome: 'Início / fim', largura: 160, altura: 52, cor: 'verde' },
  losango: { nome: 'Decisão', largura: 136, altura: 136, cor: 'amarelo' },
  circulo: { nome: 'Círculo', largura: 96, altura: 96, cor: 'azul' },
  paralelogramo: { nome: 'Entrada / saída', largura: 176, altura: 64, cor: 'lilas' },
  nota: { nome: 'Nota', largura: 168, altura: 148, cor: 'amarelo' },
  texto: { nome: 'Texto solto', largura: 168, altura: 40, cor: 'branco' },
} as const satisfies Record<string, { nome: string; largura: number; altura: number; cor: CorId }>;
export type FormaId = keyof typeof FORMAS;
export const FORMA_IDS = Object.keys(FORMAS) as FormaId[];

export const LADOS = ['top', 'right', 'bottom', 'left'] as const;
export type Lado = (typeof LADOS)[number];
export const OPOSTO: Record<Lado, Lado> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

export type FormaData = { texto: string; forma: FormaId; cor: CorId; icone?: string };
export type FormaNode = Node<FormaData, 'forma'>;

// Caneta: uma tinta escura e as bordas pastel da paleta das formas.
export const TINTAS = {
  grafite: { nome: 'Grafite', cor: '#3b4150' },
  azul: { nome: CORES.azul.nome, cor: CORES.azul.borda },
  verde: { nome: CORES.verde.nome, cor: CORES.verde.borda },
  amarelo: { nome: CORES.amarelo.nome, cor: CORES.amarelo.borda },
  laranja: { nome: CORES.laranja.nome, cor: CORES.laranja.borda },
  rosa: { nome: CORES.rosa.nome, cor: CORES.rosa.borda },
  lilas: { nome: CORES.lilas.nome, cor: CORES.lilas.borda },
} as const satisfies Record<string, { nome: string; cor: string }>;
export type TintaId = keyof typeof TINTAS;
export const TINTA_IDS = Object.keys(TINTAS) as TintaId[];
export const ESPESSURAS = {
  fina: { nome: 'Fino', largura: 3 },
  media: { nome: 'Médio', largura: 5.5 },
  grossa: { nome: 'Grosso', largura: 9 },
} as const;
export type Espessura = keyof typeof ESPESSURAS;
export const ESPESSURA_IDS = Object.keys(ESPESSURAS) as Espessura[];
export const LIMITES_TRACO = { pontos: 4000 };

export type Ponto = [x: number, y: number, pressao: number];
/** O marca-texto é largo, translúcido e fica por baixo das formas. */
export type Pincel = { cor: TintaId; espessura: Espessura; marca?: true };
/** No quadro, os pontos vão de 0 a 1 dentro da caixa do nó; redimensionar o nó estica o traço. */
export type TracoData = Pincel & { pontos: Ponto[] };
export type TracoNode = Node<TracoData, 'traco'>;
export type No = FormaNode | TracoNode;
export const ehForma = (n: No): n is FormaNode => n.type === 'forma';
export const ehTraco = (n: No): n is TracoNode => n.type === 'traco';

export type SetaData = { texto?: string; tracejada?: boolean };
export type SetaEdge = Edge<SetaData, 'seta'>;

// Todo item da biblioteca passa pelo mesmo armazenamento. `conteudo` diz o que ele guarda além do nome.
export const TIPOS_QUADRO = {
  fluxo: { nome: 'fluxograma', conteudo: 'desenho' },
  mapa: { nome: 'mapa mental', conteudo: 'desenho' },
  doc: { nome: 'documento', conteudo: 'blocos' },
} as const satisfies Record<string, { nome: string; conteudo: 'desenho' | 'blocos' }>;
export type TipoQuadro = keyof typeof TIPOS_QUADRO;
export type TipoDesenho = { [K in TipoQuadro]: (typeof TIPOS_QUADRO)[K]['conteudo'] extends 'desenho' ? K : never }[TipoQuadro];
export const TIPO_IDS = Object.keys(TIPOS_QUADRO) as TipoQuadro[];
export const TIPOS_DESENHO = TIPO_IDS.filter((t) => TIPOS_QUADRO[t].conteudo === 'desenho') as TipoDesenho[];
export const ehDocumento = (tipo?: TipoQuadro): tipo is Exclude<TipoQuadro, TipoDesenho> =>
  TIPOS_QUADRO[tipo ?? 'fluxo'].conteudo === 'blocos';
// Ordem em que os ramos de primeiro nível do mapa mental ganham cor.
export const CORES_RAMOS = ['azul', 'verde', 'amarelo', 'rosa', 'lilas', 'laranja'] as const satisfies readonly CorId[];

export type Armazenamento = 'temporario' | 'local' | 'drive' | 'conta';
/** Onde um rascunho pode virar item permanente. */
export type Permanente = 'drive' | 'conta';
export type Pasta = { id: string; nome: string; armazenamento: Exclude<Armazenamento, 'local'> };
export type Conta = { nome: string; email: string };
export type Sessao = {
  configurado: boolean;
  conta: Conta | null;
  pastaDrive?: string;
};

/** Bloco no formato JSON do BlockNote. A forma exata é validada no servidor (servidor/dados.ts). */
export type Bloco = { id?: string; type: string; props?: Record<string, string | number | boolean>; content?: unknown; children?: Bloco[] };

export type Quadro = {
  id: string;
  nome: string;
  atualizadoEm: string;
  armazenamento?: Armazenamento;
  pastaId?: string;
  versao?: string;
  tipo?: TipoQuadro;
  nodes: No[];
  edges: SetaEdge[];
  viewport?: Viewport;
  /** Só em documentos. Quadros de desenho nunca têm blocos e documentos nunca têm formas. */
  blocos?: Bloco[];
};
export type QuadroDesenho = Quadro & { tipo?: TipoDesenho };
export const ehDesenho = (q: Quadro): q is QuadroDesenho => !ehDocumento(q.tipo);
export type QuadroResumo = Omit<Quadro, 'nodes' | 'edges' | 'viewport' | 'blocos'>;
export type Biblioteca = { quadros: QuadroResumo[]; pastas: Pasta[]; aviso?: string };

export const resumir = ({ id, nome, atualizadoEm, armazenamento, pastaId, versao, tipo }: Quadro): QuadroResumo =>
  ({ id, nome, atualizadoEm, armazenamento, pastaId, versao, tipo });
export const novoId = () => crypto.randomUUID();

export function documento({ id, nome, atualizadoEm, tipo, nodes, edges, viewport, blocos }: Quadro) {
  return { id, nome, atualizadoEm, tipo, nodes, edges, viewport, blocos };
}

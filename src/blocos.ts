import { ESPESSURAS, LIMITES_TRACO, TINTAS, type TracoData } from './tipos.ts';

// Blocos aceitos num documento. Habilitar um tipo novo é uma linha aqui, a especificação dele no
// editor (src/esquemaDocumento.ts) e as props novas em PROPS_BLOCO ou num esquema próprio em servidor/dados.ts.
export const BLOCOS = {
  paragraph: 'texto',
  heading: 'texto',
  bulletListItem: 'texto',
  numberedListItem: 'texto',
  checkListItem: 'texto',
  toggleListItem: 'texto',
  quote: 'texto',
  codeBlock: 'texto',
  divider: 'nenhum',
  table: 'tabela',
  image: 'nenhum',
  rabisco: 'nenhum',
} as const satisfies Record<string, 'texto' | 'tabela' | 'nenhum'>;
export type TipoBloco = keyof typeof BLOCOS;
export const TIPOS_BLOCO = Object.keys(BLOCOS) as TipoBloco[];

// Nomes de cor do BlockNote. O CSS do documento troca cada um por um tom da paleta do Rabiscaí.
export const CORES_BLOCO = ['default', 'gray', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'] as const;
export const ESTILOS_BLOCO = ['bold', 'italic', 'underline', 'strike', 'code'] as const;

/** Valor aceito em cada prop. Props fora desta lista são recusadas. */
export const PROPS_BLOCO = {
  textColor: 'cor', backgroundColor: 'cor', textAlignment: 'alinhamento',
  level: 'nivel', isToggleable: 'sim-nao', checked: 'sim-nao', start: 'inteiro',
  language: 'linguagem', url: 'imagem', name: 'rotulo', caption: 'rotulo', showPreview: 'sim-nao',
  previewWidth: 'largura', colspan: 'inteiro', rowspan: 'inteiro',
} as const;
export type Prop = keyof typeof PROPS_BLOCO;

export const LIMITES_BLOCOS = { profundidade: 8, blocos: 4000, trechos: 40000, celulas: 2500, texto: 32000 };

/** O rabisco desenha num espaço de 720 de largura, esticado até a largura da página. A altura vem da borda de baixo. */
export const RABISCO = { largura: 720, altura: { min: 120, max: 800, padrao: 240 }, tracos: 1000, pontos: 40000 } as const;
const CAMPOS_TRACO = new Set(['cor', 'espessura', 'marca', 'pontos']);
const entre = (v: unknown, max: number) => typeof v === 'number' && v >= 0 && v <= max;

/** Os traços guardados num rabisco (JSON em texto), já conferidos. Devolve o motivo quando recusa. */
export function lerRabisco(json: string): TracoData[] | string {
  let lista: unknown;
  try { lista = JSON.parse(json); } catch { return 'rabisco ilegível'; }
  if (!Array.isArray(lista)) return 'rabisco ilegível';
  if (lista.length > RABISCO.tracos) return `até ${RABISCO.tracos} traços por rabisco`;
  let total = 0;
  for (const t of lista as Record<string, unknown>[]) {
    if (!t || typeof t !== 'object' || Object.keys(t).some((k) => !CAMPOS_TRACO.has(k)) ||
        !Object.hasOwn(TINTAS, t.cor as string) || !Object.hasOwn(ESPESSURAS, t.espessura as string) ||
        (t.marca !== undefined && t.marca !== true) || !Array.isArray(t.pontos) || !t.pontos.length) return 'traço de rabisco fora do formato';
    if (t.pontos.length > LIMITES_TRACO.pontos) return `até ${LIMITES_TRACO.pontos} pontos por traço`;
    total += t.pontos.length;
    if (total > RABISCO.pontos) return `até ${RABISCO.pontos} pontos por rabisco`;
    for (const p of t.pontos) {
      if (!Array.isArray(p) || p.length !== 3 || !entre(p[0], RABISCO.largura) || !entre(p[1], RABISCO.altura.max) || !entre(p[2], 1)) {
        return 'ponto de rabisco fora da área';
      }
    }
  }
  return lista as TracoData[];
}

export const linkSeguro = (url: string) => url.length <= 2048 && /^(?:https?:\/\/|mailto:)[^\s<>"`\\]+$/i.test(url);
/** Vazio enquanto a pessoa ainda não escolheu a imagem. */
export const imagemSegura = (url: string) => url === '' || (url.length <= 2048 && /^https:\/\/[^\s<>"`\\]+$/i.test(url)) ||
  /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url);

/** Mede profundidade e quantidade sem recursão, antes de qualquer validador recursivo tocar nos dados. */
export function medirBlocos(blocos: unknown): string | null {
  const pilha: [unknown, number][] = [[blocos, 0]];
  let quantos = 0;
  while (pilha.length) {
    const [lista, nivel] = pilha.pop()!;
    if (!Array.isArray(lista)) return 'blocos precisam ser uma lista';
    if (nivel > LIMITES_BLOCOS.profundidade) return `até ${LIMITES_BLOCOS.profundidade} níveis de blocos dentro de blocos`;
    quantos += lista.length;
    if (quantos > LIMITES_BLOCOS.blocos) return `até ${LIMITES_BLOCOS.blocos} blocos por documento`;
    for (const b of lista) {
      const filhos = (b as { children?: unknown } | null)?.children;
      if (filhos !== undefined) pilha.push([filhos, nivel + 1]);
    }
  }
  return null;
}

type Trecho = { type: string; href?: string; content?: unknown };
const linhaSegura = (linha: unknown): unknown => !Array.isArray(linha) ? linha :
  (linha as Trecho[]).flatMap((t) => (t?.type === 'link' && !linkSeguro(String(t.href)) ? (t.content as unknown[]) ?? [] : [t]));

/**
 * O editor aceita links e imagens colados de qualquer lugar. Antes de salvar, um link fora do http(s)/mailto vira texto
 * e uma imagem http passa para https, para o servidor nunca recusar o documento inteiro por um trecho colado.
 */
export function sanear<T extends { type: string; props?: Record<string, unknown>; content?: unknown; children?: T[] }>(blocos: T[]): T[] {
  return blocos.map((b) => {
    let { props, content } = b;
    if (b.type === 'image' && typeof props?.url === 'string' && !imagemSegura(props.url)) {
      const https = props.url.replace(/^http:\/\//i, 'https://');
      props = { ...props, url: imagemSegura(https) ? https : '' };
    }
    if (Array.isArray(content)) content = linhaSegura(content);
    else if ((content as { type?: string } | undefined)?.type === 'tableContent') {
      const t = content as { rows: { cells: unknown[] }[] };
      content = { ...t, rows: t.rows.map((r) => ({ ...r, cells: r.cells.map((c) => (Array.isArray(c) ? linhaSegura(c) :
        { ...(c as object), content: linhaSegura((c as { content?: unknown }).content) })) })) };
    }
    return { ...b, props, content, children: b.children && sanear(b.children) };
  });
}

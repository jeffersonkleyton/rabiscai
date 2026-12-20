import { iconeValido } from '../src/simbolos/validar.ts';
import { z } from 'zod';
import { CORES, ESPESSURA_IDS, FORMA_IDS, LADOS, LIMITES_TRACO, TINTA_IDS, TIPO_IDS, ehDocumento, type CorId, type Quadro } from '../src/tipos.ts';
import { BLOCOS, CORES_BLOCO, ESTILOS_BLOCO, LIMITES_BLOCOS, PROPS_BLOCO, RABISCO, TIPOS_BLOCO, imagemSegura, lerRabisco, linkSeguro, medirBlocos, type Prop, type TipoBloco } from '../src/blocos.ts';

export const ID = /^[a-z0-9-]{1,64}$/;
export const MAX_BYTES = 4 * 1024 * 1024;
export const DOCUMENTO_MUDOU = 'O documento mudou depois da leitura. Leia de novo e refaça a edição.';

export class Falha extends Error {
  status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

const id = z.string().min(1).max(512);
const tamanho = z.number().positive().max(10000);
const ponto = z.object({ x: z.number().min(-1e7).max(1e7), y: z.number().min(-1e7).max(1e7) });
const texto = z.string().max(32000);
const forma = z.object({
  id, type: z.literal('forma'), position: ponto, width: tamanho, height: tamanho,
  data: z.object({
    texto, forma: z.enum(FORMA_IDS), cor: z.enum(Object.keys(CORES) as CorId[]),
    icone: z.string().max(96).refine(iconeValido).optional(),
  }),
});
// Pontos de 0 a 1 dentro da caixa do nó, com a pressão da caneta.
const fracao = z.number().min(0).max(1);
const traco = z.object({
  id, type: z.literal('traco'), position: ponto,
  width: z.number().positive().max(100000), height: z.number().positive().max(100000),
  data: z.object({
    pontos: z.array(z.tuple([fracao, fracao, fracao])).min(1).max(LIMITES_TRACO.pontos),
    cor: z.enum(TINTA_IDS), espessura: z.enum(ESPESSURA_IDS), marca: z.literal(true).optional(),
  }),
});
const seta = z.object({
  id, type: z.literal('seta'), source: id, target: id,
  sourceHandle: z.enum(LADOS).nullish(), targetHandle: z.enum(LADOS).nullish(),
  data: z.object({ texto: texto.optional(), tracejada: z.boolean().optional() }).optional(),
});

const valorProp: Record<(typeof PROPS_BLOCO)[Prop], z.ZodType> = {
  cor: z.enum(CORES_BLOCO),
  alinhamento: z.enum(['left', 'center', 'right', 'justify']),
  nivel: z.number().int().min(1).max(3),
  'sim-nao': z.boolean(),
  inteiro: z.number().int().min(1).max(10000),
  largura: z.number().positive().max(10000),
  linguagem: z.string().max(40).regex(/^[\w+#.-]*$/),
  rotulo: z.string().max(500),
  imagem: z.string().max(MAX_BYTES).refine(imagemSegura, 'imagens só por https ou embutidas em PNG, JPEG, GIF ou WebP'),
};
const props = z.strictObject(Object.fromEntries(Object.entries(PROPS_BLOCO).map(([p, tipo]) => [p, valorProp[tipo].optional()])));
const PROPS_PROPRIAS: Partial<Record<TipoBloco, z.ZodType>> = {
  rabisco: z.strictObject({
    tracos: z.string().max(MAX_BYTES).superRefine((s, ctx) => {
      const r = lerRabisco(s);
      if (typeof r === 'string') ctx.addIssue({ code: 'custom', message: r });
    }),
    altura: z.number().int().min(RABISCO.altura.min).max(RABISCO.altura.max),
  }),
};
const trecho = z.strictObject({
  type: z.literal('text'), text: z.string().max(LIMITES_BLOCOS.texto),
  styles: z.strictObject({
    ...Object.fromEntries(ESTILOS_BLOCO.map((e) => [e, z.literal(true).optional()])),
    textColor: z.enum(CORES_BLOCO).optional(), backgroundColor: z.enum(CORES_BLOCO).optional(),
  }),
});
const linha = z.array(z.union([trecho, z.strictObject({
  type: z.literal('link'), href: z.string().refine(linkSeguro, 'links só com http, https ou mailto'), content: z.array(trecho).max(500),
})])).max(2000);
const celula = z.union([linha, z.strictObject({ type: z.literal('tableCell'), content: linha, props })]);
const tabela = z.strictObject({
  type: z.literal('tableContent'),
  columnWidths: z.array(z.number().positive().max(10000).nullish()).max(50),
  headerRows: z.number().int().min(0).max(1).optional(), headerCols: z.number().int().min(0).max(1).optional(),
  rows: z.array(z.strictObject({ cells: z.array(celula).max(50) })).max(500),
});
const CONTEUDO = { texto: linha.optional(), tabela, nenhum: z.undefined().optional() };
type BlocoValido = { id?: string; type: string; props?: Record<string, unknown>; content?: unknown; children?: BlocoValido[] };
const bloco: z.ZodType<BlocoValido> = z.discriminatedUnion('type', TIPOS_BLOCO.map((tipo) => z.strictObject({
  id: z.string().regex(/^[\w-]{1,64}$/).optional(),
  type: z.literal(tipo),
  props: PROPS_PROPRIAS[tipo] ?? props.optional(),
  content: CONTEUDO[BLOCOS[tipo]],
  get children() { return z.array(bloco).optional(); },
})) as unknown as [z.ZodObject, ...z.ZodObject[]]) as unknown as z.ZodType<BlocoValido>;

function conferirBlocos(blocos: unknown) {
  const erro = medirBlocos(blocos);
  if (erro) throw new Falha(400, 'Documento inválido: ' + erro + '.');
  let trechos = 0, celulas = 0;
  const contar = (lista: BlocoValido[]) => {
    for (const b of lista) {
      const c = b.content as { rows?: { cells: unknown[] }[] } | unknown[] | undefined;
      if (Array.isArray(c)) trechos += c.length;
      else if (c?.rows) for (const r of c.rows) celulas += r.cells.length;
      if (b.children) contar(b.children);
    }
  };
  const r = z.array(bloco).safeParse(blocos);
  if (!r.success) {
    const q = r.error.issues[0];
    throw new Falha(400, 'Documento inválido: ' + (q?.code === 'custom' ? q.message : 'bloco fora do formato aceito (' + (q?.path.join('.') || 'blocos') + ')') + '.');
  }
  contar(r.data);
  if (trechos > LIMITES_BLOCOS.trechos || celulas > LIMITES_BLOCOS.celulas) throw new Falha(413, `O documento passa de ${LIMITES_BLOCOS.trechos} trechos de texto ou ${LIMITES_BLOCOS.celulas} células de tabela.`);
  return r.data as Quadro['blocos'];
}

const conteudo = z.object({
  nome: z.string().trim().max(180),
  tipo: z.enum(TIPO_IDS).optional(),
  viewport: ponto.extend({ zoom: z.number().min(0.01).max(10) }).optional(),
  nodes: z.array(z.discriminatedUnion('type', [forma, traco])).max(3000), edges: z.array(seta).max(6000),
  blocos: z.unknown().optional(),
});

// Nunca aceitar id, destino de armazenamento, estilo, URL ou revisão vindos de um arquivo importado.
export function validar(dados: unknown): Pick<Quadro, 'nome' | 'tipo' | 'nodes' | 'edges' | 'viewport' | 'blocos'> {
  const r = conteudo.safeParse(dados);
  if (!r.success) throw new Falha(400, 'Arquivo inválido. Escolha um JSON editável baixado pelo Fluxos.');
  if (ehDocumento(r.data.tipo)) {
    if (r.data.nodes.length || r.data.edges.length) throw new Falha(400, 'Um documento não tem formas nem setas.');
    const doc = { nome: r.data.nome || 'Sem título', tipo: r.data.tipo, nodes: [], edges: [], blocos: conferirBlocos(r.data.blocos ?? []) };
    if (Buffer.byteLength(JSON.stringify(doc)) > MAX_BYTES) throw new Falha(413, 'O documento ultrapassa 4 MB.');
    return doc;
  }
  const { blocos, ...desenho } = r.data;
  if (blocos !== undefined) throw new Falha(400, 'Só documentos têm blocos de texto.');
  const { nodes, edges } = desenho;
  const formas = new Set(nodes.flatMap((n) => (n.type === 'forma' ? [n.id] : [])));
  if (new Set(nodes.map((n) => n.id)).size !== nodes.length || new Set(edges.map((e) => e.id)).size !== edges.length ||
      edges.some((e) => !formas.has(e.source) || !formas.has(e.target))) {
    throw new Falha(400, 'O quadro contém itens repetidos ou setas sem forma nas pontas.');
  }
  if (Buffer.byteLength(JSON.stringify(desenho)) > MAX_BYTES) throw new Falha(413, 'O quadro ultrapassa 4 MB.');
  return { ...desenho, nome: desenho.nome || 'Sem título' };
}

export function nomePasta(valor: unknown) {
  const nome = typeof valor === 'string' ? valor.trim() : '';
  if (!nome || nome.length > 80 || /[\\/\u0000-\u001f]/.test(nome)) {
    throw new Falha(400, 'Dê à pasta um nome de até 80 caracteres, sem barras.');
  }
  return nome;
}

import { iconeValido } from '../src/simbolos/validar.ts';
import { z } from 'zod';
import { CORES, FORMA_IDS, LADOS, TIPO_IDS, type CorId, type Quadro } from '../src/tipos.ts';

export const ID = /^[a-z0-9-]{1,64}$/;
export const MAX_BYTES = 4 * 1024 * 1024;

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
const seta = z.object({
  id, type: z.literal('seta'), source: id, target: id,
  sourceHandle: z.enum(LADOS).nullish(), targetHandle: z.enum(LADOS).nullish(),
  data: z.object({ texto: texto.optional(), tracejada: z.boolean().optional() }).optional(),
});
const conteudo = z.object({
  nome: z.string().trim().max(180),
  tipo: z.enum(TIPO_IDS).optional(),
  viewport: ponto.extend({ zoom: z.number().min(0.01).max(10) }).optional(),
  nodes: z.array(forma).max(3000), edges: z.array(seta).max(6000),
});

// Nunca aceitar id, destino de armazenamento, estilo, URL ou revisão vindos de um arquivo importado.
export function validar(dados: unknown): Pick<Quadro, 'nome' | 'tipo' | 'nodes' | 'edges' | 'viewport'> {
  const r = conteudo.safeParse(dados);
  if (!r.success) throw new Falha(400, 'Arquivo inválido. Escolha um JSON editável baixado pelo Fluxos.');
  const { nodes, edges } = r.data;
  const ids = new Set(nodes.map((n) => n.id));
  if (ids.size !== nodes.length || new Set(edges.map((e) => e.id)).size !== edges.length ||
      edges.some((e) => !ids.has(e.source) || !ids.has(e.target))) {
    throw new Falha(400, 'O quadro contém itens repetidos ou setas sem destino.');
  }
  if (Buffer.byteLength(JSON.stringify(r.data)) > MAX_BYTES) throw new Falha(413, 'O quadro ultrapassa 4 MB.');
  return { ...r.data, nome: r.data.nome || 'Sem título' };
}

export function nomePasta(valor: unknown) {
  const nome = typeof valor === 'string' ? valor.trim() : '';
  if (!nome || nome.length > 80 || /[\\/\u0000-\u001f]/.test(nome)) {
    throw new Falha(400, 'Dê à pasta um nome de até 80 caracteres, sem barras.');
  }
  return nome;
}

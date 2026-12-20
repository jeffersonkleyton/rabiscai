import { iconeValido } from './simbolos/validar.ts';
import dagre from '@dagrejs/dagre';
import { CORES, FORMAS, novoId, type CorId, type FormaId, type FormaNode, type SetaEdge } from './tipos.ts';

export type Estado = { nome: string; nodes: FormaNode[]; edges: SetaEdge[] };

// Operação já resolvida: todos os campos preenchidos, aplica igual no servidor e na tela.
export type Op =
  | {
      tipo: 'criar_forma';
      id: string;
      texto: string;
      icone?: string;
      forma: FormaId;
      cor: CorId;
      x: number;
      y: number;
      largura: number;
      altura: number;
    }
  | {
      tipo: 'editar_forma';
      id: string;
      texto?: string;
      icone?: string | null;
      forma?: FormaId;
      cor?: CorId;
      x?: number;
      y?: number;
      largura?: number;
      altura?: number;
    }
  | { tipo: 'ligar'; id: string; de: string; para: string; texto?: string; tracejada?: boolean }
  | { tipo: 'editar_seta'; id: string; texto?: string; tracejada?: boolean }
  | { tipo: 'apagar'; ids: string[] }
  | { tipo: 'renomear'; nome: string };

// O que chega de fora (MCP, IA): campos opcionais e a operação "organizar".
export type OpEntrada =
  | {
      tipo: 'criar_forma';
      id?: string;
      texto?: string;
      icone?: string;
      forma?: FormaId;
      cor?: CorId;
      x?: number;
      y?: number;
      largura?: number;
      altura?: number;
      ligar_de?: string;
      texto_seta?: string;
    }
  | Extract<Op, { tipo: 'editar_forma' }>
  | { tipo: 'ligar'; id?: string; de: string; para: string; texto?: string; tracejada?: boolean }
  | Extract<Op, { tipo: 'editar_seta' }>
  | Extract<Op, { tipo: 'apagar' }>
  | Extract<Op, { tipo: 'renomear' }>
  | { tipo: 'organizar'; direcao?: Direcao };

export type Direcao = 'baixo' | 'direita';

export class ErroOperacao extends Error {}

const ESPACO = 72;

export function tamanhoPara(forma: FormaId, texto: string, icone?: string) {
  if (!icone) return tamanhoBase(forma, texto);
  if (forma === 'texto' && !texto.trim()) return { largura: 72, altura: 72 };
  const base = tamanhoBase(forma, texto);
  if (!texto.trim()) return base;
  const linhas = texto.split('\n');
  const altura = (chars: number) => linhas.reduce((h, l) => h + Math.max(1, Math.ceil(l.length / chars)) * 20, 0);
  const maior = Math.max(...linhas.map(l => l.length));
  if (forma === 'texto') return { largura: Math.min(256, Math.max(96, maior * 9 + 28)), altura: 72 + altura(24) };
  if (forma === 'losango' || forma === 'circulo') {
    const lado = Math.max(base.largura, forma === 'losango' ? 152 : 112, altura(13) * 2 + 76, Math.min(224, maior * 13));
    return { largura: lado, altura: lado };
  }
  if (forma === 'nota') return { largura: base.largura, altura: Math.max(base.altura, altura(15) + 68) };
  const margem = forma === 'paralelogramo' ? 108 : 68;
  return { largura: Math.max(base.largura, Math.min(24, maior) * 9 + margem),
    altura: Math.max(base.altura, altura(forma === 'paralelogramo' ? 16 : 23) + 28) };
}

function tamanhoBase(forma: FormaId, texto: string) {
  const base = FORMAS[forma];
  if (forma === 'nota' || forma === 'texto') return { largura: base.largura, altura: base.altura };
  const linhas = texto.split('\n');
  const maior = Math.max(0, ...linhas.map((l) => l.length));
  const porLinha = 24;
  const quebradas = linhas.reduce((t, l) => t + Math.max(1, Math.ceil(l.length / porLinha)), 0);
  if (forma === 'losango' || forma === 'circulo') {
    const lado = Math.min(240, Math.max(base.largura, Math.ceil(Math.sqrt(texto.length) * 20 + 70)));
    return { largura: lado, altura: lado };
  }
  const largura = Math.min(260, Math.max(base.largura, Math.min(maior, porLinha) * 9 + 48));
  const altura = Math.max(base.altura, quebradas * 22 + 30);
  return { largura: Math.round(largura / 8) * 8, altura: Math.round(altura / 8) * 8 };
}

type Caixa = { x: number; y: number; largura: number; altura: number };

const caixaDe = (n: FormaNode): Caixa => ({
  x: n.position.x,
  y: n.position.y,
  largura: n.width ?? n.measured?.width ?? 0,
  altura: n.height ?? n.measured?.height ?? 0,
});

const sobrepoe = (a: Caixa, b: Caixa, folga = 16) =>
  a.x < b.x + b.largura + folga &&
  b.x < a.x + a.largura + folga &&
  a.y < b.y + b.altura + folga &&
  b.y < a.y + a.altura + folga;

function lugarLivre(caixas: Caixa[], desejada: Caixa, passo: { x: number; y: number }) {
  const c = { ...desejada };
  for (let i = 0; i < 40 && caixas.some((o) => sobrepoe(o, c)); i++) {
    c.x += passo.x;
    c.y += passo.y;
  }
  return c;
}

export function organizar(estado: Estado, direcao: Direcao = 'baixo'): Op[] {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: direcao === 'baixo' ? 'TB' : 'LR', nodesep: 56, ranksep: 72, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of estado.nodes) {
    const c = caixaDe(n);
    g.setNode(n.id, { width: c.largura, height: c.altura });
  }
  for (const e of estado.edges) if (g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target);
  dagre.layout(g);
  return estado.nodes.map((n) => {
    const p = g.node(n.id);
    const c = caixaDe(n);
    return { tipo: 'editar_forma', id: n.id, x: Math.round(p.x - c.largura / 2), y: Math.round(p.y - c.altura / 2) };
  });
}

/** Texto ou forma novos sem tamanho explícito: a caixa cresce para caber, nunca encolhe. */
export function crescerParaTexto(n: FormaNode, e: Partial<Extract<Op, { tipo: 'editar_forma' }>>) {
  if (e.largura !== undefined || e.altura !== undefined || (e.texto === undefined && e.forma === undefined && !e.icone)) return {};
  const forma = e.forma ?? n.data.forma;
  const icone = e.icone === null ? undefined : e.icone ?? n.data.icone;
  const ideal = tamanhoPara(forma, e.texto ?? n.data.texto, icone);
  const c = caixaDe(n);
  if (ideal.largura <= c.largura && ideal.altura <= c.altura) return {};
  const largura = Math.max(ideal.largura, c.largura);
  const altura = Math.max(ideal.altura, c.altura);
  return { largura, altura, x: e.x ?? Math.round(c.x - (largura - c.largura) / 2) };
}

/** Resolve entradas soltas em operações completas e determinísticas, já com posição. */
export function normalizar(estado: Estado, entradas: OpEntrada[]): Op[] {
  const saida: Op[] = [];
  let atual = estado;
  const existe = (id: string) => atual.nodes.some((n) => n.id === id);
  const pai = new Map<string, string>();
  for (const e of entradas) {
    if (e.tipo === 'ligar' && !pai.has(e.para)) pai.set(e.para, e.de);
    if (e.tipo === 'criar_forma' && e.id && e.ligar_de) pai.set(e.id, e.ligar_de);
  }
  const empurrar = (op: Op) => {
    saida.push(op);
    atual = aplicar(atual, [op]);
  };

  for (const e of entradas) {
    if ((e.tipo === 'criar_forma' || e.tipo === 'editar_forma') && e.icone !== undefined &&
        !(e.tipo === 'editar_forma' && e.icone === null) && !iconeValido(e.icone)) {
      throw new ErroOperacao('Ícone desconhecido. Consulte buscar_icones e use o ID retornado.');
    }
    switch (e.tipo) {
      case 'criar_forma': {
        const forma = e.forma ?? (e.icone && !e.texto?.trim() ? 'texto' : 'retangulo');
        if (!FORMAS[forma]) throw new ErroOperacao(`forma desconhecida: ${forma}`);
        if (e.cor && !CORES[e.cor]) throw new ErroOperacao(`cor desconhecida: ${e.cor}`);
        const id = e.id ?? novoId();
        const texto = e.texto ?? '';
        const tamanho = tamanhoPara(forma, texto, e.icone);
        const largura = e.largura ?? tamanho.largura;
        const altura = e.altura ?? tamanho.altura;
        let { x, y } = e;
        if (x === undefined || y === undefined) {
          const outros = atual.nodes.filter((n) => n.id !== id).map(caixaDe);
          const origem = atual.nodes.find((n) => n.id === (e.ligar_de ?? pai.get(id)));
          let desejada: Caixa;
          if (origem) {
            const o = caixaDe(origem);
            desejada = { x: o.x + o.largura / 2 - largura / 2, y: o.y + o.altura + ESPACO, largura, altura };
            desejada = lugarLivre(outros, desejada, { x: largura + 40, y: 0 });
          } else if (outros.length) {
            const direita = Math.max(...outros.map((c) => c.x + c.largura));
            const topo = Math.min(...outros.map((c) => c.y));
            desejada = lugarLivre(outros, { x: direita + ESPACO * 1.5, y: topo, largura, altura }, { x: 0, y: altura + 40 });
          } else {
            desejada = { x: -largura / 2, y: 0, largura, altura };
          }
          x ??= Math.round(desejada.x);
          y ??= Math.round(desejada.y);
        }
        empurrar({ tipo: 'criar_forma', id, texto, forma, ...(e.icone && { icone: e.icone }), cor: e.cor ?? FORMAS[forma].cor, x, y, largura, altura });
        if (e.ligar_de) {
          if (!existe(e.ligar_de)) throw new ErroOperacao(`ligar_de aponta para forma inexistente: ${e.ligar_de}`);
          empurrar({ tipo: 'ligar', id: novoId(), de: e.ligar_de, para: id, texto: e.texto_seta });
        }
        break;
      }
      case 'editar_forma':
        if (!existe(e.id)) throw new ErroOperacao(`forma inexistente: ${e.id}`);
        if (e.forma && !FORMAS[e.forma]) throw new ErroOperacao(`forma desconhecida: ${e.forma}`);
        if (e.cor && !CORES[e.cor]) throw new ErroOperacao(`cor desconhecida: ${e.cor}`);
        empurrar({ ...e, ...crescerParaTexto(atual.nodes.find((n) => n.id === e.id)!, e) });
        break;
      case 'ligar':
        if (!existe(e.de)) throw new ErroOperacao(`ligar: forma de origem inexistente: ${e.de}`);
        if (!existe(e.para)) throw new ErroOperacao(`ligar: forma de destino inexistente: ${e.para}`);
        empurrar({ ...e, id: e.id ?? novoId() });
        break;
      case 'editar_seta':
        if (!atual.edges.some((a) => a.id === e.id)) throw new ErroOperacao(`seta inexistente: ${e.id}`);
        empurrar(e);
        break;
      case 'organizar':
        for (const op of organizar(atual, e.direcao)) empurrar(op);
        break;
      default:
        empurrar(e);
    }
  }
  return saida;
}

function campoIcone(novo?: string | null, anterior?: string) {
  const icone = novo === null ? undefined : novo ?? anterior;
  return icone ? { icone } : {};
}

export function editarNo(n: FormaNode, op: Partial<Extract<Op, { tipo: 'editar_forma' }>>): FormaNode {
  const texto = op.texto ?? n.data.texto;
  // Manter uma caixa visível e suas conexões ao tirar o único símbolo de um nó sem legenda.
  const vazia = op.icone === null && n.data.icone && n.data.forma === 'texto' && !texto.trim();
  return {
    ...n,
    position: { x: op.x ?? n.position.x, y: op.y ?? n.position.y },
    width: op.largura ?? n.width,
    height: op.altura ?? n.height,
    data: {
      texto, forma: op.forma ?? (vazia ? 'retangulo' : n.data.forma), cor: op.cor ?? n.data.cor,
      ...campoIcone(op.icone, n.data.icone),
    },
  };
}

export function aplicar(estado: Estado, ops: Op[]): Estado {
  let { nome, nodes, edges } = estado;
  for (const op of ops) {
    switch (op.tipo) {
      case 'criar_forma': {
        const novo: FormaNode = {
          id: op.id,
          type: 'forma',
          position: { x: op.x, y: op.y },
          width: op.largura,
          height: op.altura,
          data: { texto: op.texto, forma: op.forma, cor: op.cor, ...(op.icone && { icone: op.icone }) },
        };
        const i = nodes.findIndex((n) => n.id === op.id);
        nodes = i < 0 ? [...nodes, novo] : nodes.map((n, j) => (j === i ? { ...n, ...novo } : n));
        break;
      }
      case 'editar_forma':
        nodes = nodes.map(n => n.id === op.id ? editarNo(n, op) : n);
        break;
      case 'ligar': {
        const nova: SetaEdge = {
          id: op.id,
          type: 'seta',
          source: op.de,
          target: op.para,
          data: { texto: op.texto, tracejada: op.tracejada },
        };
        const i = edges.findIndex((e) => e.id === op.id);
        edges = i < 0 ? [...edges, nova] : edges.map((e, j) => (j === i ? { ...e, ...nova } : e));
        break;
      }
      case 'editar_seta':
        edges = edges.map((e) =>
          e.id !== op.id
            ? e
            : { ...e, data: { texto: op.texto ?? e.data?.texto, tracejada: op.tracejada ?? e.data?.tracejada } },
        );
        break;
      case 'apagar': {
        const ids = new Set(op.ids);
        nodes = nodes.filter((n) => !ids.has(n.id));
        edges = edges.filter((e) => !ids.has(e.id) && !ids.has(e.source) && !ids.has(e.target));
        break;
      }
      case 'renomear':
        nome = op.nome;
        break;
    }
  }
  return { nome, nodes, edges };
}

/** Ids das formas e setas que uma lista de operações cria ou muda. */
export function idsTocados(ops: Op[]) {
  return ops.flatMap((op) => (op.tipo === 'apagar' ? [] : op.tipo === 'renomear' ? [] : [op.id]));
}

export type Passo =
  | { tipo: 'mover'; alvos: { id: string; x: number; y: number }[] }
  | { tipo: 'forma' | 'seta' | 'mudar'; ops: Op[]; foco: string };

type Criacao = Extract<Op, { tipo: 'criar_forma' }>;

/**
 * Transforma um lote de operações num roteiro de construção para a tela:
 * apaga e renomeia primeiro, desliza o que já existia, depois desenha cada forma nova
 * (de cima para baixo) seguida das setas que ela completa.
 */
export function encenar(base: Estado, ops: Op[]): Passo[] {
  const criacoes = new Map<string, Criacao>();
  const outras: Op[] = [];
  for (const op of ops) {
    if (op.tipo === 'criar_forma') criacoes.set(op.id, { ...op });
    else if (op.tipo === 'editar_forma' && criacoes.has(op.id)) {
      const c = criacoes.get(op.id)!;
      criacoes.set(op.id, {
        ...c,
        texto: op.texto ?? c.texto,
        forma: op.forma ?? c.forma,
        cor: op.cor ?? c.cor,
        icone: op.icone === null ? undefined : op.icone ?? c.icone,
        x: op.x ?? c.x,
        y: op.y ?? c.y,
        largura: op.largura ?? c.largura,
        altura: op.altura ?? c.altura,
      });
    } else outras.push(op);
  }

  const passos: Passo[] = [];
  const inicio = outras.filter((o) => o.tipo === 'apagar' || o.tipo === 'renomear');
  if (inicio.length) passos.push({ tipo: 'mudar', ops: inicio, foco: '' });

  const existentes = new Map(base.nodes.map((n) => [n.id, n]));
  const alvos: { id: string; x: number; y: number }[] = [];
  const mudancas: Op[] = [];
  for (const op of outras) {
    if (op.tipo !== 'editar_forma') continue;
    const n = existentes.get(op.id);
    const { x, y, ...resto } = op;
    if (n && (x !== undefined || y !== undefined))
      alvos.push({ id: op.id, x: x ?? n.position.x, y: y ?? n.position.y });
    const { texto, forma, cor, icone, largura, altura } = resto;
    if ([texto, forma, cor, icone, largura, altura].some((v) => v !== undefined)) mudancas.push(resto);
  }
  if (alvos.length) passos.push({ tipo: 'mover', alvos });

  const prontos = new Set(base.nodes.map((n) => n.id));
  let setas = outras.filter((o): o is Extract<Op, { tipo: 'ligar' }> => o.tipo === 'ligar');
  const soltarSetas = () => {
    const agora = setas.filter((s) => prontos.has(s.de) && prontos.has(s.para));
    setas = setas.filter((s) => !agora.includes(s));
    for (const s of agora) passos.push({ tipo: 'seta', ops: [s], foco: s.para });
  };
  soltarSetas();
  const ordem = [...criacoes.values()].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const c of ordem) {
    passos.push({ tipo: 'forma', ops: [c], foco: c.id });
    prontos.add(c.id);
    soltarSetas();
  }
  for (const s of setas) passos.push({ tipo: 'seta', ops: [s], foco: s.para });
  for (const op of [...mudancas, ...outras.filter((o) => o.tipo === 'editar_seta')])
    passos.push({ tipo: 'mudar', ops: [op], foco: op.tipo === 'editar_forma' ? op.id : '' });
  return passos;
}

import { useCallback, useEffect, useMemo, useRef, useState, useImperativeHandle, type Ref, type ReactNode, type DragEvent, type MouseEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MiniMap,
  Panel,
  ReactFlow,
  SelectionMode,
  addEdge,
  getViewportForBounds,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useViewport,
  ViewportPortal,
  type OnConnect,
  type OnConnectEnd,
  type XYPosition,
} from '@xyflow/react';
import { toPng } from 'html-to-image';
import { api } from './api';
import { ArrowDown, ArrowRight, Cloud, Eraser, Image as IconeImagem, LayoutDashboard, PenLine, Shapes } from 'lucide-react';
import { BarraCaneta, pincelDe, usePincel } from './caneta/BarraCaneta';
import { CaminhoVivo, TracoNo } from './caneta/TracoNo';
import { camada, corDe, desnormalizarPontos, larguraDe, tocaTraco, tracoEmCaixa, type XY } from './caneta/traco';
import { useCaneta, type Ferramenta } from './caneta/useCaneta';
import { Menu } from './Controles';
import type { Arquivos } from './arquivos';
import { Downloads, baixar } from './Downloads';
import { Zoom, moldura, reduzido } from './Zoom';
import { useSalvamento } from './useSalvamento';
import { BarraIa } from './BarraIa';
import { EditorCtx } from './contexto';
import { CLIENTE, assinar } from './eventos';
import { FormaNo } from './FormaNo';
import { Seletor, TIPO_ICONE, lembrarIcone } from './simbolos/Seletor';
import { prepararIcones } from './simbolos/carregar';
import { nomeBasico } from './simbolos/desenho';
import { desenho } from './revisao';
import { Situacao } from './Situacao';
import { REGRAS, aplicar, arvoreMapa, corDoFilho, crescerParaTexto, editarNo, encenar, ramoCompleto, tamanhoPara, idsTocados, type Direcao, type Op, type Passo } from './operacoes';
import { modoDe, type AcaoTecla } from './modos';
import { corNaTela } from './paleta';
import { SetaAresta } from './SetaAresta';
import {
  IconeDesfazer,
  IconeForma,
  IconeInverter,
  IconeLixo,
  IconeRefazer,
  IconeTexto,
  IconeTracejado,
} from './Icones';
import {
  CORES,
  FORMAS,
  FORMA_IDS,
  ehDesenho,
  ehForma,
  ehTraco,
  novoId,
  type CorId,
  type FormaData,
  type FormaId,
  type FormaNode,
  type Lado,
  type No,
  type Pincel,
  type QuadroDesenho,
  type QuadroResumo,
  type SetaEdge,
  type TipoDesenho,
  type TracoData,
  type TracoNode,
} from './tipos';

const tiposDeNo = { forma: FormaNo, traco: TracoNo };
const tiposDeAresta = { seta: SetaAresta };
const DISTANCIA = 80;
const DURACAO: Record<Passo['tipo'], number> = { mover: 520, forma: 280, seta: 160, mudar: 220 };
const DURACAO_MAXIMA = 8000;

type CursorIa = { x: number; y: number; texto: string; visivel: boolean };

type Estado = { nodes: No[]; edges: SetaEdge[]; tipo?: TipoDesenho };
export type ControleEditor = { salvar: () => Promise<boolean> };

function serializar(nodes: No[], edges: SetaEdge[], tipo?: TipoDesenho) {
  return JSON.stringify({
    tipo,
    nodes: nodes.map(({ selected, dragging, resizing, measured, ...no }) => no),
    edges: edges.map(({ selected, ...aresta }) => aresta),
  });
}

function digitando(alvo: EventTarget | null) {
  const el = alvo as HTMLElement | null;
  return !!el && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
}

const formaDoVizinho = (forma: FormaId): FormaId =>
  forma === 'losango' || forma === 'texto' ? 'retangulo' : forma;

const caixaDe = (n: No) => ({
  x: n.position.x,
  y: n.position.y,
  w: n.measured?.width ?? n.width ?? 0,
  h: n.measured?.height ?? n.height ?? 0,
});

const novaSeta = (source: string, target: string): SetaEdge => ({ id: novoId(), type: 'seta', source, target, data: {} });

// O React Flow desenha na ordem da lista; o zIndex põe os traços por cima das formas sem reordenar o quadro.
const naTela = new WeakMap<No, No>();
const comCamada = (n: No) => {
  if (!ehTraco(n)) return n;
  let visto = naTela.get(n);
  if (!visto) naTela.set(n, visto = { ...n, zIndex: camada(n) });
  return visto;
};

function tocou(n: TracoNode, a: XY, b: XY, raio: number) {
  const w = n.width ?? 0, h = n.height ?? 0, { x, y } = n.position;
  if (Math.max(a.x, b.x) < x - raio || Math.min(a.x, b.x) > x + w + raio || Math.max(a.y, b.y) < y - raio || Math.min(a.y, b.y) > y + h + raio) return false;
  return tocaTraco(desnormalizarPontos(n.data.pontos, w, h, x, y), a, b, raio + larguraDe(n.data) / 2);
}

// A barra acompanha a seleção sem desaparecer atrás do cabeçalho ou sair pelas laterais.
function SelecaoDesktop({ nos, children }: { nos: No[]; children: ReactNode }) {
  const { x, y, zoom } = useViewport();
  const { getNodesBounds } = useReactFlow<No>();
  const limites = getNodesBounds(nos);
  const centro = x + (limites.x + limites.width / 2) * zoom;
  const topo = y + limites.y * zoom;
  const altura = topo >= 162 ? topo - 88 : topo + limites.height * zoom + 44;
  return <Panel position="top-left" className="selecao-desktop" style={{
    left: `clamp(82px, ${centro - 264}px, calc(100% - 545px))`,
    top: `clamp(74px, ${altura}px, calc(100% - 165px))`,
  }}>{children}</Panel>;
}

const pintar = (fundo: string, borda: string) => ({ fill: corNaTela(fundo), stroke: corNaTela(borda) });

const DESENHO_VAZIO: Record<TipoDesenho, ReactNode> = {
  fluxo: (
    <svg viewBox="0 0 188 78" width="188" height="78" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M43 37q11 1 26-1m-7-5 7 5-6 5m55-4q12 1 25-1m-6-5 7 5-7 5" style={{ stroke: 'var(--traco-desenho, #595565)' }} strokeWidth="1.8"/>
      <rect x="3" y="24" width="40" height="25" rx="13" stroke="#347252" strokeWidth="1.8" fill="#d7f4df" transform="rotate(-5 24 36)"/>
      <path d="M93 12 118 36 95 62 69 36Z" fill="#fff0bb" stroke="#876a28" strokeWidth="1.7"/>
      <path d="M149 22q14-1 30 1 6 0 5 6l-1 19q0 5-5 5l-29-2q-6 0-5-7l1-16q0-6 4-6Z" stroke="#57428e" fill="#e6ddff" strokeWidth="1.8"/>
      <path d="M95 62v7q0 5 5 5h44m-5-5 6 5-6 4" style={{ stroke: 'var(--traco-desenho, #767185)' }} strokeWidth="1.45" strokeDasharray="4 4"/>
    </svg>
  ),
  mapa: (
    <svg viewBox="0 0 188 78" width="188" height="78" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M118 39q14 0 22-14M118 39q14 0 22 16M70 39q-14 0-22-14M70 39q-14 0-22 16" style={{ stroke: 'var(--traco-desenho, #8a87a0)' }} strokeWidth="1.7"/>
      <rect x="68" y="27" width="52" height="24" rx="12" style={pintar('#ffffff', '#3b4150')} strokeWidth="1.8" transform="rotate(-2 94 39)"/>
      <rect x="140" y="13" width="40" height="20" rx="7" style={pintar('#e7f0ff', '#1f3a6b')} strokeWidth="1.6"/>
      <rect x="140" y="46" width="40" height="20" rx="7" style={pintar('#e4f6eb', '#1d4d33')} strokeWidth="1.6" transform="rotate(3 160 56)"/>
      <rect x="8" y="13" width="40" height="20" rx="7" style={pintar('#fde7ee', '#6b2238')} strokeWidth="1.6" transform="rotate(-3 28 23)"/>
      <rect x="8" y="46" width="40" height="20" rx="7" style={pintar('#fff5d4', '#5c4710')} strokeWidth="1.6"/>
    </svg>
  ),
};

type Props = {
  arquivos: Arquivos;
  iaLocal: boolean;
  quadro: QuadroDesenho;
  ref?: Ref<ControleEditor>;
  resumo: QuadroResumo;
  aoErro: (e: unknown) => void;
  /** Botão para guardar de vez um rascunho. Ausente quando o item já está num lugar permanente. */
  guardar?: { botao: string; acao: () => void };
  recarregar: () => void;
  onSalvo: (resumo: QuadroResumo) => void;
  /** Operações que chegaram antes da tela abrir este quadro: são construídas ao montar. */
  pegarPendentes: (quadroId: string) => { operacoes: Op[]; versao: string } | undefined;
  /** Quadro recém-criado nesta tela que abre com a primeira forma do modo, já em edição. Vale uma vez. */
  pegarComeco: (quadroId: string) => boolean;
};

export function Editor({ quadro, ref, arquivos, iaLocal, guardar, resumo, onSalvo, pegarPendentes, aoErro, recarregar, pegarComeco }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState<No>(quadro.nodes);
  const nodesNaTela = useMemo(() => nodes.map(comCamada), [nodes]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<SetaEdge>(quadro.edges);
  const [nome, setNome] = useState(quadro.nome);
  const [tipo, setTipo] = useState(quadro.tipo);
  const tipoAtual = useRef(tipo);
  tipoAtual.current = tipo;
  const modo = modoDe(tipo);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [construindo, setConstruindo] = useState(false);
  const [compacto, compactar] = useState(innerWidth <= 700);
  const [recentes, setRecentes] = useState<ReadonlySet<string>>(new Set());
  const { screenToFlowPosition, getNodes, getEdges, getNode, deleteElements, getViewport, setViewport, setCenter, getZoom, fitBounds, getNodesBounds } = useReactFlow<
    No,
    SetaEdge
  >();
  const area = useRef<HTMLDivElement>(null);
  const [seletor, mostrarSeletor] = useState<'solto' | 'forma' | null>(null);
  const fecharSeletor = useCallback((focar = false) => {
    if (focar) area.current?.querySelector<HTMLButtonElement>('[data-seletor][aria-expanded=true]')?.focus({ preventScroll: true });
    mostrarSeletor(null);
  }, []);
  const campoIa = useRef<HTMLInputElement>(null);
  const areaTransferencia = useRef<Estado | null>(null);
  const [ferramenta, setFerramenta] = useState<Ferramenta | null>(null);
  const ferramentaAtual = useRef(ferramenta);
  ferramentaAtual.current = ferramenta;
  const [pincel, mudarPincel] = usePincel();

  const serial = useMemo(() => serializar(nodes, edges, tipo), [nodes, edges, tipo]);
  const animando = useRef(false);
  const montado = useRef(true);
  const salvarEstado = useSalvamento(quadro, { serial, nome }, animando, getViewport, onSalvo);
  const { salvar, pendente, receber, conflito, erro, atual, documentoAtual, gravando } = salvarEstado;
  useImperativeHandle(ref, () => ({ salvar }), [salvar]);
  useEffect(() => {
    montado.current = true;
    const ajustar = () => compactar(innerWidth <= 700);
    window.addEventListener('resize', ajustar);
    return () => { montado.current = false; window.removeEventListener('resize', ajustar); };
  }, []);

  // Em fluxos longos, abrir no começo em escala legível. O botão de enquadrar mostra o conjunto.
  useEffect(() => {
    const alvo = area.current;
    if (!alvo) return;
    let anterior = 0;
    const obs = new ResizeObserver(([entrada]) => {
      const { width: w, height: h } = entrada.contentRect;
      if (!w || !h || (anterior && Math.abs(w - anterior) < 48)) return;
      const primeira = !anterior;
      anterior = w;
      const nos = getNodes();
      if (!nos.length || animando.current) return;
      const pequeno = innerWidth <= 700;
      const cima = pequeno ? 123 : 105, baixo = pequeno ? 163 : 110;
      const esquerda = pequeno ? 24 : 96, direita = pequeno ? 24 : 64;
      const l = getNodesBounds(nos);
      const livreW = Math.max(100, w - esquerda - direita);
      const livreH = Math.max(100, h - cima - baixo);
      const inicio = [...nos].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)[0];
      const xMeio = inicio.position.x + (inicio.width || 0) / 2;
      const { x, y, zoom: escala } = getViewport();
      const visivel = nos.some(n => {
        const cx = (n.position.x + (n.width ?? 0) / 2) * escala + x;
        const cy = (n.position.y + (n.height ?? 0) / 2) * escala + y;
        return cx > esquerda && cx < w - direita && cy > cima && cy < h - baixo;
      });
      if (visivel && ((primeira && quadro.viewport && quadro.armazenamento !== 'local' && !pequeno) ||
        (!primeira && !pequeno && escala >= .65))) return;
      const zoom = Math.min(pequeno ? 1 : 1.07, Math.max(.8, Math.min(livreW / l.width, livreH / l.height)));
      const cx = l.width * zoom <= livreW ? l.x + l.width / 2 : xMeio;
      void setViewport({ zoom, x: esquerda + livreW / 2 - cx * zoom,
        y: cima + Math.max(0, (livreH - l.height * zoom) / 2) - l.y * zoom });
    });
    obs.observe(alvo);
    return () => obs.disconnect();
  }, [getNodes, getNodesBounds, getViewport, setViewport, quadro]);

  // Histórico: cada estado estável (250 ms sem mudança) vira um passo de desfazer.
  const historico = useRef({ passado: [] as string[], futuro: [] as string[], atual: serial });
  // Uma passada de borracha é um passo de desfazer, mesmo que demore.
  const apagando = useRef(false);
  const registrar = useCallback((s: string) => {
    const h = historico.current;
    if (s === h.atual) return;
    h.passado.push(h.atual);
    if (h.passado.length > 300) h.passado.shift();
    h.atual = s;
    h.futuro = [];
  }, []);
  useEffect(() => {
    if (animando.current || apagando.current) return;
    const t = setTimeout(() => registrar(serial), 250);
    return () => clearTimeout(t);
  }, [serial, registrar]);

  const restaurar = useCallback(
    (s: string) => {
      const estado: Estado = JSON.parse(s);
      setNodes(estado.nodes);
      setEdges(estado.edges);
      setTipo(estado.tipo);
      setEditandoId(null);
    },
    [setNodes, setEdges],
  );
  const desfazer = useCallback(() => {
    registrar(serializar(getNodes(), getEdges(), tipo));
    const h = historico.current;
    const anterior = h.passado.pop();
    if (anterior === undefined) return;
    h.futuro.push(h.atual);
    h.atual = anterior;
    restaurar(anterior);
  }, [registrar, restaurar, getNodes, getEdges, tipo]);
  const refazer = useCallback(() => {
    const h = historico.current;
    const proximo = h.futuro.pop();
    if (proximo === undefined) return;
    h.passado.push(h.atual);
    h.atual = proximo;
    restaurar(proximo);
  }, [restaurar]);

  // Caneta e borracha: cada traço é um nó e um passo de desfazer. A borracha leva o traço inteiro que tocar.
  const caneta = useCaneta({
    ferramenta: construindo ? null : ferramenta,
    ponto: (e) => screenToFlowPosition({ x: e.clientX, y: e.clientY }, { snapToGrid: false }),
    aceita: (alvo) => !!alvo.closest('.react-flow') && !alvo.closest('.react-flow__panel'),
    aoTracar: (pontos) => {
      const { caixa, pontos: relativos } = tracoEmCaixa(pontos, pincel, 0.5 / getZoom());
      const no: TracoNode = {
        id: novoId(), type: 'traco', position: { x: caixa.x, y: caixa.y }, width: caixa.w, height: caixa.h,
        data: { ...pincel, pontos: relativos },
      };
      registrar(serializar(getNodes(), getEdges(), tipoAtual.current));
      setNodes((ns) => [...ns, no]);
    },
    aoApagar: (a, b) => {
      if (!apagando.current) {
        apagando.current = true;
        registrar(serializar(getNodes(), getEdges(), tipoAtual.current));
      }
      const raio = 9 / getZoom();
      const ids = new Set(getNodes().filter((n) => ehTraco(n) && tocou(n, a, b, raio)).map((n) => n.id));
      if (ids.size) setNodes((ns) => ns.filter((n) => !ids.has(n.id)));
    },
    aoFimApagar: () => {
      apagando.current = false;
      registrar(serializar(getNodes(), getEdges(), tipoAtual.current));
    },
  });
  const escolherFerramenta = useCallback((f: Ferramenta | null) => {
    setFerramenta(f);
    if (!f) return;
    setEditandoId(null);
    mostrarSeletor(null);
    setNodes((ns) => (ns.some((n) => n.selected) ? ns.map((n) => ({ ...n, selected: false })) : ns));
    setEdges((es) => (es.some((e) => e.selected) ? es.map((e) => ({ ...e, selected: false })) : es));
  }, [setNodes, setEdges]);

  // Mudanças que chegam de fora (MCP, IA, outra aba) são construídas na tela, peça por peça.
  const fila = useRef<Promise<void>>(Promise.resolve());
  const [nascendo, setNascendo] = useState<ReadonlySet<string>>(new Set());
  const [cursorIa, setCursorIa] = useState<CursorIa | null>(null);

  const destacar = useCallback((ids: string[]) => {
    setRecentes(new Set(ids));
    setTimeout(() => setRecentes(new Set()), 1800);
  }, []);

  const acompanhar = useCallback(
    (c: ReturnType<typeof caixaDe>) => {
      if (!area.current) return;
      const r = area.current.getBoundingClientRect();
      const a = screenToFlowPosition({ x: r.left + (compacto ? 24 : 88), y: r.top + (compacto ? 118 : 76) });
      const b = screenToFlowPosition({ x: r.right - (compacto ? 24 : 48), y: r.bottom - (compacto ? 152 : 116) });
      if (c.x < a.x || c.y < a.y || c.x + c.w > b.x || c.y + c.h > b.y)
        void setCenter(c.x + c.w / 2, c.y + c.h / 2, { zoom: getZoom(), duration: reduzido() ? 0 : 320 });
    },
    [screenToFlowPosition, setCenter, getZoom, compacto],
  );

  const enquadrarSeFora = useCallback(
    (nos: No[], duracao: number) => {
      if (!nos.length) return;
      if (!area.current) return;
      const r = area.current.getBoundingClientRect();
      const a = screenToFlowPosition({ x: r.left + (compacto ? 24 : 88), y: r.top + (compacto ? 118 : 76) });
      const b = screenToFlowPosition({ x: r.right - (compacto ? 24 : 48), y: r.bottom - (compacto ? 152 : 116) });
      const limites = getNodesBounds(nos);
      const cabe =
        limites.x >= a.x && limites.y >= a.y && limites.x + limites.width <= b.x && limites.y + limites.height <= b.y;
      if (!cabe) void fitBounds(limites, { padding: moldura(), duration: duracao });
    },
    [screenToFlowPosition, fitBounds, getNodesBounds, compacto],
  );

  /** Leva a câmera até onde a IA vai mexer, antes de começar a desenhar. */
  const puxarCamera = useCallback(
    async (nos: No[]) => {
      if (!nos.length) return;
      if (!area.current) return;
      const r = area.current.getBoundingClientRect();
      const a = screenToFlowPosition({ x: r.left + (compacto ? 24 : 88), y: r.top + (compacto ? 118 : 76) });
      const b = screenToFlowPosition({ x: r.right - (compacto ? 24 : 48), y: r.bottom - (compacto ? 152 : 116) });
      const l = getNodesBounds(nos);
      const visivel = l.x >= a.x && l.y >= a.y && l.x + l.width <= b.x && l.y + l.height <= b.y;
      if (visivel) return;
      const cabeNoZoom = l.width <= b.x - a.x && l.height <= b.y - a.y;
      if (cabeNoZoom) await setCenter(l.x + l.width / 2, l.y + l.height / 2, { zoom: getZoom(), duration: reduzido() ? 0 : 450 });
      else await fitBounds(l, { padding: moldura(), duration: reduzido() ? 0 : 450 });
    },
    [screenToFlowPosition, setCenter, getZoom, fitBounds, getNodesBounds, compacto],
  );

  const deslizar = useCallback(
    (alvos: { id: string; x: number; y: number }[], ms: number, inicio = getNodes()) =>
      new Promise<void>((resolve) => {
        const de = new Map(inicio.map((n) => [n.id, n.position]));
        const para = new Map(alvos.map((a) => [a.id, a]));
        const t0 = performance.now();
        const quadroAnimado = (agora: number) => {
          const k = Math.min(1, (agora - t0) / ms);
          const e = 1 - (1 - k) ** 3;
          setNodes((ns) =>
            ns.map((n) => {
              const a = para.get(n.id);
              const p = de.get(n.id);
              return a && p ? { ...n, position: { x: p.x + (a.x - p.x) * e, y: p.y + (a.y - p.y) * e } } : n;
            }),
          );
          if (k < 1) requestAnimationFrame(quadroAnimado);
          else resolve();
        };
        requestAnimationFrame(quadroAnimado);
      }),
    [getNodes, setNodes],
  );

  const construir = useCallback(
    async (ops: Op[], versao?: string) => {
      if (!montado.current) return;
      if (pendente()) { conflito(); return; }
      animando.current = true;
      setEditandoId(null);
      setConstruindo(true);
      mostrarSeletor(null);
      if (document.hidden)
        await new Promise<void>((pronto) => {
          const voltou = () => {
            if (document.hidden) return;
            document.removeEventListener('visibilitychange', voltou);
            pronto();
          };
          document.addEventListener('visibilitychange', voltou);
        });
      if (!montado.current) return;
      const base = { nome: atual.current.nome, nodes: getNodes(), edges: getEdges(), tipo: tipoAtual.current };
      const final = aplicar(base, ops) as Omit<ReturnType<typeof aplicar>, 'tipo'> & Estado;
      setTipo(final.tipo);

      const tocados = new Set(idsTocados(ops));
      const alvos = final.nodes.filter((n) => tocados.has(n.id));
      // Uma falha de rede não deve impedir a aplicação de uma mudança já salva.
      await Promise.all([puxarCamera(alvos), prepararIcones(alvos.filter(ehForma)).catch(() => undefined)]);

      const passos = reduzido() ? [] : encenar(base, ops);
      const pesos = passos.map((p) => DURACAO[p.tipo]);
      const escala = Math.min(1, DURACAO_MAXIMA / Math.max(1, pesos.reduce((x, y) => x + y, 0)));
      const novos = new Set<string>();
      for (const [i, passo] of passos.entries()) {
        if (!montado.current) return;
        const ms = pesos[i] * escala;
        if (passo.tipo === 'mover') {
          const duracao = Math.max(260, ms);
          enquadrarSeFora(final.nodes, duracao);
          await deslizar(passo.alvos, duracao);
          continue;
        }
        const r = aplicar({ nome: atual.current.nome, nodes: getNodes(), edges: getEdges() }, passo.ops);
        if (passo.tipo === 'mudar') destacar(idsTocados(passo.ops));
        else {
          for (const id of idsTocados(passo.ops)) novos.add(id);
          setNascendo(new Set(novos));
        }
        setNodes(r.nodes);
        setEdges(r.edges);
        setNome(r.nome);
        const foco = r.nodes.filter(ehForma).find((n) => n.id === passo.foco);
        if (foco) {
          const c = caixaDe(foco);
          setCursorIa({ x: c.x + c.w - 8, y: c.y + c.h - 8, texto: foco.data.texto || (foco.data.icone && nomeBasico(foco.data.icone)) || '', visivel: true });
          acompanhar(c);
        }
        await new Promise((r) => setTimeout(r, ms));
      }
      // A cena encenada pode reordenar os passos. Só a versão completa já gravada é a referência do editor.
      if (!montado.current) return;
      setNodes(final.nodes);
      setEdges(final.edges);
      setNome(final.nome);
      receber(serializar(final.nodes, final.edges, final.tipo), final.nome, versao);
      await new Promise<void>(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok())));
      animando.current = false;
      setConstruindo(false);
      registrar(atual.current.serial);
      setTimeout(() => setNascendo(new Set()), 1000);
      setTimeout(() => setCursorIa((c) => c && { ...c, visivel: false }), 1500);
    },
    [
      getNodes,
      getEdges,
      setNodes,
      setEdges,
      deslizar,
      destacar,
      acompanhar,
      enquadrarSeFora,
      puxarCamera,
      receber, pendente, conflito, atual,
      registrar,
    ],
  );

  useEffect(() => {
    const construirNaFila = (ops: Op[], versao?: string) => {
      fila.current = fila.current.then(() => construir(ops, versao)).catch((e) => {
        animando.current = false;
        setConstruindo(false);
        conflito();
        aoErro(e);
      });
    };
    const cancelar = assinar(ev => {
      if (ev.tipo === 'operacoes' && ev.quadroId === quadro.id) {
        construirNaFila(ev.operacoes, ev.versao);
      } else if (ev.tipo === 'reconectado' || (ev.tipo === 'salvo' && ev.quadroId === quadro.id && ev.origem !== CLIENTE)) {
        fila.current = fila.current.then(async () => {
          if (pendente()) { conflito(); return; }
          const q = await api.abrir(quadro.id);
          if (!montado.current) return;
          if (pendente()) { conflito(); return; }
          if (!ehDesenho(q)) return;
          receber(serializar(q.nodes, q.edges, q.tipo), q.nome, q.versao);
          setTipo(q.tipo);
          setNodes(q.nodes);
          setEdges(q.edges);
          setNome(q.nome);
        }).catch(aoErro);
      }
    });
    const pendentes = pegarPendentes(quadro.id);
    if (pendentes) construirNaFila(pendentes.operacoes, pendentes.versao);
    return cancelar;
  }, [quadro.id, quadro.versao, construir, setNodes, setEdges, pegarPendentes, conflito, receber, pendente, aoErro]);

  // Criação de formas
  const criarNo = useCallback(
    (forma: FormaId, centro: XYPosition, cor?: CorId, icone?: string, inicio?: { texto: string; largura: number; altura: number }) => {
      const { largura, altura } = inicio ?? (icone ? tamanhoPara(forma, '', icone) : FORMAS[forma]);
      const no: FormaNode = {
        id: novoId(),
        type: 'forma',
        position: { x: centro.x - largura / 2, y: centro.y - altura / 2 },
        width: largura,
        height: altura,
        selected: true,
        data: { texto: inicio?.texto ?? '', forma, cor: cor ?? FORMAS[forma].cor, ...(icone && { icone }) },
      };
      setFerramenta(null);
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), no]);
      setEdges((es) => es.map((e) => ({ ...e, selected: false })));
      setEditandoId(icone ? null : no.id);
      return no;
    },
    [setNodes, setEdges],
  );

  const centroDaTela = useCallback(() => {
    const r = area.current!.getBoundingClientRect();
    return screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  }, [screenToFlowPosition]);

  const iniciar = useCallback(() => {
    const { forma, cor, ...inicio } = modo.inicio;
    criarNo(forma, centroDaTela(), cor, undefined, inicio);
  }, [modo, criarNo, centroDaTela]);
  useEffect(() => {
    if (pegarComeco(quadro.id)) iniciar();
  }, [pegarComeco, quadro.id, iniciar]);

  // O layout do modo refaz as posições e desliza como nas mudanças que chegam da IA.
  const reorganizar = useCallback((ns: No[], es: SetaEdge[]) => {
    const base = { nome: '', nodes: ns, edges: es };
    const final = aplicar(base, REGRAS[tipoAtual.current ?? 'fluxo'].organizar(base)).nodes;
    setEdges(es);
    if (reduzido()) setNodes(final);
    else {
      setNodes(ns);
      void deslizar(final.map((n) => ({ id: n.id, ...n.position })), 280, ns);
    }
    return final;
  }, [setNodes, setEdges, deslizar]);

  const apagarRamos = useCallback(() => {
    const ns = getNodes();
    const estado = { nome: '', nodes: ns, edges: getEdges() };
    const ids = new Set(ns.filter((n) => n.selected).flatMap((n) => ramoCompleto(estado, n.id)));
    setEditandoId(null);
    reorganizar(ns.filter((n) => !ids.has(n.id)),
      estado.edges.filter((e) => !e.selected && !ids.has(e.source) && !ids.has(e.target)));
  }, [getNodes, getEdges, reorganizar]);

  const executar = useCallback((acao: AcaoTecla, id: string) => {
    if (animando.current) return;
    if (acao === 'editar') return setEditandoId(id);
    if (acao === 'apagarRamo') return apagarRamos();
    const ns = getNodes();
    const es = getEdges();
    const estado = { nome: '', nodes: ns, edges: es };
    const paiId = (acao === 'irmao' && arvoreMapa(estado)?.pai.get(id)) || id;
    const pai = ns.find((n) => n.id === paiId);
    if (!pai) return;
    const c = caixaDe(pai);
    const { largura, altura } = FORMAS.retangulo;
    const novo: FormaNode = {
      id: novoId(), type: 'forma', width: largura, height: altura, selected: true,
      position: { x: c.x + (c.w - largura) / 2, y: c.y + (c.h - altura) / 2 },
      data: { texto: '', forma: 'retangulo', cor: corDoFilho(estado, paiId) },
    };
    const seta = novaSeta(paiId, novo.id);
    // O irmão entra logo depois da forma atual na ordem dos ramos.
    const depois = paiId === id ? -1 : es.findIndex((e) => e.source === paiId && e.target === id);
    const arestas = depois < 0 ? [...es, seta] : es.toSpliced(depois + 1, 0, seta);
    const final = reorganizar([...ns.map((n) => ({ ...n, selected: false })), novo], arestas.map((e) => ({ ...e, selected: false })));
    setEditandoId(novo.id);
    const destino = final.find((n) => n.id === novo.id);
    if (destino) acompanhar(caixaDe(destino));
  }, [getNodes, getEdges, reorganizar, apagarRamos, acompanhar]);

  const confirmarTexto = useCallback((id: string, texto: string) => {
    setEditandoId(null);
    const ns = getNodes().map((n) => n.id !== id || !ehForma(n) ? n : editarNo(n, {
      texto, ...(n.data.icone || modo.crescerComTexto ? crescerParaTexto(n, { texto }) : {}),
    }));
    if (modo.crescerComTexto) reorganizar(ns, getEdges());
    else setNodes(ns);
  }, [getNodes, getEdges, setNodes, reorganizar, modo]);

  const criarVizinho = useCallback(
    (origemId: string, lado: Lado) => {
      if (modo.mais) return executar(modo.mais, origemId);
      const origem = getNode(origemId);
      if (!origem || !ehForma(origem) || animando.current) return;
      const o = caixaDe(origem);
      const forma = formaDoVizinho(origem.data.forma);
      const { largura, altura } = FORMAS[forma];
      const centro = {
        top: { x: o.x + o.w / 2, y: o.y - DISTANCIA - altura / 2 },
        bottom: { x: o.x + o.w / 2, y: o.y + o.h + DISTANCIA + altura / 2 },
        left: { x: o.x - DISTANCIA - largura / 2, y: o.y + o.h / 2 },
        right: { x: o.x + o.w + DISTANCIA + largura / 2, y: o.y + o.h / 2 },
      }[lado];

      const horizontal = lado === 'left' || lado === 'right';
      const ocupado = (c: XYPosition) =>
        getNodes().some((n) => {
          const b = caixaDe(n);
          return (
            Math.abs(b.x + b.w / 2 - c.x) < (b.w + largura) / 2 + 8 &&
            Math.abs(b.y + b.h / 2 - c.y) < (b.h + altura) / 2 + 8
          );
        });
      for (let i = 0; i < 20 && ocupado(centro); i++) {
        if (horizontal) centro.y += altura + 32;
        else centro.x += largura + 32;
      }

      const cor = origem.data.forma === forma ? origem.data.cor : undefined;
      const novo = criarNo(forma, centro, cor);
      acompanhar(caixaDe(novo));
      setEdges((es) => [...es, novaSeta(origemId, novo.id)]);
    },
    [getNode, getNodes, criarNo, setEdges, acompanhar, modo, executar],
  );

  const onConnect: OnConnect = useCallback(
    (c) => setEdges((es) => addEdge({ ...novaSeta(c.source, c.target), sourceHandle: c.sourceHandle }, es)),
    [setEdges],
  );

  const onConnectEnd: OnConnectEnd = useCallback(
    (evento, estado) => {
      if (estado.isValid || !estado.fromNode) return;
      const { clientX, clientY } = 'changedTouches' in evento ? evento.changedTouches[0] : evento;
      const ponto = screenToFlowPosition({ x: clientX, y: clientY });
      const origemId = estado.fromNode.id;
      if (modo.mais) return executar(modo.mais, origemId);
      const alvo = getNodes().find((n) => {
        if (n.id === origemId || !ehForma(n)) return false;
        const c = caixaDe(n);
        return ponto.x >= c.x && ponto.x <= c.x + c.w && ponto.y >= c.y && ponto.y <= c.y + c.h;
      });
      if (alvo) {
        setEdges((es) => addEdge(novaSeta(origemId, alvo.id), es));
        return;
      }
      const origem = getNode(origemId);
      const novo = criarNo(formaDoVizinho(origem && ehForma(origem) ? origem.data.forma : 'retangulo'), ponto);
      setEdges((es) => [...es, novaSeta(origemId, novo.id)]);
    },
    [screenToFlowPosition, getNodes, getNode, criarNo, setEdges, modo, executar],
  );

  // Seleção
  const nosSelecionados = nodes.filter((n) => n.selected);
  const formasSelecionadas = nosSelecionados.filter(ehForma);
  const tracosSelecionados = nosSelecionados.filter(ehTraco);
  const arestasSelecionadas = edges.filter((e) => e.selected);

  const mudarNos = (mudanca: { cor?: CorId; forma?: FormaId; icone?: string | null }, alvo?: string) => {
    registrar(serializar(getNodes(), getEdges(), tipo));
    setNodes(ns => ns.map(n => {
      if (!ehForma(n) || (alvo ? n.id !== alvo : !n.selected)) return n;
      const ajuste = n.data.icone || mudanca.icone ? crescerParaTexto(n, mudanca) : {};
      return editarNo(n, { ...mudanca, ...ajuste });
    }));
  };

  function inserirIcone(id: string, naForma: boolean, ponto?: XYPosition, alvo?: string) {
    if (animando.current) return;
    lembrarIcone(id);
    fecharSeletor();
    if (naForma || alvo) mudarNos({ icone: id }, alvo);
    else {
      const centro = ponto ?? centroDaTela();
      if (!ponto) {
        // Ao inserir várias vezes, mantenha os símbolos visíveis e separados.
        const caixas = getNodes().map(caixaDe);
        for (let i = 0; i < 40; i++) {
          if (!caixas.some(c => Math.abs(c.x + c.w/2 - centro.x) < c.w/2 + 44 &&
            Math.abs(c.y + c.h/2 - centro.y) < c.h/2 + 44)) break;
          centro.x += 96;
          if (i % 4 === 3) { centro.x -= 384; centro.y += 96; }
        }
      }
      registrar(serializar(getNodes(), getEdges(), tipo));
      const novo = criarNo('texto', centro, 'branco', id);
      if (!ponto) acompanhar(caixaDe(novo));
    }
  }
  const atualIcone = formasSelecionadas[0]?.data.icone;
  const mesmoIcone = formasSelecionadas.every(n => n.data.icone === atualIcone) ? atualIcone : undefined;
  const comIcone = formasSelecionadas.some(n => !!n.data.icone);
  const acaoIcone = comIcone ? 'Trocar ícone' : 'Adicionar ícone';
  const seletorADireita = seletor === 'forma' && formasSelecionadas.length > 0 && !!area.current &&
    getNodesBounds(formasSelecionadas).x < centroDaTela().x;
  const mudarTracos = (p: Pincel) => {
    registrar(serializar(getNodes(), getEdges(), tipo));
    setNodes(ns => ns.map(n => ehTraco(n) && n.selected ? { ...n, data: { pontos: n.data.pontos, ...p } } : n));
  };
  const mudarArestas = (mudar: (e: SetaEdge) => SetaEdge) =>
    setEdges((es) => es.map((e) => (e.selected ? mudar(e) : e)));
  const apagarSelecao = useCallback(
    () => deleteElements({ nodes: getNodes().filter((n) => n.selected), edges: getEdges().filter((e) => e.selected) }),
    [deleteElements, getNodes, getEdges],
  );

  const copiar = useCallback(() => {
    const ns = getNodes().filter((n) => n.selected);
    if (!ns.length) return;
    const ids = new Set(ns.map((n) => n.id));
    areaTransferencia.current = {
      nodes: ns,
      edges: getEdges().filter((e) => ids.has(e.source) && ids.has(e.target)),
    };
  }, [getNodes, getEdges]);

  const colar = useCallback(() => {
    const copia = areaTransferencia.current;
    if (!copia) return;
    const novosIds = new Map(copia.nodes.map((n) => [n.id, novoId()]));
    const novosNos = copia.nodes.map((n) => ({
      ...n,
      id: novosIds.get(n.id)!,
      position: { x: n.position.x + 24, y: n.position.y + 24 },
      selected: true,
    }));
    const novasArestas = copia.edges.map((e) => ({
      ...e,
      id: novoId(),
      source: novosIds.get(e.source)!,
      target: novosIds.get(e.target)!,
      selected: false,
    }));
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), ...novosNos]);
    setEdges((es) => [...es.map((e) => ({ ...e, selected: false })), ...novasArestas]);
    areaTransferencia.current = { nodes: novosNos, edges: novasArestas };
  }, [setNodes, setEdges]);

  useEffect(() => {
    const teclas = (e: KeyboardEvent) => {
      if (digitando(e.target) || animando.current || document.querySelector('dialog[open]') ||
          (e.target as Element | null)?.closest('aside,select,[inert]')) return;
      const mod = e.metaKey || e.ctrlKey;
      const tecla = e.key.toLowerCase();
      const acao = !mod && !e.altKey && !e.shiftKey ? modo.teclas[e.key] : undefined;
      const sel = getNodes().filter((n) => n.selected);
      if (acao === 'apagarRamo' && (sel.length || getEdges().some((a) => a.selected))) {
        e.preventDefault();
        apagarRamos();
      } else if (acao && acao !== 'apagarRamo' && sel.length === 1) {
        e.preventDefault();
        executar(acao, sel[0].id);
      } else if (mod && tecla === 'z') {
        e.preventDefault();
        if (e.shiftKey) refazer();
        else desfazer();
      } else if (mod && tecla === 'y') {
        e.preventDefault();
        refazer();
      } else if (mod && tecla === 'c') copiar();
      else if (mod && tecla === 'v') colar();
      else if (mod && tecla === 'd') {
        e.preventDefault();
        copiar();
        colar();
      } else if (mod && tecla === 'a') {
        e.preventDefault();
        setNodes((ns) => ns.map((n) => ({ ...n, selected: true })));
      } else if (!mod && e.key === '/' && campoIa.current) {
        e.preventDefault();
        campoIa.current?.focus();
      } else if (!mod && e.key === 'Enter') {
        const sel = getNodes().filter((n) => n.selected);
        if (sel.length === 1) {
          e.preventDefault();
          setEditandoId(sel[0].id);
        }
      } else if (!mod && !e.altKey && (tecla === 'i' || tecla === '8')) {
        e.preventDefault();
        setFerramenta(null);
        mostrarSeletor(getNodes().some(n => n.selected) ? 'forma' : 'solto');
      } else if (!mod && !e.altKey && (tecla === 'p' || tecla === 'e')) {
        e.preventDefault();
        escolherFerramenta(tecla === 'p' ? 'caneta' : 'borracha');
      } else if (e.key === 'Escape' && ferramentaAtual.current) {
        escolherFerramenta(null);
      } else if (!mod && !e.altKey && /^[1-7]$/.test(e.key)) {
        criarNo(FORMA_IDS[Number(e.key) - 1], centroDaTela());
      }
    };
    window.addEventListener('keydown', teclas);
    return () => window.removeEventListener('keydown', teclas);
  }, [desfazer, refazer, copiar, colar, criarNo, centroDaTela, getNodes, getEdges, setNodes, modo, executar, apagarRamos, escolherFerramenta]);

  const aoSoltar = async (e: DragEvent) => {
    const icone = e.dataTransfer.getData(TIPO_ICONE);
    if (icone && !animando.current) {
      e.preventDefault();
      const ponto = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const alvo = (e.target as Element).closest<HTMLElement>('.react-flow__node')?.dataset.id;
      if (e.dataTransfer.types.includes(TIPO_ICONE) && (await import('./simbolos/validar')).iconeValido(icone)) {
        inserirIcone(icone, false, ponto, alvo);
      }
      return;
    }
    const forma = e.dataTransfer.getData('application/x-forma') as FormaId;
    if (animando.current || !FORMA_IDS.includes(forma)) return;
    e.preventDefault();
    criarNo(forma, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
  };

  const aoClicarDuasVezes = (e: MouseEvent) => {
    if (animando.current || ferramenta || !(e.target as Element).classList.contains('react-flow__pane')) return;
    criarNo('retangulo', screenToFlowPosition({ x: e.clientX, y: e.clientY }));
  };

  const exportarPng = async () => {
    const todos = getNodes();
    if (!todos.length) return;
    setNodes((ns) => ns.map((n) => ({ ...n, selected: false })));
    setEdges((es) => es.map((e) => ({ ...e, selected: false })));
    await Promise.all([document.fonts.ready, prepararIcones(todos.filter(ehForma))]);
    const limites = getNodesBounds(todos);
    const escala = Math.min(1, 6200 / (Math.max(limites.width, limites.height) + 112));
    const largura = Math.ceil((limites.width + 112) * escala);
    const altura = Math.ceil((limites.height + 112) * escala);
    const vp = getViewportForBounds(limites, largura, altura, escala, escala, 0);
    const alvo = area.current!.querySelector<HTMLElement>('.react-flow__viewport')!;
    await new Promise<void>(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok())));
    // Nunca baixar uma versão silenciosamente incompleta se um arquivo falhou ao abrir.
    if (alvo.querySelectorAll('.forma .simbolo-fluxo[data-icone]').length !== todos.filter(n => ehForma(n) && n.data.icone).length) {
      throw Error('Ainda há ícones pendentes.');
    }
    // A imagem sai sempre no tema claro, mesmo com a tela no escuro: uma cópia do desenho é fotografada
    // num trecho claro fora da tela, sem a página piscar.
    const claro = document.createElement('div');
    claro.dataset.theme = 'light';
    claro.style.cssText = `position:fixed;top:0;left:${-largura - 100}px;width:${largura}px;height:${altura}px;color:var(--tinta);pointer-events:none`;
    const fluxo = Object.assign(document.createElement('div'), { className: 'react-flow' });
    const copia = alvo.cloneNode(true) as HTMLElement;
    fluxo.append(copia);
    claro.append(fluxo);
    document.body.append(claro);
    const url = await toPng(copia, {
      backgroundColor: '#ffffff',
      width: largura,
      height: altura,
      pixelRatio: Math.min(2, Math.sqrt(24000000 / (largura * altura))),
      preferredFontFormat: 'woff2',
      style: { width: `${largura}px`, height: `${altura}px`, transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})` },
      filter: (el) => {
        const c = (el as HTMLElement).classList;
        return !['react-flow__handle','mais','react-flow__resize-control','cursor-ia','react-flow__nodesselection'].some(classe => c?.contains(classe));
      },
    }).finally(() => claro.remove());
    baixar(url, nome, '.png');
  };

  const distribuir = (direcao?: Direcao) => {
    const base = { nome, nodes, edges };
    const final = aplicar(base, REGRAS[tipo ?? 'fluxo'].organizar(base, direcao));
    setNodes(final.nodes);
    void fitBounds(getNodesBounds(final.nodes), { padding: moldura(), duration: reduzido() ? 0 : 350 });
  };

  const ctx = useMemo(
    () => ({ editandoId, setEditandoId, criarVizinho, recentes, nascendo, modo, executar, confirmarTexto }),
    [editandoId, criarVizinho, recentes, nascendo, modo, executar, confirmarTexto],
  );
  // Um ponto de vista gravado em uma tela larga pode ficar completamente fora do celular.
  const vp = compacto ? undefined : quadro.viewport;

  const ferramentas = nosSelecionados.length > 0 && !editandoId && !construindo && (formasSelecionadas.length === 0 ? (
    <div className="barra-flutuante barra-tracos">
      <BarraCaneta pincel={pincelDe(tracosSelecionados[0].data)} mudar={mudarTracos}/>
      <span className="divisor" />
      <button title="Apagar" aria-label="Apagar" onClick={apagarSelecao}><IconeLixo /></button>
    </div>
  ) : (
    <div className="barra-flutuante">
      <button data-seletor="forma" title={acaoIcone + ' (I)'} aria-label={acaoIcone}
        className={'escolher-icone' + (comIcone ? ' ativa' : '')}
        aria-expanded={seletor === 'forma'} aria-controls="seletor-icones"
        onClick={() => mostrarSeletor(seletor === 'forma' ? null : 'forma')}>
        <Shapes size={18}/>
      </button>
      <span className="divisor" />
      {(Object.keys(CORES) as CorId[]).map((cor) => (
        <button
          key={cor}
          className={`amostra${formasSelecionadas.every((n) => n.data.cor === cor) ? ' ativa' : ''}`}
          style={{ background: corNaTela(CORES[cor].fundo), borderColor: corNaTela(CORES[cor].borda) }}
          title={CORES[cor].nome}
          aria-label={CORES[cor].nome}
          aria-pressed={formasSelecionadas.every(n => n.data.cor === cor)}
          onClick={() => mudarNos({ cor })}
        />
      ))}
      <span className="divisor" />
      {FORMA_IDS.map((forma) => (
        <button
          key={forma}
          className={formasSelecionadas.every((n) => n.data.forma === forma) ? 'ativa' : ''}
          title={FORMAS[forma].nome}
          aria-label={'Transformar em ' + FORMAS[forma].nome}
          aria-pressed={formasSelecionadas.every(n => n.data.forma === forma)}
          onClick={() => mudarNos({ forma })}
        >
          <IconeForma forma={forma} />
        </button>
      ))}
      <span className="divisor" />
      <button title="Apagar" onClick={apagarSelecao}>
        <IconeLixo />
      </button>
    </div>
  ));
  const desenhando = !!ferramenta && !construindo;

  return (
    <EditorCtx.Provider value={ctx}>
      <div className={'editor modo-' + (tipo ?? 'fluxo') + (desenhando ? ' com-' + ferramenta : '')} ref={area} onDoubleClick={aoClicarDuasVezes}
        onPointerDownCapture={caneta.eventos.onPointerDown} onPointerMove={caneta.eventos.onPointerMove}
        onPointerUp={caneta.eventos.onPointerUp} onPointerCancel={caneta.eventos.onPointerCancel}>
        <ReactFlow
          className={construindo ? "em-construcao" : undefined}
          nodes={nodesNaTela}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onConnectEnd={onConnectEnd}
          onEdgeDoubleClick={(_, aresta) => { if (!construindo) setEditandoId(aresta.id); }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={aoSoltar}
          nodeTypes={tiposDeNo}
          edgeTypes={tiposDeAresta}
          connectionMode={ConnectionMode.Loose}
          connectionRadius={28}
          defaultViewport={vp}
          minZoom={0.025}
          maxZoom={3}
          snapToGrid
          snapGrid={[8, 8]}
          zoomOnDoubleClick={false}
          panOnScroll
          selectionOnDrag={!compacto && !construindo && !desenhando}
          nodesDraggable={!construindo && !desenhando}
          nodesConnectable={!construindo && !desenhando}
          elementsSelectable={!construindo && !desenhando}
          panOnDrag={compacto && !desenhando ? true : [1, 2]}
          selectionMode={SelectionMode.Partial}
          deleteKeyCode={construindo || seletor || modo.teclas.Delete ? null : ['Backspace', 'Delete']}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--quadro-pontos, #d6d5cf)" />
          <Panel position="bottom-left" className="zoom-area"><Zoom/></Panel>
          {!compacto && nodes.length > 4 && <MiniMap
            position="bottom-right"
            style={{ width: 142, height: 92 }}
            pannable
            zoomable
            nodeColor={(n) => corNaTela(n.type === 'traco' ? corDe(n.data as TracoData) : CORES[(n.data as FormaData).cor].borda)}
            maskColor="var(--quadro-mascara, rgba(246, 244, 238, 0.7))"
          />}

          <Panel position="top-left" className="cabecalho">
            <div className="identidade">
              <input className="nome-quadro" aria-label="Nome do fluxo" maxLength={180}
                value={nome} readOnly={construindo} size={Math.max(nome.length, 10)}
                onChange={e => setNome(e.target.value)}
                onBlur={() => setNome(n => n.trim() || 'Sem título')}
                onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
                placeholder="Sem título" spellCheck={false}/>
              <Situacao erro={!!erro} ocupado={construindo && 'Desenhando…'} salvando={gravando || (!construindo && pendente())}
                armazenamento={resumo.armazenamento}/>
            </div>
            <div className="acoes">
              <button title="Desfazer (⌘Z)" aria-label="Desfazer" onClick={desfazer} disabled={construindo}><IconeDesfazer/></button>
              <button title="Refazer (⌘⇧Z)" aria-label="Refazer" onClick={refazer} disabled={construindo}><IconeRefazer/></button>
              {modo.direcoes ? <Menu texto="Organizar fluxo" botao={<LayoutDashboard size={17}/>} classe="organizar" desabilitado={nodes.length < 2 || construindo}>
                <button onClick={() => distribuir('baixo')}><ArrowDown/>De cima para baixo</button>
                <button onClick={() => distribuir('direita')}><ArrowRight/>Da esquerda para a direita</button>
              </Menu> : <button className="organizar" title="Organizar mapa" aria-label="Organizar mapa"
                disabled={nodes.length < 2 || construindo} onClick={() => distribuir()}><LayoutDashboard size={17}/></button>}
              <span className="divisor"/>
              {guardar && <button className="nuvem" title={guardar.botao} aria-label={guardar.botao}
                disabled={construindo} onClick={guardar.acao}><Cloud size={17}/><span>{guardar.botao}</span></button>}
              <Downloads arquivos={arquivos} quadroId={quadro.id} conteudo={documentoAtual} nome={nome} marca={() => desenho({ nodes, edges })}
                animando={construindo} aoErro={aoErro} extras={[{
                  icone: IconeImagem, texto: 'Imagem PNG', dica: 'Para compartilhar', desabilitado: !nodes.length, acao: exportarPng,
                  erro: 'Não foi possível gerar a imagem. Baixe o JSON para guardar as edições.',
                }]}/>
            </div>
          </Panel>
          {erro && <Panel position="top-center" className="erro-salvar">
            <div role="alert">{erro}</div>
            <button onClick={() => void salvar()}>Tentar de novo</button>
            <button onClick={() => { if (confirm('Reabrir a última versão salva? As mudanças pendentes serão descartadas.')) recarregar(); }}>Reabrir</button>
          </Panel>}

          <Panel position="center-left" className="paleta" hidden={!!ferramentas && compacto}>
            {FORMA_IDS.map((forma, i) => (
              <button
                key={forma}
                draggable={!construindo}
                disabled={construindo}
                aria-label={FORMAS[forma].nome}
                data-dica={FORMAS[forma].nome + '  ∙  ' + (i + 1)}
                title={`${FORMAS[forma].nome} (${i + 1}) · clique ou arraste`}
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-forma', forma);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onClick={() => criarNo(forma, centroDaTela())}
              >
                <IconeForma forma={forma} />
              </button>
            ))}
            <span className="linha-paleta"/>
            <button className="escolher-icone" data-seletor="solto" aria-label="Ícones" data-dica="Ícones  ∙  I"
              title="Ícones (I)" aria-keyshortcuts="I 8" aria-controls="seletor-icones"
              aria-expanded={seletor === 'solto'} disabled={construindo}
              onClick={() => mostrarSeletor(seletor === 'solto' ? null : 'solto')}>
              <Shapes size={21}/>
            </button>
            <span className="linha-paleta"/>
            <button className="ferramenta-caneta" aria-label="Caneta" data-dica="Caneta  ∙  P" title="Caneta (P)" aria-keyshortcuts="P"
              aria-pressed={ferramenta === 'caneta'} disabled={construindo}
              onClick={() => escolherFerramenta(ferramenta === 'caneta' ? null : 'caneta')}>
              <PenLine size={20}/>
            </button>
            <button className="ferramenta-caneta" aria-label="Borracha" data-dica="Borracha  ∙  E" title="Borracha (E)" aria-keyshortcuts="E"
              aria-pressed={ferramenta === 'borracha'} disabled={construindo}
              onClick={() => escolherFerramenta(ferramenta === 'borracha' ? null : 'borracha')}>
              <Eraser size={20}/>
            </button>
            {ferramenta === 'caneta' && !construindo && <div className="barra-flutuante pilula-caneta">
              <BarraCaneta pincel={pincel} mudar={mudarPincel}/>
            </div>}
          </Panel>

          {desenhando && ferramenta === 'caneta' && <ViewportPortal>
            <svg className="traco-vivo" width="1" height="1"><CaminhoVivo vivo={caneta.vivo} pincel={pincel}/></svg>
          </ViewportPortal>}

          {cursorIa && (
            <ViewportPortal>
              <div
                className={`cursor-ia${cursorIa.visivel ? '' : ' sumindo'}`}
                style={{ transform: `translate(${cursorIa.x}px, ${cursorIa.y}px)` }}
              >
                <svg viewBox="0 0 24 24" width="22" height="22">
                  <path d="M3 2 20 10.5 12.5 12.5 9 20Z" fill="#6f5fd0" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
                </svg>
                <span>{cursorIa.texto ? `IA · ${cursorIa.texto}` : 'IA'}</span>
              </div>
            </ViewportPortal>
          )}

          {iaLocal && <Panel position="bottom-center" className="ia-area">
            <BarraIa quadroId={quadro.id} ref={campoIa} salvarAntes={salvar} construindo={construindo} />
          </Panel>}

          {ferramentas && (compacto
            ? <Panel position="bottom-center" className="editar-forma">{ferramentas}</Panel>
            : <SelecaoDesktop nos={nosSelecionados}>{ferramentas}</SelecaoDesktop>)}

          {arestasSelecionadas.length > 0 && nosSelecionados.length === 0 && !construindo && (
            <Panel position="top-center" className="editar-seta">
              <div className="barra-flutuante">
                <button
                  title="Escrever na seta"
                  onClick={() => arestasSelecionadas.length === 1 && setEditandoId(arestasSelecionadas[0].id)}
                >
                  <IconeTexto />
                </button>
                <button
                  className={arestasSelecionadas.every((e) => e.data?.tracejada) ? 'ativa' : ''}
                  title="Tracejada"
                  onClick={() => mudarArestas((e) => ({ ...e, data: { ...e.data, tracejada: !e.data?.tracejada } }))}
                >
                  <IconeTracejado />
                </button>
                <button
                  title="Inverter direção"
                  onClick={() => mudarArestas((e) => ({ ...e, source: e.target, target: e.source }))}
                >
                  <IconeInverter />
                </button>
                <span className="divisor" />
                <button title="Apagar" onClick={apagarSelecao}>
                  <IconeLixo />
                </button>
              </div>
            </Panel>
          )}

          {nodes.length === 0 && !construindo && !seletor && (
            <Panel position="top-center" className="dica-vazio">
              {DESENHO_VAZIO[tipo ?? 'fluxo']}
              <strong>{modo.vazio.titulo}</strong>
              <span>{iaLocal ? modo.vazio.comIa : modo.vazio.semIa}</span>
              {iaLocal && <button onClick={() => campoIa.current?.focus()}>Escrever um pedido</button>}
              {(!iaLocal || modo.vazio.botaoComIa) && <button onClick={iniciar}>{modo.vazio.botao}</button>}
            </Panel>
          )}
        </ReactFlow>
        {seletor && !construindo && <Seletor key={seletor}
          naForma={seletor === 'forma'} direita={seletorADireita} selecionados={nosSelecionados.length}
          atual={mesmoIcone} fechar={fecharSeletor} escolher={inserirIcone}
          remover={comIcone ? () => { mudarNos({ icone: null }); fecharSeletor(true); } : undefined}/>}
      </div>
    </EditorCtx.Provider>
  );
}

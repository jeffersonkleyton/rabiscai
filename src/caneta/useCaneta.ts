import { useRef, useState, useSyncExternalStore, type PointerEvent as EventoPonteiro } from 'react';
import type { Ponto } from '../tipos';
import { pressaoSimulada, type XY } from './traco';

export type Ferramenta = 'caneta' | 'borracha';

type Opcoes = {
  /** Sem ferramenta, o ponteiro segue para a tela de sempre. */
  ferramenta: Ferramenta | null;
  /** Do ponto na tela para a coordenada da superfície de desenho. */
  ponto: (e: { clientX: number; clientY: number }) => XY;
  /** O toque precisa começar num lugar que aceita desenho. */
  aceita?: (alvo: Element) => boolean;
  aoTracar: (pontos: Ponto[]) => void;
  /** A borracha andou de `a` até `b`. */
  aoApagar: (a: XY, b: XY) => void;
  aoFimApagar?: () => void;
};

/** O traço em andamento fica fora do estado do React: só a pré-visualização redesenha a cada movimento. */
export type Vivo = { ler: () => Ponto[] | null; assinar: (ouvir: () => void) => () => void };

function criarVivo() {
  let foto: Ponto[] | null = null;
  let pendente: Ponto[] | null = null;
  let quadro = 0;
  const ouvintes = new Set<() => void>();
  const avisar = () => {
    quadro = 0;
    foto = pendente && pendente.slice();
    for (const ouvir of ouvintes) ouvir();
  };
  return {
    ler: () => foto,
    assinar: (ouvir: () => void) => {
      ouvintes.add(ouvir);
      return () => { ouvintes.delete(ouvir); };
    },
    mudar(pontos: Ponto[] | null) {
      pendente = pontos;
      if (!pontos) { cancelAnimationFrame(quadro); avisar(); }
      else if (!quadro) quadro = requestAnimationFrame(avisar);
    },
  };
}

export const useTracoVivo = (vivo: Vivo) => useSyncExternalStore(vivo.assinar, vivo.ler);

type Gesto = { id: number; tipo: Ferramenta; pontos: Ponto[]; cliente: XY; anterior: XY; pressao: number };

/**
 * Caneta e borracha por Pointer Events, iguais no quadro e no documento. A pressão vem da caneta (Apple Pencil);
 * no mouse e no dedo ela é simulada pela velocidade. Dois dedos cancelam o traço e deixam o zoom com a tela.
 * Depois de ver uma caneta, o dedo não risca mais.
 */
export function useCaneta(opcoes: Opcoes) {
  const atual = useRef(opcoes);
  atual.current = opcoes;
  const gesto = useRef<Gesto | null>(null);
  const toques = useRef(new Set<number>());
  const viuCaneta = useRef(false);
  const [vivo] = useState(criarVivo);

  const encerrar = (descartar: boolean) => {
    const g = gesto.current;
    gesto.current = null;
    vivo.mudar(null);
    if (g?.tipo === 'borracha') atual.current.aoFimApagar?.();
    else if (g && !descartar) atual.current.aoTracar(g.pontos);
  };

  const eventos = {
    onPointerDown(e: EventoPonteiro<Element>) {
      const { ferramenta, aceita } = atual.current;
      if (e.pointerType === 'touch') {
        toques.current.add(e.pointerId);
        if (toques.current.size > 1) return encerrar(true);
        if (viuCaneta.current) return;
      } else if (e.pointerType === 'pen') viuCaneta.current = true;
      if (!ferramenta || e.button !== 0 || gesto.current || (aceita && !aceita(e.target as Element))) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = atual.current.ponto(e);
      const pressao = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
      gesto.current = { id: e.pointerId, tipo: ferramenta, pontos: [[p.x, p.y, pressao]], cliente: { x: e.clientX, y: e.clientY }, anterior: p, pressao };
      if (ferramenta === 'caneta') vivo.mudar(gesto.current.pontos);
      else atual.current.aoApagar(p, p);
    },
    onPointerMove(e: EventoPonteiro<Element>) {
      const g = gesto.current;
      if (!g || e.pointerId !== g.id) return;
      if (g.tipo === 'borracha') {
        const p = atual.current.ponto(e);
        atual.current.aoApagar(g.anterior, p);
        g.anterior = p;
        return;
      }
      const lista = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const ev of lista.length ? lista : [e.nativeEvent]) {
        const distancia = Math.hypot(ev.clientX - g.cliente.x, ev.clientY - g.cliente.y);
        if (distancia < 0.5) continue;
        g.pressao = ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : pressaoSimulada(g.pressao, distancia);
        g.cliente = { x: ev.clientX, y: ev.clientY };
        const p = atual.current.ponto(ev);
        g.pontos.push([p.x, p.y, g.pressao]);
      }
      vivo.mudar(g.pontos);
    },
    onPointerUp(e: EventoPonteiro<Element>) {
      toques.current.delete(e.pointerId);
      if (gesto.current?.id === e.pointerId) encerrar(false);
    },
    onPointerCancel(e: EventoPonteiro<Element>) {
      toques.current.delete(e.pointerId);
      if (gesto.current?.id === e.pointerId) encerrar(true);
    },
  };
  return { vivo, eventos };
}

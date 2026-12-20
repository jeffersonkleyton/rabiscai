import rough from 'roughjs';
import type { Options } from 'roughjs/bin/core';
import { CORES, type CorId, type FormaId } from './tipos.ts';

const gerador = rough.generator();

export type Traco = { d: string; stroke: string; strokeWidth: number; fill?: string };

export function semente(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) % 2147483646 || 1;
}

export const TINTA_PADRAO = '#3b4150';

function retanguloArredondado(x: number, y: number, w: number, h: number, r: number) {
  const k = Math.min(r, w / 2, h / 2);
  return `M${x + k},${y} H${x + w - k} Q${x + w},${y} ${x + w},${y + k} V${y + h - k} Q${x + w},${y + h} ${x + w - k},${y + h} H${x + k} Q${x},${y + h} ${x},${y + h - k} V${y + k} Q${x},${y} ${x + k},${y} Z`;
}

export function desenharForma(forma: FormaId, w: number, h: number, corId: CorId, id: string): Traco[] {
  if (forma === 'texto' || w <= 0 || h <= 0) return [];
  const cor = CORES[corId];
  const opcoes: Options = {
    seed: semente(id),
    roughness: 1.15,
    bowing: 1.1,
    stroke: corId === 'branco' ? TINTA_PADRAO : cor.texto,
    strokeWidth: 1.6,
    fill: cor.fundo,
    fillStyle: 'solid',
  };
  const m = 3;
  const W = w - m * 2;
  const H = h - m * 2;
  const desenho = {
    retangulo: () => gerador.path(retanguloArredondado(m, m, W, H, 10), opcoes),
    pilula: () => gerador.path(retanguloArredondado(m, m, W, H, H / 2), opcoes),
    losango: () =>
      gerador.polygon(
        [
          [w / 2, m],
          [w - m, h / 2],
          [w / 2, h - m],
          [m, h / 2],
        ],
        opcoes,
      ),
    circulo: () => gerador.ellipse(w / 2, h / 2, W, H, opcoes),
    paralelogramo: () =>
      gerador.polygon(
        [
          [m + W * 0.16, m],
          [w - m, m],
          [m + W * 0.84, h - m],
          [m, h - m],
        ],
        opcoes,
      ),
    nota: () =>
      gerador.polygon(
        [
          [m, m],
          [w - m, m],
          [w - m, h - m - 18],
          [w - m - 18, h - m],
          [m, h - m],
        ],
        { ...opcoes, stroke: cor.borda, roughness: 0.8 },
      ),
  }[forma];
  return gerador.toPaths(desenho());
}

export function desenharSeta(
  caminho: string,
  ponta: { x: number; y: number; dx: number; dy: number },
  id: string,
  cor: string,
  tracejada: boolean,
): { linha: Traco[]; ponta: Traco[] } {
  const opcoes: Options = {
    seed: semente(id),
    roughness: 0.9,
    bowing: 0.6,
    stroke: cor,
    strokeWidth: 1.6,
    disableMultiStroke: tracejada,
  };
  const { x, y, dx, dy } = ponta;
  const tamanho = 11;
  const abertura = 6;
  const asa = (s: number) => [x - dx * tamanho + -dy * abertura * s, y - dy * tamanho + dx * abertura * s] as [number, number];
  return {
    linha: gerador.toPaths(gerador.path(caminho, opcoes)),
    ponta: gerador.toPaths(gerador.linearPath([asa(1), [x, y], asa(-1)], { ...opcoes, disableMultiStroke: false })),
  };
}

export function desenharGalho(caminho: string, id: string, cor: string, tracejado: boolean): { linha: Traco[]; ponta: Traco[] } {
  const opcoes: Options = { seed: semente(id), roughness: 0.8, bowing: 0.5, stroke: cor, strokeWidth: 2.2, disableMultiStroke: tracejado };
  return { linha: gerador.toPaths(gerador.path(caminho, opcoes)), ponta: [] };
}

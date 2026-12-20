import { getSmoothStepPath, Position } from '@xyflow/react';

export type Caixa = { x: number; y: number; w: number; h: number };

const PONTO: Record<Position, (c: Caixa) => { x: number; y: number }> = {
  [Position.Top]: (c) => ({ x: c.x + c.w / 2, y: c.y }),
  [Position.Bottom]: (c) => ({ x: c.x + c.w / 2, y: c.y + c.h }),
  [Position.Left]: (c) => ({ x: c.x, y: c.y + c.h / 2 }),
  [Position.Right]: (c) => ({ x: c.x + c.w, y: c.y + c.h / 2 }),
};

// Direção em que a seta entra no destino, para desenhar a ponta.
const ENTRADA: Record<Position, { dx: number; dy: number }> = {
  [Position.Top]: { dx: 0, dy: 1 },
  [Position.Bottom]: { dx: 0, dy: -1 },
  [Position.Left]: { dx: 1, dy: 0 },
  [Position.Right]: { dx: -1, dy: 0 },
};

type Rota = { ladoA: Position; ladoB: Position; offset: number };

const ESPACO = 22;
const centroX = (c: Caixa) => c.x + c.w / 2;
const centroY = (c: Caixa) => c.y + c.h / 2;
const toca = (c: Caixa, x0: number, x1: number, y0: number, y1: number) =>
  c.x < x1 && c.x + c.w > x0 && c.y < y1 && c.y + c.h > y0;

/** Volta por fora, pelo lado indicado, longe o bastante para não passar por cima de nenhuma forma. */
function contornar(a: Caixa, b: Caixa, lado: Position, outras: Caixa[]): Rota {
  const vertical = lado === Position.Left || lado === Position.Right;
  let offset = ESPACO;
  if (vertical) {
    const y0 = Math.min(a.y, b.y);
    const y1 = Math.max(a.y + a.h, b.y + b.h);
    const borda = lado === Position.Right ? Math.max(a.x + a.w, b.x + b.w) : Math.min(a.x, b.x);
    for (const o of outras) {
      if (o.y >= y1 || o.y + o.h <= y0) continue;
      const alem = lado === Position.Right ? o.x + o.w - borda : borda - o.x;
      if (alem > -ESPACO && (lado === Position.Right ? o.x < borda + offset : o.x + o.w > borda - offset))
        offset = Math.max(offset, alem + ESPACO + 6);
    }
  } else {
    const x0 = Math.min(a.x, b.x);
    const x1 = Math.max(a.x + a.w, b.x + b.w);
    const borda = lado === Position.Bottom ? Math.max(a.y + a.h, b.y + b.h) : Math.min(a.y, b.y);
    for (const o of outras) {
      if (o.x >= x1 || o.x + o.w <= x0) continue;
      const alem = lado === Position.Bottom ? o.y + o.h - borda : borda - o.y;
      if (alem > -ESPACO && (lado === Position.Bottom ? o.y < borda + offset : o.y + o.h > borda - offset))
        offset = Math.max(offset, alem + ESPACO + 6);
    }
  }
  return { ladoA: lado, ladoB: lado, offset };
}

/**
 * Lados que se encaram, pelo maior vão entre as caixas. A seta contorna por fora quando
 * o caminho direto atravessa outra forma ou quando volta por cima de uma seta de ida.
 */
function rota(a: Caixa, b: Caixa, outras: Caixa[], temIda: boolean): Rota {
  const dx = centroX(b) - centroX(a);
  const dy = centroY(b) - centroY(a);
  const vaoX = Math.abs(dx) - (a.w + b.w) / 2;
  const vaoY = Math.abs(dy) - (a.h + b.h) / 2;

  if (vaoX > vaoY) {
    if (dx < 0 && temIda) return contornar(a, b, Position.Bottom, outras);
    const x0 = dx > 0 ? a.x + a.w : b.x + b.w;
    const x1 = dx > 0 ? b.x : a.x;
    const y0 = Math.min(centroY(a), centroY(b)) - 6;
    const y1 = Math.max(centroY(a), centroY(b)) + 6;
    if (outras.some((o) => toca(o, x0, x1, y0, y1)))
      return contornar(a, b, dy >= 0 ? Position.Bottom : Position.Top, outras);
    return dx > 0
      ? { ladoA: Position.Right, ladoB: Position.Left, offset: ESPACO }
      : { ladoA: Position.Left, ladoB: Position.Right, offset: ESPACO };
  }

  if (dy < 0 && temIda) return contornar(a, b, Position.Right, outras);
  const y0 = dy > 0 ? a.y + a.h : b.y + b.h;
  const y1 = dy > 0 ? b.y : a.y;
  const x0 = Math.min(centroX(a), centroX(b)) - 6;
  const x1 = Math.max(centroX(a), centroX(b)) + 6;
  if (outras.some((o) => toca(o, x0, x1, y0, y1)))
    return contornar(a, b, dx >= 0 ? Position.Right : Position.Left, outras);
  return dy > 0
    ? { ladoA: Position.Bottom, ladoB: Position.Top, offset: ESPACO }
    : { ladoA: Position.Top, ladoB: Position.Bottom, offset: ESPACO };
}

export function geometriaSeta(a: Caixa, b: Caixa, outras: Caixa[], temIda: boolean) {
  const { ladoA, ladoB, offset } = rota(a, b, outras, temIda);
  const s = PONTO[ladoA](a);
  const t = PONTO[ladoB](b);
  const [caminho, rotuloX, rotuloY] = getSmoothStepPath({
    sourceX: s.x,
    sourceY: s.y,
    sourcePosition: ladoA,
    targetX: t.x,
    targetY: t.y,
    targetPosition: ladoB,
    borderRadius: 18,
    offset,
  });
  return { caminho, rotuloX, rotuloY, ponta: { ...t, ...ENTRADA[ladoB] } };
}

/** Galho de mapa mental: curva suave entre os lados que se encaram, na horizontal. */
export function geometriaGalho(a: Caixa, b: Caixa) {
  const direita = centroX(b) >= centroX(a);
  const s = PONTO[direita ? Position.Right : Position.Left](a);
  const t = PONTO[direita ? Position.Left : Position.Right](b);
  const k = Math.max(24, Math.abs(t.x - s.x) / 2) * (direita ? 1 : -1);
  const c1 = { x: s.x + k, y: s.y };
  const c2 = { x: t.x - k, y: t.y };
  return {
    caminho: `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${t.x},${t.y}`,
    rotuloX: (s.x + 3 * c1.x + 3 * c2.x + t.x) / 8,
    rotuloY: (s.y + 3 * c1.y + 3 * c2.y + t.y) / 8,
  };
}

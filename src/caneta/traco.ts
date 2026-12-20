import { getStroke } from 'perfect-freehand';
import { ESPESSURAS, LIMITES_TRACO, TINTAS, type No, type Pincel, type Ponto, type TracoData } from '../tipos.ts';

// Núcleo da caneta, igual no quadro, no documento e no painel: pontos crus viram traço guardado e contorno desenhado.

export type XY = { x: number; y: number };
export type Caixa = { x: number; y: number; w: number; h: number };

export const OPACIDADE_MARCA = 0.4;
export const larguraDe = ({ espessura, marca }: Pincel) => ESPESSURAS[espessura].largura * (marca ? 4 : 1);
export const corDe = ({ cor }: Pincel) => TINTAS[cor].cor;

const casas = (v: number, n: number) => {
  const k = 10 ** n;
  return Math.round(v * k) / k;
};

function distanciaAoSegmento(p: XY, a: XY, b: XY) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const lado = (a: XY, b: XY, c: XY) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const cruzam = (a: XY, b: XY, c: XY, d: XY) =>
  lado(a, b, c) * lado(a, b, d) < 0 && lado(c, d, a) * lado(c, d, b) < 0;

function distanciaEntreSegmentos(a: XY, b: XY, c: XY, d: XY) {
  if (cruzam(a, b, c, d)) return 0;
  return Math.min(distanciaAoSegmento(a, c, d), distanciaAoSegmento(b, c, d), distanciaAoSegmento(c, a, b), distanciaAoSegmento(d, a, b));
}

const xy = ([x, y]: Ponto): XY => ({ x, y });

/** Ramer-Douglas-Peucker sem recursão: cada ponto que sai fica a menos de `tolerancia` do traço que sobra. */
export function simplificar(pontos: Ponto[], tolerancia: number): Ponto[] {
  const ultimo = pontos.length - 1;
  if (ultimo < 2) return pontos.slice();
  const manter = new Uint8Array(pontos.length);
  manter[0] = manter[ultimo] = 1;
  const pilha: [number, number][] = [[0, ultimo]];
  while (pilha.length) {
    const [a, b] = pilha.pop()!;
    let maior = 0, k = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distanciaAoSegmento(xy(pontos[i]), xy(pontos[a]), xy(pontos[b]));
      if (d > maior) { maior = d; k = i; }
    }
    if (maior > tolerancia) {
      manter[k] = 1;
      pilha.push([a, k], [k, b]);
    }
  }
  return pontos.filter((_, i) => manter[i]);
}

/** Simplifica até caber no limite de pontos de um traço. */
export function enxugar(pontos: Ponto[], tolerancia: number) {
  let saida = simplificar(pontos, tolerancia);
  for (let t = tolerancia * 2; saida.length > LIMITES_TRACO.pontos; t *= 2) saida = simplificar(pontos, t);
  return saida;
}

/** Caixa com folga para a espessura: contém o desenho inteiro e nunca tem lado zero. */
export function caixaDoTraco(pontos: Ponto[], folga: number): Caixa {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pontos) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const x = casas(x0 - folga, 2), y = casas(y0 - folga, 2);
  return { x, y, w: casas(x1 + folga - x, 2), h: casas(y1 + folga - y, 2) };
}

export const normalizarPontos = (pontos: Ponto[], c: Caixa): Ponto[] =>
  pontos.map(([x, y, p]) => [casas((x - c.x) / c.w, 4), casas((y - c.y) / c.h, 4), casas(p, 2)]);

export const desnormalizarPontos = (pontos: Ponto[], w: number, h: number, x0 = 0, y0 = 0): Ponto[] =>
  pontos.map(([x, y, p]) => [x0 + x * w, y0 + y * h, p]);

/** Pontos crus do quadro (coordenadas do fluxo) viram a caixa e os pontos de 0 a 1 de um nó de traço. */
export function tracoEmCaixa(pontos: Ponto[], pincel: Pincel, tolerancia: number) {
  const simples = enxugar(pontos, tolerancia);
  const caixa = caixaDoTraco(simples, larguraDe(pincel) / 2 + 1);
  return { caixa, pontos: normalizarPontos(simples, caixa) };
}

/** No documento os pontos já estão no espaço do rabisco; basta enxugar e guardar com um décimo de precisão. */
export const tracoDoRabisco = (pontos: Ponto[], pincel: Pincel, tolerancia: number): TracoData => ({
  ...pincel, pontos: enxugar(pontos, tolerancia).map(([x, y, p]): Ponto => [casas(x, 1), casas(y, 1), casas(p, 2)]),
});

/** Formas embaixo, marca-texto no meio e caneta em cima: o que se anota fica sempre visível sobre o fluxo. */
export const camada = (n: No) => (n.type !== 'traco' ? 0 : n.data.marca ? 1 : 2);

/** Marca-texto primeiro, para ficar por baixo dos outros traços. */
export const emOrdem = <T extends { traco: Pincel }>(lista: T[]) => [...lista.filter((t) => t.traco.marca), ...lista.filter((t) => !t.traco.marca)];

/** Traço rápido afina e lento engrossa, como numa caneta de verdade. `distancia` é em pixels de tela. */
export function pressaoSimulada(anterior: number, distancia: number) {
  const alvo = Math.min(0.8, Math.max(0.3, 0.8 - distancia / 40));
  return anterior + (alvo - anterior) * 0.35;
}

function caminhoSvg(contorno: number[][]) {
  if (!contorno.length) return '';
  const d: (string | number)[] = ['M', casas(contorno[0][0], 2), casas(contorno[0][1], 2), 'Q'];
  contorno.forEach(([x0, y0], i) => {
    const [x1, y1] = contorno[(i + 1) % contorno.length];
    d.push(casas(x0, 2), casas(y0, 2), casas((x0 + x1) / 2, 2), casas((y0 + y1) / 2, 2));
  });
  return d.join(' ') + ' Z';
}

/** Contorno preenchido do traço como caminho SVG. A pressão guardada decide a largura em cada ponto. */
export function contorno(pontos: Ponto[], pincel: Pincel, terminado = true) {
  return caminhoSvg(getStroke(pontos, {
    size: larguraDe(pincel),
    thinning: pincel.marca ? 0 : 0.55,
    smoothing: 0.5,
    streamline: 0.3,
    simulatePressure: false,
    last: terminado,
  }));
}

/** A borracha passou de `a` a `b` e encostou no traço (pontos absolutos)? */
export function tocaTraco(pontos: Ponto[], a: XY, b: XY, raio: number) {
  if (pontos.length === 1) return distanciaAoSegmento(xy(pontos[0]), a, b) <= raio;
  for (let i = 1; i < pontos.length; i++) {
    if (distanciaEntreSegmentos(a, b, xy(pontos[i - 1]), xy(pontos[i])) <= raio) return true;
  }
  return false;
}

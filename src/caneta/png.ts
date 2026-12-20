import { RABISCO } from '../blocos';
import type { TracoData } from '../tipos';
import { OPACIDADE_MARCA, contorno, corDe, emOrdem } from './traco';

/** O rabisco como PNG em dobro de resolução, para o Markdown baixado levar o desenho. */
export function rabiscoEmPng(tracos: TracoData[], altura: number) {
  const escala = 2;
  const tela = document.createElement('canvas');
  tela.width = RABISCO.largura * escala;
  tela.height = altura * escala;
  const ctx = tela.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tela.width, tela.height);
  ctx.scale(escala, escala);
  for (const { traco } of emOrdem(tracos.map((traco) => ({ traco })))) {
    ctx.globalAlpha = traco.marca ? OPACIDADE_MARCA : 1;
    ctx.fillStyle = corDe(traco);
    ctx.fill(new Path2D(contorno(traco.pontos, traco)));
  }
  return tela.toDataURL('image/png');
}

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arquivoDoIcone, type Lote } from '../src/simbolos/desenho.ts';
import type { Traco } from '../src/rabisco.ts';
import { CORES, type FormaNode } from '../src/tipos.ts';

const cache = new Map<string, Lote>();
function ler(id: string) {
  const arq = arquivoDoIcone(id);
  let lote = cache.get(arq);
  if (!lote) {
    // Apenas nomes de arquivo do manifesto gerado. O quadro nunca fornece um caminho de disco.
    lote = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'public', 'icones', arq), 'utf8')) as Lote;
    cache.set(arq, lote);
  }
  return lote[id];
}

// O visualizador nativo aceita caminhos absolutos e centraliza o texto por conta própria.
// Para uma etapa com rótulo, apoie o símbolo na borda superior, fora da linha de texto.
export function iconeDoPainel({ data, width: w = 0, height: h = 0 }: FormaNode): Traco[] {
  if (!data.icone) return [];
  const { texto: tinta, fundo } = CORES[data.cor];
  const solto = data.forma === 'texto', rotulo = !!data.texto.trim();
  const selo = rotulo && !solto;
  const tamanho = Math.min(w, h);
  const lado = !rotulo ? tamanho * (solto ? .87 : data.forma === 'losango' ? .43 : .6)
    : selo ? Math.min(23, tamanho * .38) : Math.min(w * .6, h * .38);
  const cx = selo ? w * (data.forma === 'paralelogramo' ? .26 : .19) : w / 2;
  const cy = !rotulo ? h / 2 : solto ? lado / 2 - 2 :
    data.forma === 'losango' ? h * .27 : data.forma === 'circulo' ? h * .12 : 3;
  const x = cx - lado / 2, y = cy - lado / 2;
  const escala = lado / 24;
  const tracos: Traco[] = [];
  if (selo) {
    const r = lado * .69;
    tracos.push({ d: 'M' + (cx-r) + ' ' + cy + 'a' + r + ' ' + r + ' 0 1 0 ' + (r*2) + ' 0a' + r + ' ' + r + ' 0 1 0 ' + (-r*2) + ' 0Z',
      fill: fundo, stroke: tinta, strokeWidth: 1.2 });
  }
  for (const [d, espessura, preencher] of ler(data.icone)) {
    // Todas as primitivas já foram convertidas para M, L, C, Q e Z no gerador.
    let i = 0;
    const caminho = d.replace(/-?(?:\d*\.)?\d+/g, n =>
      ' ' + Math.round((Number(n) * escala + (i++ % 2 === 0 ? x : y)) * 1000) / 1000);
    tracos.push({ d: caminho, stroke: espessura ? tinta : 'none', strokeWidth: espessura * escala,
      fill: preencher ? tinta : 'none' });
  }
  return tracos;
}

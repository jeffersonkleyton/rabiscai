import { imagemSegura, linkSeguro } from './blocos.ts';
import type { Bloco } from './tipos.ts';

// Markdown dos blocos habilitados, nos dois sentidos. Roda no navegador e no MCP (Node).
// Cores, alinhamento e células mescladas não existem em Markdown e ficam de fora.
// Um rabisco vira uma linha marcadora que o agente pode manter ou tirar; o desenho em si nunca passa pelo texto.

/** Como um rabisco aparece no Markdown. Por padrão, o marcador que editar_documento sabe religar. */
export type SaidaRabisco = (b: Bloco) => string;
export const marcadorRabisco: SaidaRabisco = (b) => `<!-- rabisco:${b.id} -->`;
const MARCADOR = /^ {0,3}<!--\s*rabisco:([\w-]{1,64})\s*-->\s*$/;

type Estilos = { bold?: true; italic?: true; underline?: true; strike?: true; code?: true; textColor?: string; backgroundColor?: string };
type Trecho = { type: 'text'; text: string; styles: Estilos };
type Link = { type: 'link'; href: string; content: Trecho[] };
type Linha = (Trecho | Link)[];
type Celula = Linha | { type: 'tableCell'; content: Linha; props?: Record<string, unknown> };
type Tabela = { type: 'tableContent'; columnWidths: (number | null)[]; headerRows?: number; rows: { cells: Celula[] }[] };

const novoBloco = (type: string, extras: Partial<Bloco> = {}): Bloco =>
  ({ id: crypto.randomUUID(), type, props: {}, children: [], ...extras });

// ---------- Blocos → Markdown ----------

const MARCAS = { bold: ['**', '**'], italic: ['*', '*'], strike: ['~~', '~~'], underline: ['<u>', '</u>'] } as const;
type Marca = keyof typeof MARCAS;
const ORDEM = Object.keys(MARCAS) as Marca[];
type Peca = { abre: Marca } | { fecha: Marca } | { texto: string };

function escapar(texto: string) {
  return texto.replace(/[\\`*_~[\]<>|]/g, '\\$&');
}

function codigo(texto: string) {
  const maior = Math.max(0, ...(texto.match(/`+/g) ?? []).map((m) => m.length));
  const cerca = '`'.repeat(maior + 1);
  return cerca + (/^`|`$/.test(texto) ? ' ' + texto + ' ' : texto) + cerca;
}

function trechos(lista: Trecho[], quebra: string) {
  const pecas: Peca[] = [];
  const abertas: Marca[] = [];
  lista.forEach((t, k) => {
    const quer = ORDEM.filter((e) => t.styles[e]);
    const primeira = abertas.findIndex((m) => !quer.includes(m));
    if (primeira >= 0) for (const m of abertas.splice(primeira).reverse()) pecas.push({ fecha: m });
    // A marca que dura mais abre por fora, para os fechamentos ficarem aninhados.
    const dura = (m: Marca) => { let n = k; while (n < lista.length && lista[n].styles[m]) n++; return n; };
    for (const m of quer.filter((m) => !abertas.includes(m)).sort((a, b) => dura(b) - dura(a))) {
      pecas.push({ abre: m });
      abertas.push(m);
    }
    pecas.push({ texto: (t.styles.code ? codigo(t.text) : escapar(t.text)).replace(/\n/g, quebra) });
  });
  for (const m of abertas.reverse()) pecas.push({ fecha: m });
  // Itálico com _ quando não encosta numa palavra; assim não se confunde com o ** do negrito.
  const vizinho = (i: number) => { const p = pecas[i]; return p && 'texto' in p ? p.texto : ''; };
  const marcas = pecas.map((p) => ('texto' in p ? p.texto : 'abre' in p ? MARCAS[p.abre][0] : MARCAS[p.fecha][1]));
  const pilha: number[] = [];
  pecas.forEach((p, i) => {
    if ('abre' in p) pilha.push(i);
    if (!('fecha' in p)) return;
    const inicio = pilha.pop()!;
    if (p.fecha === 'italic' && !/\w$/.test(vizinho(inicio - 1)) && !/^\w/.test(vizinho(i + 1))) marcas[inicio] = marcas[i] = '_';
  });
  return marcas.join('');
}

function inline(linha: Linha | undefined, quebra = '\\\n') {
  let saida = '';
  let grupo: Trecho[] = [];
  const soltar = () => { saida += trechos(grupo, quebra); grupo = []; };
  for (const item of linha ?? []) {
    if (item.type === 'text') { grupo.push(item); continue; }
    soltar();
    const href = item.href.replace(/[()\s]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    saida += '[' + trechos(item.content, quebra) + '](' + href + ')';
  }
  soltar();
  return saida;
}

// Uma linha de texto que começa como marcador de bloco precisa de escape para continuar parágrafo.
const protegerInicio = (s: string) => s.replace(/^([ \t]*)(#{1,6}(?:\s|$)|[-+](?:\s|$)|\d+[.)](?:\s|$)|-{3,}\s*$|=+\s*$)/gm,
  (_, espaco: string, marca: string) => espaco + (/^\d/.test(marca) ? marca.replace(/([.)])/, '\\$1') : '\\' + marca));

const recuar = (texto: string, espacos: string, primeira = espacos) =>
  texto.split('\n').map((l, i) => (l ? (i ? espacos : primeira) + l : l)).join('\n');

function celulaTexto(c: Celula) {
  return inline(Array.isArray(c) ? c : c.content, '<br>');
}

function tabela(t: Tabela) {
  const linhas = t.rows.map((r) => r.cells.map(celulaTexto));
  const colunas = Math.max(1, ...linhas.map((l) => l.length));
  const completar = (l: string[]) => '| ' + Array.from({ length: colunas }, (_, i) => l[i] ?? '').join(' | ') + ' |';
  const [cabeca = [], ...corpo] = linhas;
  return [completar(cabeca), '|' + ' --- |'.repeat(colunas), ...corpo.map(completar)].join('\n');
}

function bloco(b: Bloco, numero: number, rabisco: SaidaRabisco): string {
  const conteudo = b.content as Linha | undefined;
  const p = b.props ?? {};
  const filhos = b.children?.length ? blocosParaMarkdown(b.children, rabisco) : '';
  // O recuo segue a coluna do texto no CommonMark: a caixa "[ ]" da tarefa faz parte do texto, não do marcador.
  const lista = (marca: string, caixa = '') => {
    const [primeira, ...resto] = inline(conteudo).split('\n');
    const texto = marca + caixa + [primeira, ...resto.map(protegerInicio)].join('\n');
    const recuo = ' '.repeat(marca.length);
    const sublista = /ListItem$/.test(b.children?.[0]?.type ?? '');
    return recuar(texto, recuo, '') + (filhos ? (sublista ? '\n' : '\n\n') + recuar(filhos, recuo) : '');
  };
  switch (b.type) {
    case 'heading': return '#'.repeat(Number(p.level) || 1) + ' ' + inline(conteudo, '<br>') + (filhos ? '\n\n' + filhos : '');
    case 'bulletListItem': return lista('- ');
    case 'numberedListItem': return lista(numero + '. ');
    case 'checkListItem': return lista('- ', p.checked ? '[x] ' : '[ ] ');
    case 'toggleListItem':
      return '<details>\n<summary>' + inline(conteudo, '<br>') + '</summary>\n\n' + (filhos ? filhos + '\n\n' : '') + '</details>';
    case 'quote': return recuar(protegerInicio(inline(conteudo)), '> ') + (filhos ? '\n\n' + filhos : '');
    case 'codeBlock': {
      const texto = (conteudo ?? []).map((t) => (t.type === 'text' ? t.text : '')).join('');
      const cerca = '`'.repeat(Math.max(3, ...(texto.match(/^`+/gm) ?? []).map((m) => m.length + 1)));
      return cerca + (p.language && p.language !== 'text' ? p.language : '') + '\n' + texto + '\n' + cerca;
    }
    case 'divider': return '---';
    case 'rabisco': return rabisco(b) + (filhos ? '\n\n' + filhos : '');
    case 'table': return tabela(b.content as Tabela);
    case 'image': {
      const url = String(p.url ?? '');
      if (!url) return '';
      return '![' + escapar(String(p.caption || p.name || '')) + '](' + url.replace(/[()\s]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()) + ')';
    }
    default: {
      const texto = protegerInicio(inline(conteudo));
      return texto + (filhos ? '\n\n' + filhos : '');
    }
  }
}

export function blocosParaMarkdown(blocos: Bloco[], rabisco = marcadorRabisco): string {
  const partes: string[] = [];
  let numero = 0;
  blocos.forEach((b, i) => {
    numero = b.type === 'numberedListItem' ? (numero ? numero + 1 : Number(b.props?.start) || 1) : 0;
    const texto = bloco(b, numero, rabisco);
    if (!texto.trim()) return;
    const anterior = blocos[i - 1];
    // Itens seguidos da mesma lista ficam juntos. Um parágrafo vazio entre eles separa as listas.
    const junto = anterior && anterior.type === b.type && /ListItem$/.test(b.type) && b.type !== 'toggleListItem';
    partes.push((partes.length ? (junto ? '\n' : '\n\n') : '') + texto);
  });
  return partes.join('');
}

// ---------- Markdown → Blocos ----------

const ESCAPAVEL = /[\\`*_~[\]<>|#+\-.!(){}=]/;

function fecharEm(s: string, de: number, marca: string): number {
  let outro = false;
  for (let i = de; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === '`') {
      const run = /^`+/.exec(s.slice(i))![0];
      const fim = s.indexOf(run, i + run.length);
      if (fim > 0) { i = fim + run.length - 1; continue; }
    }
    if (marca === '*' || marca === '**') {
      if (s[i] !== '*') continue;
      // Sequências de asteriscos: um "***" fecha o itálico e o negrito juntos, na ordem em que abriram.
      const n = /^\*+/.exec(s.slice(i))![0].length;
      const fecha = i > de && !/\s/.test(s[i - 1]);
      if (fecha && n === marca.length) return i;
      if (fecha && n === 3) return outro ? i + 3 - marca.length : i;
      if (n === 3 - marca.length) outro = !outro;
      i += n - 1;
      continue;
    }
    if (s.startsWith(marca, i) && i > de) {
      if (marca === '_' && (s[i + 1] === '_' || /\w/.test(s[i + 1] ?? ''))) continue;
      return i;
    }
  }
  return -1;
}

function lerInline(s: string, estilos: Estilos = {}, comLinks = true): Linha {
  const saida: Linha = [];
  let texto = '';
  const empurrar = (t: string, e: Estilos = estilos) => {
    if (!t) return;
    const ultimo = saida.at(-1);
    if (ultimo?.type === 'text' && JSON.stringify(ultimo.styles) === JSON.stringify(e)) ultimo.text += t;
    else saida.push({ type: 'text', text: t, styles: { ...e } });
  };
  const soltar = () => { empurrar(texto); texto = ''; };
  const dentro = (inicio: number, fim: number, mais: Estilos) => {
    soltar();
    for (const item of lerInline(s.slice(inicio, fim), { ...estilos, ...mais }, comLinks)) {
      if (item.type === 'text') empurrar(item.text, item.styles);
      else saida.push(item);
    }
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const resto = s.slice(i);
    if (c === '\\' && i + 1 < s.length && ESCAPAVEL.test(s[i + 1])) { texto += s[++i]; continue; }
    if (c === '\\' && s[i + 1] === '\n') { texto += '\n'; i++; continue; }
    if (c === '`') {
      const run = /^`+/.exec(resto)![0];
      const fim = s.indexOf(run, i + run.length);
      if (fim > 0) {
        let corpo = s.slice(i + run.length, fim);
        if (/^ .* $/s.test(corpo) && corpo.trim()) corpo = corpo.slice(1, -1);
        soltar();
        empurrar(corpo, { ...estilos, code: true });
        i = fim + run.length - 1;
        continue;
      }
      texto += run;
      i += run.length - 1;
      continue;
    }
    if (/^<br\s*\/?>/i.test(resto)) { texto += '\n'; i += /^<br\s*\/?>/i.exec(resto)![0].length - 1; continue; }
    if (/^<u>/i.test(resto)) {
      const fim = s.toLowerCase().indexOf('</u>', i + 3);
      if (fim > 0) { dentro(i + 3, fim, { underline: true }); i = fim + 3; continue; }
    }
    if (resto.startsWith('***')) {
      const fim = fecharEm(s, i + 3, '***');
      if (fim > 0) { dentro(i + 3, fim, { bold: true, italic: true }); i = fim + 2; continue; }
    }
    const dupla = (['**', '__', '~~'] as const).find((m) => resto.startsWith(m));
    if (dupla) {
      const fim = fecharEm(s, i + 2, dupla);
      if (fim > 0) { dentro(i + 2, fim, dupla === '~~' ? { strike: true } : { bold: true }); i = fim + 1; continue; }
      texto += dupla;
      i++;
      continue;
    }
    if ((c === '*' || c === '_') && !/\s/.test(s[i + 1] ?? ' ') && !(c === '_' && /\w/.test(s[i - 1] ?? ''))) {
      const fim = fecharEm(s, i + 1, c);
      if (fim > 0 && !/\s/.test(s[fim - 1])) { dentro(i + 1, fim, { italic: true }); i = fim; continue; }
    }
    if (c === '[' && comLinks) {
      const link = /^\[((?:\\.|[^\\\]])*)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/.exec(resto);
      if (link) {
        const href = decodeURI(link[2].replace(/%(?![0-9a-f]{2})/gi, '%25'));
        const interno = lerInline(link[1], estilos, false) as Trecho[];
        soltar();
        if (linkSeguro(href) && interno.length) saida.push({ type: 'link', href, content: interno });
        else for (const t of interno) empurrar(t.text, t.styles);
        i += link[0].length - 1;
        continue;
      }
    }
    texto += c;
  }
  soltar();
  return saida;
}

const CERCA = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const TITULO = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const DIVISOR = /^ {0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const ITEM = /^( {0,3})([-*+]|(\d{1,9})[.)])( +|$)(?:\[([ xX])\](?: +|$))?/;
const IMAGEM = /^ {0,3}!\[((?:\\.|[^\\\]])*)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)\s*$/;
const SEPARADOR = /^ {0,3}\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

const celulas = (linha: string) => {
  const corpo = linha.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  const partes: string[] = [];
  let atual = '';
  for (let i = 0; i < corpo.length; i++) {
    if (corpo[i] === '\\' && corpo[i + 1] === '|') { atual += '\\|'; i++; }
    else if (corpo[i] === '|') { partes.push(atual.trim()); atual = ''; }
    else atual += corpo[i];
  }
  partes.push(atual.trim());
  return partes;
};

function inicioDeBloco(l: string) {
  return MARCADOR.test(l) || CERCA.test(l) || TITULO.test(l) || DIVISOR.test(l) || ITEM.test(l) || /^ {0,3}>/.test(l) ||
    /^\s*<details\b/i.test(l) || IMAGEM.test(l);
}

const juntarLinhas = (linhas: string[]) => linhas.map((l, i) => {
  if (i === linhas.length - 1) return l.trim();
  if (/\\$/.test(l)) return l.trim().slice(0, -1) + '<br>';
  return / {2,}$/.test(l) ? l.trim() + '<br>' : l.trim() + ' ';
}).join('').replace(/^\s+/, '');

/** Rabiscos que um marcador pode religar. Cada um volta uma vez só; marcador desconhecido some. */
type Rabiscos = Map<string, Bloco>;

function lerBlocos(linhas: string[], rabiscos: Rabiscos): Bloco[] {
  const blocos: Bloco[] = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) { i++; continue; }

    const marcador = MARCADOR.exec(l);
    if (marcador) {
      const existente = rabiscos.get(marcador[1]);
      rabiscos.delete(marcador[1]);
      if (existente) blocos.push({ ...existente, children: [] });
      i++;
      continue;
    }

    const cerca = CERCA.exec(l);
    if (cerca) {
      const fechamento = new RegExp('^ {0,3}' + cerca[1][0] + '{' + cerca[1].length + ',}\\s*$');
      const corpo: string[] = [];
      i++;
      while (i < linhas.length && !fechamento.test(linhas[i])) corpo.push(linhas[i++]);
      i++;
      const texto = corpo.join('\n');
      blocos.push(novoBloco('codeBlock', { props: cerca[2] ? { language: cerca[2] } : {},
        content: texto ? [{ type: 'text', text: texto, styles: {} }] : [] }));
      continue;
    }

    const titulo = TITULO.exec(l);
    if (titulo) {
      blocos.push(novoBloco('heading', { props: { level: Math.min(3, titulo[1].length) }, content: lerInline(titulo[2]) }));
      i++;
      continue;
    }

    if (DIVISOR.test(l)) { blocos.push(novoBloco('divider')); i++; continue; }

    if (/^\s*<details\b/i.test(l)) {
      let nivel = 0;
      const corpo: string[] = [];
      for (; i < linhas.length; i++) {
        nivel += (linhas[i].match(/<details\b/gi) ?? []).length - (linhas[i].match(/<\/details>/gi) ?? []).length;
        corpo.push(linhas[i]);
        if (nivel <= 0) { i++; break; }
      }
      const texto = corpo.join('\n').replace(/^\s*<details[^>]*>/i, '').replace(/<\/details>\s*$/i, '');
      const resumo = /^\s*<summary>([\s\S]*?)<\/summary>/i.exec(texto);
      const dentro = resumo ? texto.slice(resumo.index + resumo[0].length) : texto;
      blocos.push(novoBloco('toggleListItem', { content: lerInline((resumo?.[1] ?? '').trim()), children: lerBlocos(dentro.split('\n'), rabiscos) }));
      continue;
    }

    if (/^ {0,3}>/.test(l)) {
      const corpo: string[] = [];
      while (i < linhas.length && /^ {0,3}>/.test(linhas[i])) corpo.push(linhas[i++].replace(/^ {0,3}> ?/, '').replace(/^(?:> ?)+/, ''));
      blocos.push(novoBloco('quote', { content: lerInline(juntarLinhas(corpo.filter((c) => c.trim()))) }));
      continue;
    }

    if (/^ {0,3}\|/.test(l) && SEPARADOR.test(linhas[i + 1] ?? '') && linhas[i + 1].includes('-')) {
      const cabeca = celulas(l);
      const rows = [cabeca];
      i += 2;
      while (i < linhas.length && /^ {0,3}\|/.test(linhas[i])) rows.push(celulas(linhas[i++]));
      const colunas = cabeca.length;
      blocos.push(novoBloco('table', {
        content: {
          type: 'tableContent', columnWidths: Array(colunas).fill(null), headerRows: 1,
          rows: rows.map((r) => ({ cells: Array.from({ length: colunas }, (_, c) => lerInline(r[c] ?? '')) })),
        },
      }));
      continue;
    }

    const imagem = IMAGEM.exec(l);
    if (imagem) {
      const url = imagem[2];
      const legenda = lerInline(imagem[1]).map((t) => (t.type === 'text' ? t.text : '')).join('');
      if (url && imagemSegura(url)) blocos.push(novoBloco('image', { props: { url, caption: legenda } }));
      else blocos.push(novoBloco('paragraph', { content: lerInline(linkSeguro(url) ? `[${imagem[1] || url}](${url})` : imagem[1]) }));
      i++;
      continue;
    }

    const item = ITEM.exec(l);
    if (item) {
      const largura = item[1].length + item[2].length + Math.max(1, Math.min(item[4].length, 4));
      const corpo = [l.slice(item[0].length)];
      i++;
      while (i < linhas.length) {
        const prox = linhas[i];
        const recuo = /^ */.exec(prox)![0].length;
        if (prox.trim() && recuo < largura) {
          if (corpo.at(-1)!.trim() && !inicioDeBloco(prox)) { corpo.push(prox); i++; continue; }
          break;
        }
        if (!prox.trim() && !(linhas.slice(i + 1).find((x) => x.trim()) ?? '').startsWith(' '.repeat(largura))) break;
        corpo.push(prox.slice(Math.min(largura, recuo)));
        i++;
      }
      let fimTexto = 1;
      while (fimTexto < corpo.length && corpo[fimTexto].trim() && !inicioDeBloco(corpo[fimTexto])) fimTexto++;
      const content = lerInline(juntarLinhas(corpo.slice(0, fimTexto)));
      const children = lerBlocos(corpo.slice(fimTexto), rabiscos);
      const numerado = item[3] !== undefined;
      const marcado = item[5] !== undefined && !numerado;
      const anterior = blocos.at(-1);
      const props: Bloco['props'] = marcado ? { checked: item[5] !== ' ' } :
        numerado && anterior?.type !== 'numberedListItem' && Number(item[3]) !== 1 ? { start: Number(item[3]) } : {};
      blocos.push(novoBloco(marcado ? 'checkListItem' : numerado ? 'numberedListItem' : 'bulletListItem', { props, content, children }));
      continue;
    }

    const corpo: string[] = [];
    while (i < linhas.length && linhas[i].trim() && (!corpo.length || !inicioDeBloco(linhas[i])) &&
      !(corpo.length && /^ {0,3}\|/.test(linhas[i]) && SEPARADOR.test(linhas[i + 1] ?? ''))) corpo.push(linhas[i++]);
    blocos.push(novoBloco('paragraph', { content: lerInline(juntarLinhas(corpo)) }));
  }
  return blocos;
}

/** `existentes` são os blocos atuais do documento: um marcador de rabisco mantido no texto traz o desenho de volta. */
export function markdownParaBlocos(md: string, existentes: Bloco[] = []): Bloco[] {
  const linhas = md.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').split('\n').map((l) => l.replace(/^\t+/, (t) => '    '.repeat(t.length)));
  const rabiscos: Rabiscos = new Map();
  const juntar = (lista: Bloco[]) => {
    for (const b of lista) {
      if (b.type === 'rabisco' && b.id) rabiscos.set(b.id, b);
      if (b.children) juntar(b.children);
    }
  };
  juntar(existentes);
  return lerBlocos(linhas, rabiscos);
}

/** Um .md aberto vira documento. O primeiro título de nível 1 vira o nome, como no download. */
export function documentoDeMarkdown(md: string, arquivo: string) {
  const blocos = markdownParaBlocos(md);
  const primeiro = blocos[0];
  const nome = primeiro?.type === 'heading' && primeiro.props?.level === 1
    ? (primeiro.content as Linha).map((t) => (t.type === 'text' ? t.text : t.content.map((x) => x.text).join(''))).join('').trim()
    : '';
  return { nome: (nome || arquivo.replace(/\.(?:md|markdown)$/i, '')).slice(0, 180), blocos: nome ? blocos.slice(1) : blocos };
}

export const markdownDoDocumento = (nome: string, blocos: Bloco[], rabisco?: SaidaRabisco) =>
  '# ' + escapar(nome) + '\n\n' + blocosParaMarkdown(blocos, rabisco) + '\n';

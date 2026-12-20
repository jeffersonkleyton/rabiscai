// Gera só dados. Nenhum SVG externo ou código das coleções é interpretado no editor.
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { DOMParser } from '@xmldom/xmldom'
import svgpath from 'svgpath'

const require = createRequire(import.meta.url)
const destino = new URL('../public/icones/', import.meta.url)
const src = new URL('../src/simbolos/', import.meta.url)
const desenhos = new Map()
const apelidos = {}
const principais = (
  'user-round people users-round swarm bot brain-circuit ' +
  'computer computers laptop smartphone server database ' +
  'cloud network globe workflow webhook tabler:api ' +
  'mail message-circle headset tabler:brand-whatsapp tabler:brand-instagram tabler:brand-google ' +
  'shield-check key-round lock badge-check file-text folder ' +
  'shopping-cart credit-card package truck chart-column calendar-days ' +
  'user-plus contact users user-round-check bot-message-square sparkles ' +
  'monitor monitor-smartphone cpu hard-drive circuit-board boxes ' +
  'git-fork code-xml terminal cog zap mouse-pointer-click ' +
  'messages-square send bell phone video megaphone ' +
  'simple-icons:openai simple-icons:claude tabler:brand-github tabler:brand-docker mdi:kubernetes tabler:brand-aws ' +
  'map-pin building house circle-check clock search'
).split(' ')

// Caminhos absolutos com pares x,y. O painel nativo pode escalá-los sem interpretar XML.
function caminho(d, escala) {
  const s = svgpath(d).abs().unshort().unarc()
  if (s.err) throw Error(s.err)
  s.iterate((seg, i, x, y) => {
    if (seg[0] === 'H') return [['L', seg[1], y]]
    if (seg[0] === 'V') return [['L', x, seg[1]]]
    if (!'MLCQZ'.includes(seg[0])) throw Error(seg[0])
  })
  const resultado = s.scale(escala).round(3).toString()
  if (!/^[MLCQZ0-9 .-]+$/.test(resultado)) throw Error(resultado)
  return resultado
}

function primitiva(el) {
  const n = k => Number(el.getAttribute(k) || '0')
  switch (el.tagName) {
    case 'path': return el.getAttribute('d')
    case 'circle':
    case 'ellipse': {
      const x = n('cx'), y = n('cy'), a = n('r') || n('rx'), b = n('r') || n('ry')
      return ['M',x-a,y,'a',a,b,0,1,0,2*a,0,'a',a,b,0,1,0,-2*a,0,'Z'].join(' ')
    }
    case 'rect': {
      const x = n('x'), y = n('y'), w = n('width'), h = n('height')
      const rx = Math.min(w/2, n('rx') || n('ry')), ry = Math.min(h/2, n('ry') || n('rx'))
      if (!rx || !ry) return ['M',x,y,'h',w,'v',h,'h',-w,'Z'].join(' ')
      const a = ['a',rx,ry,0,0,1]
      return ['M',x+rx,y,'H',x+w-rx,...a,rx,ry,'V',y+h-ry,...a,-rx,ry,'H',x+rx,...a,-rx,-ry,'V',y+ry,...a,rx,-ry,'Z'].join(' ')
    }
    default: throw Error('Elemento sem conversão: ' + el.tagName)
  }
}

function converter({body, width = 24}) {
  const xml = new DOMParser().parseFromString('<svg>' + body + '</svg>', 'image/svg+xml')
  const tracos = []
  function visitar(el, estilo = {}) {
    if (el.tagName === 'defs') return
    if (el.tagName === 'use') {
      const alvo = xml.getElementById(el.getAttribute('href').slice(1))
      return visitar(alvo, estilo)
    }
    const props = { ...estilo }
    for (const k of ['stroke', 'fill', 'stroke-width', 'fill-rule']) {
      if (el.hasAttribute(k)) props[k] = el.getAttribute(k)
    }
    if (el.tagName === 'g' || el.tagName === 'svg') {
      for (const filho of Array.from(el.childNodes)) if (filho.nodeType === 1) visitar(filho, props)
      return
    }
    const linha = props.stroke === 'currentColor' ? (props['stroke-width'] === '.2' ? .2 : 1.8) : 0
    const fundo = props.fill === 'none' ? 0 : props['fill-rule'] === 'evenodd' ? 2 : 1
    if (!linha && !fundo) return // Retângulos auxiliares transparentes.
    tracos.push([caminho(primitiva(el), 24/width), linha, fundo])
  }
  visitar(xml.documentElement)
  if (!tracos.length) throw Error('Símbolo vazio')
  return tracos
}

for (const colecao of ['lucide', 'tabler', 'mdi', 'simple-icons']) {
  const fonte = require('@iconify-json/' + colecao + '/icons.json')
  const prefixo = colecao === 'lucide' ? '' : colecao + ':'
  for (const [nome, figura] of Object.entries(fonte.icons)) {
    desenhos.set(prefixo + nome, converter(figura))
  }
  for (const [nome, { parent }] of Object.entries(fonte.aliases ?? {})) {
    if (desenhos.has(prefixo + parent)) (apelidos[prefixo + parent] ??= []).push(nome)
  }
}

for (const [id, d] of Object.entries({
  people: 'M15.5 8a3.5 3.5 0 1 1-7 0a3.5 3.5 0 1 1 7 0 M5.5 20v-1.5a6.5 5 0 0 1 13 0V20 M4.8 5.5a3 3 0 0 0 0 6 M19.2 5.5a3 3 0 0 1 0 6 M1.4 18.5v-1a4 4 0 0 1 2.8-3.8 M22.6 18.5v-1a4 4 0 0 0-2.8-3.8',
  swarm: 'M12 9V5m2.6 5.5 3.45-2m0 7-3.45-2M12 15v4m-2.6-5.5-3.45 2m0-7 3.45 2' +
    [[12,12,3],[12,3,2],[19.8,7.5,2],[19.8,16.5,2],[12,21,2],[4.2,16.5,2],[4.2,7.5,2]]
      .map(([x,y,r]) => ['M',x-r,y,'a',r,r,0,1,0,2*r,0,'a',r,r,0,1,0,-2*r,0,'Z'].join(' ')).join(' '),
  computers: 'M7 2h10v7H7Z M12 9v3M4 12h16 M6 12v3m12-3v3 M1.5 15h9v6h-9z M13.5 15h9v6h-9z',
})) {
  if (desenhos.has(id)) throw Error(id)
  desenhos.set(id, [[caminho(d, 1), 1.7, 0]])
}
const ids = [...desenhos.keys()].sort()
const primeiros = new Set(principais)
for (const id of primeiros) if (!desenhos.has(id)) throw Error('Ícone ausente: ' + id)
const lotes = []
const gravarLote = itens => {
  const json = JSON.stringify(Object.fromEntries(itens.map(id => [id, desenhos.get(id)])))
  const hash = createHash('sha256').update(json).digest('hex').slice(0, 16)
  writeFileSync(new URL(hash + '.json', destino), json)
  lotes.push([itens.at(-1), hash])
}
mkdirSync(destino, { recursive: true })
gravarLote(principais)
let tamanho = 0, grupo = []
for (const id of ids) {
  if (primeiros.has(id)) continue
  grupo.push(id)
  tamanho += JSON.stringify(desenhos.get(id)).length
  if (tamanho >= 128000) { gravarLote(grupo); tamanho = 0; grupo = [] }
}
if (grupo.length) gravarLote(grupo)
for (const arq of readdirSync(destino)) {
  if (/^[a-f0-9]{16}\.json$/.test(arq) && !lotes.some(([, h]) => h + '.json' === arq)) unlinkSync(new URL(arq, destino))
}
function modulo(nome, constantes) {
  let texto = '// Gerado por catalogo/gerar.mjs\n'
  for (const [variavel, dados] of Object.entries(constantes)) {
    texto += 'export const ' + variavel + ' = ' + JSON.stringify(dados) + ';\n'
  }
  writeFileSync(new URL(nome + '.ts', src), texto)
}
modulo('lotes', { principais, lotes, total: ids.length })
modulo('indice', { todos: ids.join(' ') })
modulo('apelidos', { apelidos })
console.log(ids.length, 'ícones em', lotes.length, 'lotes.')


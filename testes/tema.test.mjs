import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { CHAVE_TEMA, ESCOLHAS_TEMA, temaDe } from '../src/tema.ts'

const raiz = new URL('../', import.meta.url)
const ler = (arquivo) => readFileSync(new URL(arquivo, raiz), 'utf8')

test('o script antes da pintura escolhe o mesmo tema que o app', () => {
  const script = ler('public/tema.js')
  for (const salvo of [...ESCOLHAS_TEMA, null, 'qualquer']) {
    for (const sistemaEscuro of [false, true]) {
      const html = { dataset: {} }
      runInNewContext(script, {
        localStorage: { getItem: (k) => (k === CHAVE_TEMA ? salvo : null) },
        matchMedia: () => ({ matches: sistemaEscuro }),
        document: { documentElement: html },
      })
      const escolha = ESCOLHAS_TEMA.includes(salvo) ? salvo : 'auto'
      assert.equal(html.dataset.theme, temaDe(escolha, sistemaEscuro), `${salvo} com sistema ${sistemaEscuro ? 'escuro' : 'claro'}`)
    }
  }
})

test('sem armazenamento, o script segue o sistema como o app', () => {
  const html = { dataset: {} }
  runInNewContext(ler('public/tema.js'), {
    localStorage: { getItem: () => { throw Error('bloqueado') } },
    matchMedia: () => ({ matches: true }),
    document: { documentElement: html },
  })
  assert.equal(html.dataset.theme, 'dark')
})

test('as duas páginas carregam o script antes do app', () => {
  for (const pagina of ['index.html', 'nuvem/index.html']) {
    const html = ler(pagina)
    assert.ok(html.indexOf('<script src="/tema.js"></script>') > 0, pagina)
    assert.ok(html.indexOf('/tema.js') < html.indexOf('type="module"'), pagina)
  }
  assert.equal(ler('nuvem/public/tema.js'), ler('public/tema.js'))
})

const tema = ler('src/tema.css')
const bloco = (inicio) => {
  const corpo = tema.slice(tema.indexOf(inicio) + inicio.length)
  return Object.fromEntries([...corpo.slice(0, corpo.indexOf('\n  }\n') + 1 || undefined).split(/\n}\n/)[0]
    .matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, nome, valor]) => [nome, valor.trim()]))
}
const claro = bloco(':root, [data-theme=light] {')
const escuro = bloco('[data-theme=dark] {')
const FOLHAS = ['src/estilo.css', 'src/documento.css', 'src/entrada.css']

/** Cada var(--nome, reserva) da folha, inclusive dentro de outra reserva. */
function variaveis(css) {
  const achadas = []
  for (let i = css.indexOf('var('); i >= 0; i = css.indexOf('var(', i + 4)) {
    let fim = i + 4
    for (let prof = 1; prof; fim++) prof += css[fim] === '(' ? 1 : css[fim] === ')' ? -1 : 0
    const [, nome, reserva] = /^var\((--[\w-]+)\s*(?:,([\s\S]*))?\)$/.exec(css.slice(i, fim))
    achadas.push({ nome, reserva, inicio: i, fim })
  }
  return achadas
}

const CORES = /#[0-9a-f]{3,8}\b|\brgba?\([^)]*\)|(?<![\w-])(?:white|black)(?![\w-])/gi
const translucida = (c) => /^#([0-9a-f]{6}(?!ff)[0-9a-f]{2}|[0-9a-f]{3}(?!f)[0-9a-f])$/i.test(c) || /^rgba\([^)]*,\s*(0|0?\.\d+)\s*\)$/i.test(c)

/** Cores escritas fora de var() e de url(): só podem ser translúcidas, como brilhos que servem aos dois temas. */
function soltas(css) {
  const fora = [...variaveis(css)].reverse().reduce((t, v) => t.slice(0, v.inicio) + t.slice(v.fim), css).replace(/url\([^)]*\)/g, '')
  return (fora.match(CORES) ?? []).filter((c) => !translucida(c))
}

test('o tema claro e o escuro declaram as mesmas variáveis', () => {
  assert.deepEqual(Object.keys(claro).sort(), Object.keys(escuro).sort())
})

test('as folhas de estilo só pintam pela camada de cores', () => {
  for (const folha of FOLHAS) {
    const css = ler(folha)
    const semEscuro = variaveis(css).filter((v) => v.reserva?.match(CORES) && !(v.nome in escuro)).map((v) => v.nome)
    assert.deepEqual(semEscuro, [], `${folha}: cor de reserva sem valor no tema escuro`)
    assert.deepEqual(soltas(css), [], `${folha}: cor opaca fora de src/tema.css`)
  }
})

const luz = (hex) => {
  const [r, g, b] = hex.slice(1, 7).match(/../g).map((c) => {
    const v = parseInt(c, 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contraste = (a, b) => {
  const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

test('no escuro o texto passa no AA (4,5:1)', () => {
  const pares = [
    ['--tinta', '--papel'], ['--tinta', '--superficie'], ['--tinta', '--hover'], ['--tinta-suave', '--superficie'], ['--tinta-suave', '--papel'],
    ['--tinta-media', '--superficie'], ['--tinta-fraca', '--superficie-suave'], ['--icone', '--superficie'], ['--titulo', '--papel'],
    ['--destaque', '--papel'], ['--destaque', '--superficie'], ['--destaque-texto', '--destaque-claro'], ['--destaque-texto', '--destaque-fundo'],
    ['--destaque-texto-suave', '--destaque-fundo'], ['--sobre-destaque', '--destaque'], ['--sobre-destaque', '--destaque-forte'],
    ['--perigo', '--perigo-fundo'], ['--perigo', '--superficie'], ['--ok', '--ok-fundo'], ['--sobre-solido', '--solido'],
    ['--quadro-seta', '--papel'], ['--quadro-contorno', '--papel'],
    ...['branco', 'azul', 'verde', 'amarelo', 'laranja', 'rosa', 'lilas', 'cinza'].map((c) => [`--quadro-${c}-texto`, `--quadro-${c}-fundo`]),
    ...['cinza', 'marrom', 'vermelho', 'laranja', 'amarelo', 'verde', 'azul', 'roxo', 'rosa'].map((c) => [`--realce-${c}`, '--papel']),
  ]
  for (const [texto, fundo] of pares) {
    const r = contraste(escuro[texto], escuro[fundo])
    assert.ok(r >= 4.5, `${texto} sobre ${fundo}: ${r.toFixed(2)}`)
  }
})

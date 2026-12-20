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

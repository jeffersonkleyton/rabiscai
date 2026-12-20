import assert from 'node:assert/strict'
import { site } from './ambiente.mjs'
import { escopo } from './google-simulado.mjs'

const perfil = nome => ({ sub: 'id-' + nome, name: nome, email: nome + '@example.test', email_verified: true })

// Cada chamada vem de um IP diferente, para o limite por IP só valer onde o teste o fixa.
const ip = () => '10.' + Array.from(crypto.getRandomValues(new Uint8Array(3))).join('.')

export function cliente(mf, google) {
  /** Mensagens enviadas desde a última leitura. `falhar` liga ou desliga a falha simulada. */
  async function caixa(falhar) {
    const correio = await mf.getWorker('correio')
    const r = await correio.fetch('http://correio/', falhar === undefined ? {} : { method: 'PUT', body: falhar ? 'falhar' : '' })
    return r.json()
  }

  async function chamar(path, cookie, dados, extras = {}, method = dados ? 'POST' : 'GET') {
    const mcp = !!extras.authorization
    const r = await mf.dispatchFetch(site + '/api/' + path, {
      method, redirect: 'manual', headers: {
        'x-origem': mcp ? 'mcp' : 'tela-teste', 'cf-connecting-ip': ip(), ...(cookie && { cookie }),
        ...(method !== 'GET' && { 'content-type': 'application/json', ...(!mcp && { origin: site }) }), ...extras,
      },
      body: dados ? JSON.stringify(dados) : undefined,
    })
    const texto = await r.text()
    return { status: r.status, headers: r.headers, cookie: r.headers.get('set-cookie')?.split(';')[0],
      corpo: texto && JSON.parse(texto), destino: r.headers.get('location') }
  }

  async function iniciar() {
    const s = await chamar('sessao')
    assert.equal(s.status, 200)
    assert.deepEqual(s.corpo, { web: true, configurado: true, conta: null })
    assert.match(s.headers.get('set-cookie'), /^__Host-fluxos=[\w-]{43}\.[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax$/)
    assert.match(s.headers.get('cache-control'), /no-store/)
    return s.cookie
  }

  async function autorizar(cookie, retorno = '#/um') {
    const r = await chamar('google/entrar', cookie, { retorno }, { 'x-forwarded-host': 'outra.example.test' })
    assert.equal(r.status, 200)
    const url = new URL(r.corpo.url)
    const p = url.searchParams
    assert.equal(url.origin, 'https://accounts.google.com')
    assert.equal(p.get('redirect_uri'), site + '/api/google/retorno')
    assert.equal(p.get('scope'), 'openid email profile ' + escopo)
    assert.equal(p.get('code_challenge_method'), 'S256')
    assert.ok(!p.has('client_secret'))
    return { state: p.get('state'), desafio: p.get('code_challenge') }
  }

  const voltar = (cookie, state, code) => chamar('google/retorno?' + new URLSearchParams({ state, code }), cookie, null, { 'sec-fetch-site': 'cross-site' })

  /** Login Google completo. Devolve o novo cookie e o destino do retorno. */
  async function viaGoogle(cookie, pessoa) {
    const code = crypto.randomUUID()
    google.perfis.set(code, pessoa)
    const { state, desafio } = await autorizar(cookie)
    const r = await voltar(cookie, state, code)
    assert.equal(r.status, 303)
    assert.equal(google.verificadores.get(code), desafio)
    return r
  }

  async function entrar(cookie, pessoa, esperado = { nome: pessoa.name, email: pessoa.email }, resultado = 'ok') {
    const r = await viaGoogle(cookie, pessoa)
    assert.equal(r.destino, '/?google=' + resultado + '#/um')
    assert.ok(r.cookie && r.cookie !== cookie)
    assert.equal((await chamar('biblioteca', cookie)).status, 401)
    const s = (await chamar('sessao', r.cookie)).corpo
    assert.deepEqual(s.conta, esperado)
    assert.equal(s.acesso, 'google')
    assert.equal(s.pastaDrive, 'https://drive.google.com/drive/folders/' + pessoa.sub)
    return r.cookie
  }

  return { chamar, iniciar, autorizar, voltar, perfil, viaGoogle, entrar, caixa }
}

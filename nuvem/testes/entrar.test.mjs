import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { timingSafeEqual } from 'node:crypto'
import { cadastrar, entrarComGoogle, entrarComSenha, INCORRETOS, pedirRedefinicao, redefinir } from '../src/contas.mjs'
import { simular } from './ambiente.mjs'
import { provedor } from './google-simulado.mjs'

// O workerd tem esta extensão e o Node não. As funções de conta rodam aqui contra o D1 do Miniflare.
crypto.subtle.timingSafeEqual ??= (a, b) => timingSafeEqual(a, b)

const { mf, db } = await simular(provedor().handler)
after(() => mf.dispose())

let numero = 0
const pessoa = () => ({ nome: 'Pessoa ' + ++numero, email: `entrar${numero}@example.test`, senha: 'senha forte ' + numero })
const recusa = { status: 401, message: INCORRETOS }

/** Conta as idas ao banco. `depoisDaLeitura` roda logo após a primeira, quando a senha guardada já foi lida. */
function espiar(depoisDaLeitura) {
  const espiao = { idas: 0 }
  const depois = async () => { if (espiao.idas++ === 0) await depoisDaLeitura?.() }
  const ligar = comando => ({
    bind: (...valores) => ligar(comando.bind(...valores)),
    first: async coluna => { const r = await comando.first(coluna); await depois(); return r },
    run: async () => { const r = await comando.run(); await depois(); return r },
  })
  espiao.prepare = sql => ligar(db.prepare(sql))
  return espiao
}

test('Uma redefinição no meio do login derruba esse login', async () => {
  const p = pessoa()
  await cadastrar(db, p)
  const { token } = await pedirRedefinicao(db, p.email)
  await assert.rejects(entrarComSenha(espiar(() => redefinir(db, { token, senha: 'senha nova 123' })), p), recusa)
  assert.equal((await entrarComSenha(db, { email: p.email, senha: 'senha nova 123' })).email, p.email)
})

test('O Google tomando a conta no meio do login derruba esse login', async () => {
  const p = pessoa()
  await cadastrar(db, p)
  const google = () => entrarComGoogle(db, { sub: 'id-' + p.email, conta: { nome: p.nome, email: p.email } })
  await assert.rejects(entrarComSenha(espiar(google), p), recusa)
})

test('Toda recusa de login faz as mesmas idas ao banco', async () => {
  const comSenha = pessoa(), bloqueada = pessoa()
  await cadastrar(db, comSenha)
  await cadastrar(db, bloqueada)
  await db.prepare('UPDATE contas SET bloqueio_ate = ? WHERE email = ?').bind(Date.now() + 60_000, bloqueada.email).run()
  await entrarComGoogle(db, { sub: 'id-so-google', conta: { nome: 'G', email: 'so-google@example.test' } })
  const casos = {
    'senha errada': [comSenha.email, 'errada'],
    'e-mail sem conta': ['ninguem@example.test', 'errada'],
    'conta só com Google': ['so-google@example.test', 'errada'],
    'conta bloqueada': [bloqueada.email, 'errada'],
    'conta bloqueada com a senha certa': [bloqueada.email, bloqueada.senha],
  }
  const idas = {}
  for (const [caso, [email, senha]] of Object.entries(casos)) {
    const espiao = espiar()
    await assert.rejects(entrarComSenha(espiao, { email, senha }), recusa, caso)
    idas[caso] = espiao.idas
  }
  assert.deepEqual(idas, Object.fromEntries(Object.keys(casos).map(caso => [caso, idas['senha errada']])))
})

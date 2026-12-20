import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { simular } from './ambiente.mjs'
import { cliente } from './cliente.mjs'
import { provedor } from './google-simulado.mjs'

const google = provedor()
const legado = { google_sub: 'id-legado', nome: 'Lia', email_verificado: 'Lia@Example.test', primeiro_acesso_em: '2026-12-01T10:00:00.000Z', ultimo_acesso_em: '2026-12-02T10:00:00.000Z' }
const { mf, db } = await simular(google.handler, db => db.prepare(`INSERT INTO usuarios (google_sub, nome, email_verificado, primeiro_acesso_em, ultimo_acesso_em)
  VALUES (?, ?, ?, ?, ?)`).bind(...Object.values(legado)).run())
after(() => mf.dispose())
const { chamar, iniciar, perfil, viaGoogle, entrar } = cliente(mf, google)

let numero = 0
const pessoa = () => ({ nome: 'Pessoa ' + ++numero, email: `pessoa${numero}@example.test`, senha: 'senha forte ' + numero })
const conta = email => db.prepare('SELECT * FROM contas WHERE email = ?').bind(email).first()

async function cadastrar(dados = pessoa()) {
  const r = await chamar('conta/cadastrar', await iniciar(), dados)
  assert.equal(r.status, 200)
  return { ...dados, cookie: r.cookie, sessao: r.corpo }
}

async function entrarComSenha(email, senha, cookie) {
  return chamar('conta/entrar', cookie ?? await iniciar(), { email, senha })
}

test('A migração copia cadastros do Google como contas confirmadas', async () => {
  const linha = await conta('lia@example.test')
  assert.equal(linha.google_sub, legado.google_sub)
  assert.equal(linha.email_confirmado, 1)
  assert.equal(linha.senha, null)
  assert.equal(linha.primeiro_acesso_em, legado.primeiro_acesso_em)
  assert.match(linha.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(await db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'usuarios'").first('n'), 0)
})

test('Cadastro entra na hora, guarda só o hash e troca a chave do cookie', async () => {
  const a = await iniciar()
  const rascunho = (await chamar('quadros', a, { nome: 'Antes de entrar' })).corpo
  const dados = { nome: '  Bia Souza ', email: ' Bia@Example.TEST ', senha: 'abc12345' }
  const r = await chamar('conta/cadastrar', a, dados)
  assert.equal(r.status, 200)
  assert.ok(r.cookie && r.cookie !== a)
  assert.match(r.headers.get('set-cookie'), /; Path=\/; Secure; HttpOnly; SameSite=Lax$/)
  assert.deepEqual(r.corpo, { web: true, configurado: true, conta: { nome: 'Bia Souza', email: 'bia@example.test' }, acesso: 'senha' })
  assert.equal((await chamar('biblioteca', a)).status, 401)
  assert.equal((await chamar('quadros/' + rascunho.id, r.cookie)).corpo.armazenamento, 'temporario')
  const linha = await conta('bia@example.test')
  assert.match(linha.senha, /^pbkdf2-sha256\$100000\$[\w-]{22}\$[\w-]{43}$/)
  assert.ok(!linha.senha.includes(dados.senha))
  assert.equal(linha.email_confirmado, 0)
  assert.equal((await chamar('conta/cadastrar', await iniciar(), { ...dados, nome: 'Outra' })).corpo.erro, 'Já existe uma conta com este e-mail.')
  assert.equal((await chamar('conta/cadastrar', r.cookie, pessoa())).status, 409)
  for (const errado of [{ senha: '1234567' }, { senha: 'x'.repeat(129) }, { email: 'sem-arroba' }, { nome: ' ' }]) {
    assert.equal((await chamar('conta/cadastrar', await iniciar(), { ...pessoa(), ...errado })).status, 400)
  }
})

test('Entrar com senha, errar, sair e entrar de novo', async () => {
  const p = await cadastrar()
  assert.equal((await chamar('conta/sair', p.cookie, {})).status, 204)
  const errada = await entrarComSenha(p.email, 'outra senha')
  assert.equal(errada.status, 401)
  assert.equal(errada.corpo.erro, 'E-mail ou senha incorretos.')
  assert.equal(errada.cookie, undefined)
  const desconhecido = await entrarComSenha('ninguem@example.test', 'qualquer coisa')
  assert.deepEqual([desconhecido.status, desconhecido.corpo], [errada.status, errada.corpo])
  const certa = await entrarComSenha(p.email.toUpperCase(), p.senha)
  assert.equal(certa.status, 200)
  assert.equal(certa.corpo.conta.email, p.email)
  const sessao = (await chamar('sessao', certa.cookie)).corpo
  assert.equal(sessao.acesso, 'senha')
  assert.equal(sessao.pastaDrive, undefined)
  assert.equal((await conta(p.email)).falhas, 0)
})

test('Cinco senhas erradas bloqueiam a conta por 15 minutos sem revelar o bloqueio', async () => {
  const p = await cadastrar()
  for (let i = 0; i < 5; i++) assert.equal((await entrarComSenha(p.email, 'errada ' + i)).status, 401)
  const linha = await conta(p.email)
  assert.ok(linha.bloqueio_ate > Date.now() + 14 * 60_000 && linha.bloqueio_ate <= Date.now() + 15 * 60_000)
  const bloqueada = await entrarComSenha(p.email, p.senha)
  assert.equal(bloqueada.status, 401)
  assert.equal(bloqueada.corpo.erro, 'E-mail ou senha incorretos.')
  await db.prepare('UPDATE contas SET bloqueio_ate = ? WHERE email = ?').bind(Date.now() - 1, p.email).run()
  assert.equal((await entrarComSenha(p.email, p.senha)).status, 200)
  assert.equal((await conta(p.email)).bloqueio_ate, null)
})

test('Um e-mail sem conta também passa pela derivação da senha', async () => {
  const p = await cadastrar()
  const medir = async email => {
    const tempos = []
    for (let i = 0; i < 5; i++) {
      const inicio = performance.now()
      await entrarComSenha(email, 'senha errada')
      tempos.push(performance.now() - inicio)
    }
    return tempos.sort((a, b) => a - b)[2]
  }
  await db.prepare('UPDATE contas SET falhas = 0 WHERE email = ?').bind(p.email).run()
  const existente = await medir(p.email)
  const desconhecido = await medir('fantasma@example.test')
  const cookie = await iniciar()
  const inicio = performance.now()
  await chamar('sessao', cookie)
  const semDerivar = performance.now() - inicio
  assert.ok(desconhecido > existente * 0.5, `${desconhecido} ms contra ${existente} ms`)
  assert.ok(desconhecido > semDerivar * 3, `${desconhecido} ms contra ${semDerivar} ms sem derivação`)
})

test('Os itens da conta ficam guardados e aparecem em outra sessão', async () => {
  const p = await cadastrar()
  const pasta = (await chamar('pastas', p.cookie, { nome: 'Projetos' })).corpo
  assert.equal(pasta.armazenamento, 'conta')
  const q = (await chamar('quadros', p.cookie, { nome: 'Fluxo da conta', pastaId: pasta.id })).corpo
  assert.equal(q.armazenamento, 'conta')
  const doc = (await chamar('quadros', p.cookie, { nome: 'Notas', tipo: 'doc' })).corpo
  const rascunho = (await chamar('quadros', p.cookie, { nome: 'Rascunho', temporario: true })).corpo
  assert.equal(rascunho.armazenamento, 'temporario')

  const outra = await entrarComSenha(p.email, p.senha)
  const b = outra.cookie
  const lista = (await chamar('biblioteca', b)).corpo
  assert.deepEqual(lista.quadros.map(x => [x.nome, x.armazenamento]).sort(), [['Fluxo da conta', 'conta'], ['Notas', 'conta']])
  assert.deepEqual(lista.pastas, [pasta])
  assert.ok(!lista.quadros.some(x => x.armazenamento === 'drive'))
  assert.equal((await chamar('quadros/' + rascunho.id, b)).status, 404)

  const lido = (await chamar('quadros/' + q.id, b)).corpo
  assert.equal((await chamar('quadros/' + q.id, b, { ...lido, nome: 'Editado em B' }, {}, 'PUT')).status, 200)
  assert.equal((await chamar('quadros/' + q.id, p.cookie, { ...lido, nome: 'Edição velha em A' }, {}, 'PUT')).status, 409)
  assert.equal((await chamar('quadros/' + q.id, p.cookie)).corpo.nome, 'Editado em B')
  assert.equal((await chamar('pastas/' + pasta.id, b, null, {}, 'DELETE')).status, 409)
  assert.equal((await chamar('quadros/' + q.id + '/mover', b, {})).status, 200)
  assert.equal((await chamar('pastas/' + pasta.id, b, null, {}, 'DELETE')).status, 204)

  const salvar = await chamar('quadros/' + rascunho.id + '/mover', p.cookie, { destino: 'conta' })
  assert.equal(salvar.status, 200)
  assert.equal(salvar.corpo.armazenamento, 'conta')
  assert.equal((await chamar('quadros/' + rascunho.id, p.cookie)).status, 404)
  assert.equal((await chamar('quadros/' + salvar.corpo.id + '/mover', p.cookie, { destino: 'drive' })).status, 401)
  assert.equal((await chamar('quadros/' + doc.id, b, null, {}, 'DELETE')).status, 204)
  assert.equal((await chamar('quadros/' + doc.id, p.cookie)).status, 404)

  const estranho = await cadastrar()
  assert.equal((await chamar('quadros/' + q.id, estranho.cookie)).status, 404)
  assert.deepEqual((await chamar('biblioteca', estranho.cookie)).corpo, { pastas: [], quadros: [] })
})

test('Chave MCP funciona na sessão com senha e não alcança as rotas de conta', async () => {
  const p = await cadastrar()
  const { token } = (await chamar('mcp', p.cookie, {})).corpo
  const chave = { authorization: 'Bearer ' + token }
  const q = await chamar('quadros', '', { nome: 'Pelo agente' }, chave)
  assert.equal(q.status, 201)
  assert.equal(q.corpo.armazenamento, 'conta')
  const ops = [{ tipo: 'criar_forma', id: 'a', texto: 'Início' }]
  assert.equal((await chamar('quadros/' + q.corpo.id + '/operacoes', '', { operacoes: ops }, chave)).status, 200)
  for (const rota of ['conta/sair', 'conta/entrar', 'conta/cadastrar']) {
    assert.equal((await chamar(rota, '', { email: p.email, senha: p.senha }, chave)).status, 403)
  }
  assert.equal((await chamar('quadros', '', null, chave)).status, 200)
  assert.equal((await chamar('conta/sair', p.cookie, {})).status, 204)
  assert.equal((await chamar('quadros', '', null, chave)).status, 401)
  assert.equal((await chamar('mcp', (await iniciar()), {})).status, 404)
})

test('Google entra na conta do mesmo e-mail e apaga a senha que nunca foi confirmada', async () => {
  const p = await cadastrar()
  const outra = await entrarComSenha(p.email, p.senha)
  await chamar('quadros', p.cookie, { nome: 'Da conta' })
  const g = { sub: 'id-' + p.email, name: 'Nome no Google', email: p.email, email_verified: true }
  const cookie = await entrar(await iniciar(), g, { nome: p.nome, email: p.email }, 'senha')
  const linha = await conta(p.email)
  assert.equal(linha.google_sub, g.sub)
  assert.equal(linha.email_confirmado, 1)
  assert.equal(linha.senha, null)
  const lista = (await chamar('biblioteca', cookie)).corpo
  assert.deepEqual(lista.quadros.map(x => [x.nome, x.armazenamento]), [['Da conta', 'conta']])
  assert.equal((await entrarComSenha(p.email, p.senha)).status, 401)
  await mf.unsafeEvictDurableObject('prisma-fluxos', 'SessaoFluxos', { name: outra.cookie.split('=')[1].split('.')[0] })
  assert.equal((await chamar('sessao', outra.cookie)).corpo.conta, null)
})

test('Google liga uma conta confirmada, cria conta nova e recusa outro Google no mesmo e-mail', async () => {
  const p = await cadastrar()
  await db.prepare('UPDATE contas SET email_confirmado = 1 WHERE email = ?').bind(p.email).run()
  const antes = await conta(p.email)
  const g = { sub: 'id-confirmada-' + numero, name: 'G', email: p.email, email_verified: true }
  await entrar(await iniciar(), g, { nome: p.nome, email: p.email })
  const depois = await conta(p.email)
  assert.equal(depois.senha, antes.senha)
  assert.equal(depois.geracao, antes.geracao)
  assert.equal((await entrarComSenha(p.email, p.senha)).corpo.googleNaConta, true)
  const intruso = await iniciar()
  const r = await viaGoogle(intruso, { ...g, sub: 'id-intruso' })
  assert.equal(r.destino, '/?google=outra#/um')
  assert.equal(r.cookie, undefined)
  assert.equal((await chamar('sessao', intruso)).corpo.conta, null)
  const nova = perfil('caio')
  await entrar(await iniciar(), nova)
  const linha = await conta(nova.email)
  assert.deepEqual([linha.email_confirmado, linha.senha, linha.google_sub], [1, null, nova.sub])
})

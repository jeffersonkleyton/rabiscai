import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { simular } from './ambiente.mjs'
import { cliente } from './cliente.mjs'
import { provedor } from './google-simulado.mjs'

const google = provedor()
const legado = { google_sub: 'id-legado', nome: 'Lia', email_verificado: 'Lia@Example.test', primeiro_acesso_em: '2026-12-01T10:00:00.000Z', ultimo_acesso_em: '2026-12-02T10:00:00.000Z' }
const { mf, db, registros } = await simular(google.handler, db => db.prepare(`INSERT INTO usuarios (google_sub, nome, email_verificado, primeiro_acesso_em, ultimo_acesso_em)
  VALUES (?, ?, ?, ?, ?)`).bind(...Object.values(legado)).run())
after(() => mf.dispose())
const { chamar, iniciar, perfil, viaGoogle, entrar, caixa } = cliente(mf, google)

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

const esqueci = async email => chamar('conta/esqueci', await iniciar(), { email })
async function cartas(quantas) {
  for (let i = 0; i < 50; i++) {
    const lidas = await caixa()
    if (lidas.length >= quantas) return lidas
    await new Promise(r => setTimeout(r, 20))
  }
  return []
}
const tokenDe = carta => /#redefinir=([\w-]{43})/.exec(carta.text)[1]

test('Esqueci a senha responde igual para qualquer e-mail e envia um link de uso único', async () => {
  const p = await cadastrar()
  await caixa()
  const respostas = [await esqueci(p.email), await esqueci('ninguem@example.test'), await esqueci('nem é e-mail')]
  assert.deepEqual(respostas.map(r => [r.status, r.corpo]), [[202, ''], [202, ''], [202, '']])
  const [carta, ...resto] = await cartas(1)
  assert.equal(resto.length, 0)
  assert.equal(carta.to, p.email)
  assert.deepEqual(carta.from, { email: 'nao-responda@example.test', name: 'Rabiscaí' })
  assert.match(carta.text, /https:\/\/fluxos\.prismapps\.com\.br\/#redefinir=[\w-]{43}/)
  assert.match(carta.html, /href="https:\/\/fluxos\.prismapps\.com\.br\/#redefinir=/)
  assert.match(carta.text, /1 hora/)
  const token = tokenDe(carta)
  const linha = await conta(p.email)
  assert.notEqual(linha.redefinicao, token)
  assert.ok(linha.redefinicao_expira > Date.now() + 59 * 60_000 && linha.redefinicao_expira <= Date.now() + 60 * 60_000)

  assert.equal((await esqueci(p.email)).status, 202)
  assert.deepEqual(await cartas(1), [])
  assert.equal((await conta(p.email)).redefinicao, linha.redefinicao)

  const outra = (await entrarComSenha(p.email, p.senha)).cookie
  const curta = await chamar('conta/redefinir', await iniciar(), { token, senha: 'curta' })
  assert.equal(curta.status, 400)
  const r = await chamar('conta/redefinir', await iniciar(), { token, senha: 'senha nova 123' })
  assert.equal(r.status, 200)
  assert.equal(r.corpo.conta.email, p.email)
  assert.ok(r.cookie)
  const depois = await conta(p.email)
  assert.deepEqual([depois.redefinicao, depois.redefinicao_expira, depois.email_confirmado, depois.geracao],
    [null, null, 1, linha.geracao + 1])
  const repetido = await chamar('conta/redefinir', await iniciar(), { token, senha: 'outra senha 456' })
  assert.deepEqual([repetido.status, repetido.corpo.erro], [400, 'Este link expirou ou já foi usado.'])
  assert.equal((await entrarComSenha(p.email, p.senha)).status, 401)
  assert.equal((await entrarComSenha(p.email, 'senha nova 123')).status, 200)
  assert.equal((await chamar('sessao', r.cookie)).corpo.conta.email, p.email)
  for (const antiga of [outra, p.cookie]) {
    await mf.unsafeEvictDurableObject('prisma-fluxos', 'SessaoFluxos', { name: antiga.split('=')[1].split('.')[0] })
    assert.equal((await chamar('sessao', antiga)).corpo.conta, null)
  }
  assert.equal((await chamar('sessao', r.cookie)).corpo.conta.email, p.email)
})

test('O link expira em uma hora e a redefinição desfaz o bloqueio', async () => {
  const p = await cadastrar()
  await caixa()
  for (let i = 0; i < 5; i++) await entrarComSenha(p.email, 'errada')
  assert.equal((await esqueci(p.email)).status, 202)
  const token = tokenDe((await cartas(1))[0])
  await db.prepare('UPDATE contas SET redefinicao_expira = ? WHERE email = ?').bind(Date.now() - 1, p.email).run()
  const vencido = await chamar('conta/redefinir', await iniciar(), { token, senha: 'senha nova 123' })
  assert.deepEqual([vencido.status, vencido.corpo.erro], [400, 'Este link expirou ou já foi usado.'])
  await db.prepare('UPDATE contas SET redefinicao_enviada_em = ? WHERE email = ?').bind(Date.now() - 5 * 60_000 - 1, p.email).run()
  assert.equal((await esqueci(p.email)).status, 202)
  const novo = tokenDe((await cartas(1))[0])
  assert.notEqual(novo, token)
  assert.equal((await chamar('conta/redefinir', await iniciar(), { token: novo, senha: 'senha nova 123' })).status, 200)
  assert.equal((await entrarComSenha(p.email, 'senha nova 123')).status, 200)
})

test('Falha no envio não muda a resposta e o registro não tem dados pessoais', async () => {
  const p = await cadastrar()
  await caixa(true)
  const inicio = registros.length
  assert.equal((await esqueci(p.email)).status, 202)
  for (let i = 0; i < 50 && !registros.slice(inicio).some(r => r.message.includes('email_falhou')); i++) await new Promise(r => setTimeout(r, 20))
  await caixa(false)
  assert.deepEqual(registros.slice(inicio).map(r => r.message), ['{"evento":"email_falhou","codigo":"E_DELIVERY_FAILED"}'])
  assert.ok((await conta(p.email)).redefinicao)
  assert.ok(!registros.some(r => /@example\.test|redefinir=|senha forte/.test(r.message)), JSON.stringify(registros))
})

test('O limite por IP vale para cadastro, login e recuperação', async () => {
  const mesmoIp = { 'cf-connecting-ip': '203.0.113.7' }
  const p = pessoa()
  const respostas = []
  for (let i = 0; i < 12; i++) {
    const rota = ['conta/entrar', 'conta/esqueci', 'conta/cadastrar'][i % 3]
    respostas.push((await chamar(rota, await iniciar(), p, mesmoIp)).status)
  }
  assert.ok(respostas.slice(0, 10).every(s => s !== 429), respostas.join())
  assert.deepEqual(respostas.slice(10), [429, 429])
  const r = await chamar('conta/entrar', await iniciar(), p, mesmoIp)
  assert.equal(r.corpo.erro, 'Muitas tentativas. Espere um minuto e tente de novo.')
  assert.equal((await chamar('conta/entrar', await iniciar(), { email: p.email, senha: p.senha })).status, 200)
  assert.equal((await chamar('conta/sair', await iniciar(), {}, mesmoIp)).status, 204)
})

test('Rajadas simultâneas de senhas erradas em sessões diferentes terminam com a conta bloqueada', async () => {
  for (const tamanho of [6, 9]) {
    const p = await cadastrar()
    const sessoes = await Promise.all(Array.from({ length: tamanho }, () => iniciar()))
    const respostas = await Promise.all(sessoes.map((s, i) => entrarComSenha(p.email, 'errada ' + i, s)))
    assert.deepEqual(respostas.map(r => r.status), Array(tamanho).fill(401))
    assert.ok((await conta(p.email)).bloqueio_ate > Date.now(), `rajada de ${tamanho} terminou sem bloqueio`)
    const certa = await entrarComSenha(p.email, p.senha)
    assert.deepEqual([certa.status, certa.corpo.erro, certa.cookie], [401, 'E-mail ou senha incorretos.', undefined])
  }
})

test('No IPv6 o limite por IP vale para a rede /64 inteira', async () => {
  const de = async ip => chamar('conta/esqueci', await iniciar(), { email: 'ninguem@example.test' }, { 'cf-connecting-ip': ip })
  const status = []
  for (let i = 1; i <= 10; i++) status.push((await de('2001:db8:7:a::' + i.toString(16))).status)
  assert.ok(status.every(s => s !== 429), status.join())
  assert.equal((await de('2001:0db8:0007:000a:ffff:ffff:ffff:ffff')).status, 429)
  assert.equal((await de('2001:db8:7:b::1')).status, 202)
})

const LINK_INVALIDO = 'Este link expirou ou já foi usado.'
const OUTRA_CONTA = 'Este link é de outra conta. Saia da conta atual e abra o link de novo.'

test('Link de redefinição de outra conta é recusado e continua valendo depois de sair', async () => {
  const a = await cadastrar(), b = await cadastrar()
  await caixa()
  assert.equal((await esqueci(b.email)).status, 202)
  const token = tokenDe((await cartas(1))[0])
  const recusado = await chamar('conta/redefinir', a.cookie, { token, senha: 'senha nova 123' })
  assert.deepEqual([recusado.status, recusado.corpo.erro, recusado.cookie], [409, OUTRA_CONTA, undefined])
  assert.equal((await chamar('sessao', a.cookie)).corpo.conta.email, a.email)
  assert.ok((await conta(b.email)).redefinicao)
  const saiu = (await chamar('conta/sair', a.cookie, {})).cookie
  const r = await chamar('conta/redefinir', saiu, { token, senha: 'senha nova 123' })
  assert.equal(r.status, 200)
  assert.equal(r.corpo.conta.email, b.email)
})

test('A tela de nova senha sabe de qual e-mail é o link sem gastá-lo', async () => {
  const p = await cadastrar()
  await caixa()
  await esqueci(p.email)
  const token = tokenDe((await cartas(1))[0])
  const r = await chamar('conta/link', await iniciar(), { token })
  assert.deepEqual([r.status, r.corpo], [200, { email: p.email }])
  assert.equal((await chamar('conta/link', p.cookie, { token })).corpo.email, p.email)
  assert.ok((await conta(p.email)).redefinicao)
  for (const ruim of ['A'.repeat(43), 'curto', 42, undefined]) {
    const l = await chamar('conta/link', await iniciar(), { token: ruim })
    assert.deepEqual([l.status, l.corpo.erro], [400, LINK_INVALIDO], String(ruim))
  }
  const naUrl = await chamar('conta/link?token=' + token, await iniciar(), {})
  assert.deepEqual([naUrl.status, naUrl.corpo.erro], [400, LINK_INVALIDO])
  const limite = { 'cf-connecting-ip': '198.51.100.40' }
  const status = []
  for (let i = 0; i < 11; i++) status.push((await chamar('conta/link', await iniciar(), { token }, limite)).status)
  assert.deepEqual(status.slice(-1), [429])
  await db.prepare('UPDATE contas SET redefinicao_expira = ? WHERE email = ?').bind(Date.now() - 1, p.email).run()
  const vencido = await chamar('conta/link', await iniciar(), { token })
  assert.deepEqual([vencido.status, vencido.corpo.erro], [400, LINK_INVALIDO])
})

test('O e-mail de redefinição não leva o nome da conta', async () => {
  const p = await cadastrar({ ...pessoa(), nome: 'Prêmio <b>liberado</b> em https://golpe.example.test' })
  await caixa()
  await esqueci(p.email)
  const [carta] = await cartas(1)
  for (const parte of ['Prêmio', 'liberado', 'golpe.example.test']) {
    assert.ok(![carta.subject, carta.text, carta.html].some(t => t.includes(parte)), parte)
  }
  assert.match(carta.text, /#redefinir=[\w-]{43}/)
})

test('Se o Drive falha no login com Google, a conta fica como estava', async () => {
  const p = await cadastrar()
  const antes = await conta(p.email)
  const g = { sub: 'id-drive-' + p.email, name: 'G', email: p.email, email_verified: true }
  const r = await viaGoogle(await iniciar(), { ...g, driveFora: true })
  assert.deepEqual([r.destino, r.cookie], ['/?google=falhou#/um', undefined])
  assert.deepEqual(await conta(p.email), antes)
  await entrar(await iniciar(), g, { nome: p.nome, email: p.email }, 'senha')
})

test('Uma corrida no login com Google pede para entrar de novo', async () => {
  const g = perfil('corrida')
  await db.prepare(`CREATE TRIGGER corrida BEFORE INSERT ON contas WHEN NEW.email = '${g.email}' BEGIN SELECT RAISE(IGNORE); END`).run()
  try {
    const r = await viaGoogle(await iniciar(), g)
    assert.deepEqual([r.destino, r.cookie], ['/?google=repetir#/um', undefined])
  } finally {
    await db.prepare('DROP TRIGGER corrida').run()
  }
  await entrar(await iniciar(), g)
})

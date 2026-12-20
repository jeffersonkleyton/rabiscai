import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { simular, site } from './ambiente.mjs'
import { provedor, escopo } from './google-simulado.mjs'

const google = provedor()
const { mf, db } = await simular(google.handler)
after(() => mf.dispose())

async function chamar(path, cookie, dados, extras = {}, method = dados ? 'POST' : 'GET') {
  const mcp = !!extras.authorization
  const r = await mf.dispatchFetch(site + '/api/' + path, {
    method, redirect: 'manual', headers: {
      'x-origem': mcp ? 'mcp' : 'tela-teste', ...(cookie && { cookie }),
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
const perfil = nome => ({ sub: 'id-' + nome, name: nome, email: nome + '@example.test', email_verified: true })
async function entrar(cookie, pessoa) {
  const code = crypto.randomUUID()
  google.perfis.set(code, pessoa)
  const { state, desafio } = await autorizar(cookie)
  const r = await voltar(cookie, state, code)
  assert.equal(r.status, 303)
  assert.equal(r.destino, '/?google=ok#/um')
  assert.equal(google.verificadores.get(code), desafio)
  assert.ok(r.cookie && r.cookie !== cookie)
  assert.equal((await chamar('biblioteca', cookie)).status, 401)
  const s = (await chamar('sessao', r.cookie)).corpo
  assert.deepEqual(s.conta, { nome: pessoa.name, email: pessoa.email })
  assert.equal(s.pastaDrive, 'https://drive.google.com/drive/folders/' + pessoa.sub)
  return r.cookie
}

test('Restringe origem, métodos e acesso aos recursos exclusivos do Mac', async () => {
  const cookie = await iniciar()
  for (const path of ['ia', 'google/configurar', 'painel']) assert.equal((await chamar(path, cookie, {})).status, 404)
  assert.equal((await chamar('quadros/id/operacoes', cookie, {})).status, 403)
  assert.equal((await chamar('quadros/id/blocos', cookie, {})).status, 403)
  assert.equal((await chamar('quadros', cookie, {}, { origin: 'https://outro.example.test' })).status, 403)
  assert.equal((await chamar('quadros', cookie, {}, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await chamar('biblioteca', cookie, null, { 'x-fluxos-sessao': 'local' })).status, 403)
  assert.equal((await chamar('biblioteca', cookie, null, { 'x-origem': 'mcp' })).status, 403)
  assert.equal((await chamar('biblioteca', cookie, null, { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await chamar('biblioteca')).status, 401)
  assert.equal((await chamar('mcp', cookie, {})).status, 404)
  assert.equal((await mf.dispatchFetch('https://example.test/healthz')).status, 403)
})

test('Rascunhos privados, blocos grandes, descarte e revisão por edição', async () => {
  const a = await iniciar(), b = await iniciar()
  const p = await chamar('pastas', a, { nome: 'Produto' })
  assert.equal(p.status, 201)
  const nodes = Array.from({ length: 45 }, (_, i) => ({ id: String(i), type: 'forma',
    position: { x: i * 180, y: 0 }, width: 160, height: 50, data: { texto: 'ç'.repeat(15000), forma: 'nota', cor: 'rosa' } }))
  const q = await chamar('quadros', a, { documento: { nome: 'Onboarding', nodes, edges: [], armazenamento: 'drive' }, pastaId: p.corpo.id })
  assert.equal(q.status, 201)
  assert.equal(q.corpo.armazenamento, 'temporario')
  const path = 'quadros/' + q.corpo.id
  assert.deepEqual((await chamar(path, a)).corpo.nodes, nodes)
  assert.equal((await chamar(path, b)).status, 404)
  assert.equal((await chamar(path, b, null, {}, 'DELETE')).status, 404)
  assert.deepEqual((await chamar('biblioteca', b)).corpo, { pastas: [], quadros: [] })
  assert.equal((await chamar('pastas/' + p.corpo.id, a, null, {}, 'DELETE')).status, 409)
  const salvar = nome => chamar(path, a, { ...q.corpo, nodes: [], nome }, {}, 'PUT')
  const resultados = await Promise.all([salvar('Atualizado'), salvar('Outra aba')])
  assert.deepEqual(resultados.map(r => r.status).sort(), [200, 409])
  assert.equal((await chamar(path, a)).corpo.nodes.length, 0)
  assert.equal((await chamar(path, a, null, {}, 'DELETE')).status, 204)
  assert.equal((await chamar('pastas/' + p.corpo.id, a, null, {}, 'DELETE')).status, 204)
})

test('OAuth de uso único exige a mesma sessão, e-mail verificado e acesso drive.file', async () => {
  const a = await iniciar(), b = await iniciar()
  const { state } = await autorizar(a)
  google.perfis.set('falso', { ...perfil('invalido'), email_verified: false })
  assert.equal((await voltar(b, state, 'falso')).destino, '/?google=expirou')
  assert.equal((await voltar(a, state, 'falso')).destino, '/?google=falhou#/um')
  assert.equal((await voltar(a, state, 'falso')).destino, '/?google=expirou')
  google.perfis.set('parcial', { ...perfil('invalido'), scope: 'openid email profile' })
  const incompleto = await autorizar(a, 'https://example.test')
  assert.equal((await voltar(a, incompleto.state, 'parcial')).destino, '/?google=permissao')
  assert.equal((await chamar('sessao', a)).corpo.conta, null)
  assert.equal(await db.prepare('SELECT count(*) FROM usuarios').first('count(*)'), 0)
})

test('D1 mantém um cadastro por sub, preserva a primeira data e atualiza o perfil no novo login', async () => {
  const ana = perfil('ana')
  const a = await iniciar()
  const q = (await chamar('quadros', a, { nome: 'Antes do login' })).corpo
  const c = await entrar(a, ana)
  assert.equal((await voltar(a, 'antigo', 'expirado')).destino, '/?google=expirou')
  const ler = () => db.prepare('SELECT * FROM usuarios WHERE google_sub = ?').bind(ana.sub).first()
  const primeiro = await ler()
  assert.equal(primeiro.email_verificado, ana.email)
  assert.equal(primeiro.nome, ana.name)
  assert.equal(primeiro.primeiro_acesso_em, primeiro.ultimo_acesso_em)
  assert.ok(Number.isFinite(Date.parse(primeiro.primeiro_acesso_em)))
  const sair = await chamar('google/sair', c, {})
  assert.equal(sair.status, 204)
  assert.equal((await chamar('biblioteca', c)).status, 401)
  assert.equal((await chamar('sessao', sair.cookie)).corpo.conta, null)
  assert.equal((await chamar('quadros/' + q.id, sair.cookie)).status, 200)
  assert.deepEqual(await ler(), primeiro)
  await entrar(sair.cookie, { ...ana, name: 'Ana Almeida', email: 'novo@example.test' })
  const segundo = await ler()
  assert.equal(segundo.nome, 'Ana Almeida')
  assert.equal(segundo.email_verificado, 'novo@example.test')
  assert.equal(segundo.primeiro_acesso_em, primeiro.primeiro_acesso_em)
  assert.ok(segundo.ultimo_acesso_em > primeiro.ultimo_acesso_em)
  assert.equal(await db.prepare('SELECT count(*) FROM usuarios').first('count(*)'), 1)
})

test('Converte rascunho para o Drive autorizado e separa arquivos de contas distintas', async () => {
  const a = await iniciar()
  const r = (await chamar('quadros', a, { nome: 'Projeto' })).corpo
  const c = await entrar(a, perfil('bia'))
  const d = await entrar(await iniciar(), perfil('dani'))
  const pasta = (await chamar('pastas', c, { nome: 'Produto' })).corpo
  const mover = await chamar('quadros/' + r.id + '/mover', c, { destino: 'drive', pastaId: pasta.id })
  assert.equal(mover.status, 200)
  assert.equal(mover.corpo.armazenamento, 'drive')
  assert.equal(mover.corpo.pastaId, pasta.id)
  assert.notEqual(mover.corpo.id, r.id)
  const path = 'quadros/' + mover.corpo.id
  assert.equal((await chamar('quadros/' + r.id, c)).status, 404)
  assert.equal((await chamar(path, d)).status, 404)
  assert.deepEqual((await chamar('biblioteca', d)).corpo, { pastas: [], quadros: [] })
  const q = (await chamar(path, c)).corpo
  assert.equal(q.nome, 'Projeto')
  assert.equal((await chamar(path, c, { ...q, nome: 'Publicado' }, {}, 'PUT')).status, 200)
  assert.equal((await chamar(path, c)).corpo.nome, 'Publicado')
  assert.equal((await chamar(path, c, q, {}, 'PUT')).status, 409)
  assert.equal((await chamar(path, c, null, {}, 'DELETE')).status, 204)
  assert.equal((await chamar('pastas/' + pasta.id, c, null, {}, 'DELETE')).status, 204)
  assert.deepEqual((await chamar('biblioteca', c)).corpo, { pastas: [], quadros: [] })
})

test('Abrir do computador preserva ícones em rascunho mesmo com Drive conectado', async () => {
  const c = await entrar(await iniciar(), perfil('arquivos'))
  const nodes = ['people', 'swarm', 'computers', 'simple-icons:openai'].map((icone, i) => ({
    id: String(i), position: { x: i * 120, y: 0 }, width: 80, height: 80, type: 'forma',
    data: { forma: 'texto', texto: '', cor: 'azul', icone },
  }))
  const documento = { nome: 'Fluxo do computador', nodes, edges: [], armazenamento: 'drive', id: 'original' }
  const importar = () => chamar('quadros', c, { documento, abrir: false, temporario: true })
  const novo = await importar()
  assert.equal(novo.status, 201)
  assert.equal(novo.corpo.armazenamento, 'temporario')
  assert.notEqual(novo.corpo.id, documento.id)
  assert.deepEqual(novo.corpo.nodes, nodes)
  const publicar = await chamar('quadros/' + novo.corpo.id + '/mover', c, { destino: 'drive' })
  assert.equal(publicar.corpo.armazenamento, 'drive')
  assert.deepEqual((await chamar('quadros/' + publicar.corpo.id, c)).corpo.nodes, nodes)
  nodes[0].data.icone = '<svg />'
  assert.equal((await importar()).status, 400)
  assert.equal((await chamar('biblioteca', c)).corpo.quadros.length, 1)
})

test('MCP publica pelo WebSocket após salvar, permite rotação e bloqueia revogação indevida', { timeout: 10000 }, async () => {
  const c = await entrar(await iniciar(), perfil('elisa'))
  const r = await mf.dispatchFetch(site + '/api/eventos', { headers: { Upgrade: 'websocket', Origin: site, cookie: c } })
  assert.equal(r.status, 101)
  const ws = r.webSocket
  ws.accept()
  try {
    const chave = async () => {
      const { corpo } = await chamar('mcp', c, {})
      assert.ok(corpo.expira > Date.now() && corpo.expira <= Date.now() + 3_601_000)
      return { authorization: 'Bearer ' + corpo.token }
    }
    const token = await chave()
    assert.equal((await chamar('mcp', '', null, token, 'DELETE')).status, 403)
    assert.equal((await chamar('sessao', '', null, token)).status, 403)
    assert.equal((await chamar('aberto', c, null, token)).status, 401)
    const q = (await chamar('quadros', '', { nome: 'Quadro MCP' }, token)).corpo
    assert.equal(q.armazenamento, 'drive')
    const path = 'quadros/' + q.id
    assert.equal((await chamar(path, '', null, token, 'DELETE')).status, 403)
    const evento = new Promise(resolve => ws.addEventListener('message', e => {
      const msg = JSON.parse(e.data)
      if (msg.tipo === 'operacoes') resolve(msg)
    }))
    const ops = [{ tipo: 'criar_forma', id: 'inicio', texto: 'Início', icone: 'people' },
      { tipo: 'criar_forma', id: 'fim', ligar_de: 'inicio', texto: 'Fim' }, { tipo: 'organizar' }]
    const alterar = await chamar(path + '/operacoes', '', { operacoes: ops }, token)
    assert.equal(alterar.status, 200)
    const msg = await evento
    assert.equal(msg.quadroId, q.id)
    assert.equal(msg.operacoes[0].icone, 'people')
    assert.equal(msg.versao, alterar.corpo.quadro.versao)
    assert.equal((await chamar(path, c)).corpo.edges.length, 1)
    const nova = await chave()
    assert.equal((await chamar('quadros', '', null, token)).status, 401)
    assert.equal((await chamar('quadros', '', null, nova)).status, 200)
    assert.equal((await chamar('mcp', c, null, {}, 'DELETE')).status, 204)
    assert.equal((await chamar('quadros', '', null, nova)).status, 401)
    const final = await chave()
    await chamar('google/sair', c, {})
    assert.equal((await chamar('quadros', '', null, final)).status, 401)
  } finally { ws.close() }
})

test('As quinze ferramentas do conector MCP funcionam com a sessão web autorizada', { timeout: 15000 }, async () => {
  const { createServer } = await import('node:http')
  const { once } = await import('node:events')
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
  const cookie = await entrar(await iniciar(), perfil('fernanda'))
  const { token } = (await chamar('mcp', cookie, {})).corpo
  const ponte = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer ' + token) { res.writeHead(401).end(); return }
    let body = ''
    for await (const parte of req) body += parte
    const r = await mf.dispatchFetch(site + req.url, {
      method: req.method, headers: { 'content-type': 'application/json',
        authorization: req.headers.authorization, 'x-origem': req.headers['x-origem'] },
      body: body || undefined,
    })
    res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(await r.text())
  })
  ponte.listen(0, '127.0.0.1')
  await once(ponte, 'listening')
  const cliente = new Client({ name: 'teste-fluxos', version: '1' })
  const rodar = async (name, args = {}) => {
    const r = await cliente.callTool({ name, arguments: args })
    assert.ok(!r.isError, r.content[0].text)
    return r.content[0].text
  }
  try {
    await cliente.connect(new StdioClientTransport({
      command: process.execPath, args: ['--import', './testes/mcp-ponte.mjs', '../mcp/servidor.mjs'],
      env: { PONTE_FLUXOS: 'http://127.0.0.1:' + ponte.address().port, FLUXOS_URL: site, FLUXOS_MCP_TOKEN: token },
    }))
    assert.equal((await cliente.listTools()).tools.length, 15)
    const busca = JSON.parse(await rodar('buscar_icones', { termo: 'enxame', limite: 2 }))
    assert.equal(busca.icones[0].id, 'swarm')
    assert.equal(busca.icones.length, 2)
    const pasta = JSON.parse(await rodar('criar_pasta', { nome: 'Projetos' }))
    assert.equal(JSON.parse(await rodar('listar_pastas'))[0].id, pasta.id)
    const criado = await rodar('criar_quadro', { nome: 'Onboarding', pasta_id: pasta.id })
    const quadro_id = /Quadro criado: ([a-z0-9-]+)/.exec(criado)[1]
    assert.match(await rodar('listar_quadros'), /Onboarding.*drive.*aberto/)
    await rodar('montar_fluxo', { quadro_id, passos: [{ id: 'a', texto: 'Entrar', icone: 'people' }, { id: 'b', texto: 'Acessar', icone: 'computers' }],
      ligacoes: [{ de: 'a', para: 'b' }] })
    await rodar('aplicar', { quadro_id, operacoes: [{ tipo: 'editar_forma', id: 'b', texto: 'Acesso liberado', icone: 'swarm' }] })
    await rodar('organizar', { quadro_id, direcao: 'direita' })
    await rodar('mover_quadro', { quadro_id })
    assert.match(await rodar('mostrar_quadro', { quadro_id }), /Onboarding/)
    assert.match(await rodar('ler_quadro'), /Acesso liberado/)
    const q = (await chamar('quadros/' + quadro_id, cookie)).corpo
    assert.ok(q.nodes[0].position.x < q.nodes[1].position.x)
    assert.equal(q.pastaId, undefined)
    assert.deepEqual(q.nodes.map(n => n.data.icone), ['people', 'swarm'])
    assert.match(await rodar('ler_quadro'), /swarm/)
    await rodar('aplicar', { quadro_id, operacoes: [{ tipo: 'editar_forma', id: 'b', icone: null }] })
    assert.doesNotMatch(await rodar('ler_quadro'), /swarm/)
    const recusa = await cliente.callTool({ name: 'montar_mapa', arguments: { quadro_id, centro: 'X', ramos: [{ texto: 'y' }] } })
    assert.match(recusa.content[0].text, /já tem um fluxograma/)
    const mapaId = /quadro ([a-z0-9-]+)/.exec(await rodar('montar_mapa', { centro: 'Curso', ramos: [{ texto: 'Aulas', filhos: [{ texto: 'Vídeo' }] }, { texto: 'Alunos' }] }))[1]
    const mapa = (await chamar('quadros/' + mapaId, cookie)).corpo
    assert.equal(mapa.tipo, 'mapa')
    assert.deepEqual(mapa.nodes.map(n => n.data.cor), ['branco', 'azul', 'azul', 'verde'])
    assert.match(await rodar('listar_quadros'), /Curso \| mapa mental \| drive/)

    // Documento: o agente escreve Markdown, a tela recebe blocos, e a revisão protege a edição.
    const docId = /Documento criado: ([a-z0-9-]+)/.exec(await rodar('criar_documento', {
      nome: 'Ata', markdown: '## Decisões\n\n- [x] Lançar na sexta\n- [ ] Gravar aula 2\n\n| Aula | Status |\n| --- | --- |\n| 1 | pronta |' }))[1]
    const doc = (await chamar('quadros/' + docId, cookie)).corpo
    assert.equal(doc.tipo, 'doc')
    assert.deepEqual(doc.nodes, [])
    assert.deepEqual(doc.blocos.map(b => b.type), ['heading', 'checkListItem', 'checkListItem', 'table'])
    assert.match(await rodar('listar_quadros'), /Ata \| documento \| drive/)
    const lido = await rodar('ler_documento', { quadro_id: docId })
    assert.match(lido, /## Decisões\n\n- \[x\] Lançar na sexta\n- \[ \] Gravar aula 2/)
    const revisao = /revisão (\S+)/.exec(lido)[1]
    await rodar('editar_documento', { quadro_id: docId, markdown: 'Próxima reunião na segunda.', modo: 'acrescentar' })
    const velho = await cliente.callTool({ name: 'editar_documento', arguments: { quadro_id: docId, markdown: '# Outro', modo: 'substituir', revisao } })
    assert.equal(velho.isError, true)
    assert.match(velho.content[0].text, /ler_documento/)
    const recusaDoc = await cliente.callTool({ name: 'ler_quadro', arguments: { quadro_id: docId } })
    assert.match(recusaDoc.content[0].text, /é um documento/)
    const salvo = (await chamar('quadros/' + docId, cookie)).corpo
    assert.equal(salvo.blocos.at(-1).content[0].text, 'Próxima reunião na segunda.')
    // A tela salva blocos pelo PUT normal e lê de volta igual; um fluxograma não aceita blocos.
    const blocos = [...salvo.blocos, { id: 'novo', type: 'quote', props: { textColor: 'purple' }, content: [{ type: 'text', text: 'Citação', styles: { bold: true } }], children: [] }]
    assert.equal((await chamar('quadros/' + docId, cookie, { ...salvo, blocos }, {}, 'PUT')).status, 200)
    assert.deepEqual((await chamar('quadros/' + docId, cookie)).corpo.blocos.at(-1), blocos.at(-1))
    const atual = (await chamar('quadros/' + docId, cookie)).corpo
    assert.equal((await chamar('quadros/' + docId, cookie, { ...atual, blocos: [{ type: 'script' }] }, {}, 'PUT')).status, 400)
    const fluxoAtual = (await chamar('quadros/' + quadro_id, cookie)).corpo
    assert.equal((await chamar('quadros/' + quadro_id, cookie, { ...fluxoAtual, blocos }, {}, 'PUT')).status, 400)
    await chamar('mcp', cookie, null, {}, 'DELETE')
    const recusado = await cliente.callTool({ name: 'listar_quadros', arguments: {} })
    assert.equal(recusado.isError, true)
    assert.match(recusado.content[0].text, /expirada/)
  } finally {
    await cliente.close()
    ponte.closeAllConnections()
    ponte.close()
  }
})

test('A hibernação recupera a sessão e o Drive sem depender da memória do processo', async () => {
  const a = await iniciar()
  const rascunho = (await chamar('quadros', a, { nome: 'Rascunho privado' })).corpo
  const c = await entrar(a, perfil('gabriela'))
  const drive = (await chamar('quadros', c, { nome: 'Arquivo no Drive' })).corpo
  const mcp = (await chamar('mcp', c, {})).corpo
  const name = c.split('=')[1].split('.')[0]
  await mf.unsafeEvictDurableObject('prisma-fluxos', 'SessaoFluxos', { name, webSockets: 'hibernate' })
  const dados = (await chamar('sessao', c)).corpo
  assert.deepEqual(dados.conta, { nome: 'gabriela', email: 'gabriela@example.test' })
  assert.equal(dados.mcpExpira, mcp.expira)
  assert.equal((await chamar('quadros/' + rascunho.id, c)).corpo.nome, rascunho.nome)
  const reencontrado = await chamar('quadros/' + drive.id, '', null, { authorization: 'Bearer ' + mcp.token })
  assert.equal(reencontrado.corpo.nome, drive.nome)
  assert.equal(reencontrado.corpo.armazenamento, 'drive')
})

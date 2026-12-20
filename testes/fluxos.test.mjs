import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Espaco } from '../servidor/espaco.ts'
import { validar } from '../servidor/dados.ts'
import { conectorTucano } from '../mcp/tucano.mjs'
import { salvarComRevisao } from '../src/revisao.ts'
import { aplicar, normalizar } from '../src/operacoes.ts'
import { documento } from '../src/tipos.ts'

const vazio = { nome: 'Pedido de exemplo', nodes: [], edges: [] }
const operacoes = [
  { tipo: 'criar_forma', id: 'inicio', texto: 'Receber pedido', forma: 'pilula' },
  { tipo: 'criar_forma', id: 'fim', texto: 'Enviar', ligar_de: 'inicio' },
  { tipo: 'organizar' },
]
const desenho = aplicar(vazio, normalizar(vazio, operacoes))
const q = { ...desenho, id: 'pedido', versao: '5', armazenamento: 'drive', atualizadoEm: '2026-12-19T12:00:00Z' }
const base = { nome: q.nome, nomeNoDrive: q.nome, serial: JSON.stringify({ nodes: q.nodes, edges: q.edges }) }
const conflito = Object.assign(Error('Conflito'), { status: 409 })

test('Drive pode mudar a versão sem mudar o desenho. Repetir só com a versão relida', async () => {
  const tentativas = []
  const api = {
    abrir: async () => ({ ...q, versao: '6', nodes: q.nodes.map(n => ({ ...n, selected: true })) }),
    salvar: async envio => {
      tentativas.push(envio.versao)
      if (envio.versao === '5') throw conflito
      return { ...envio, versao: '7' }
    },
  }
  const salvo = await salvarComRevisao(api, { ...q, nome: 'Despacho' }, base, false)
  assert.deepEqual(tentativas, ['5', '6'])
  assert.equal(salvo.nome, 'Despacho')
  assert.equal(salvo.versao, '7')
})

test('Mudanças remotas de título, etapas ou setas preservam a edição concorrente', async () => {
  for (const mudanca of [
    { nome: 'Mudança de título' },
    { nodes: q.nodes.map(n => ({ ...n, position: { x: n.position.x + 30, y: n.position.y } })) },
    { nodes: q.nodes.map(n => ({ ...n, data: { ...n.data, cor: 'rosa' } })) },
    { edges: q.edges.map(e => ({ ...e, data: { texto: 'Sim' } })) },
    { edges: [] },
  ]) {
    let tentativas = 0
    const api = {
      abrir: async () => ({ ...q, versao: '6', ...mudanca }),
      salvar: async () => { tentativas++; throw conflito },
    }
    await assert.rejects(salvarComRevisao(api, { ...q, nome: 'Minha edição' }, base, false), { status: 409 })
    assert.equal(tentativas, 1)
  }
})

test('Há no máximo uma nova tentativa. Não repetir ao fechar, em memória ou com falha de rede', async () => {
  for (const [documento, saindo, problema, esperado] of [
    [q, false, conflito, 2], [q, true, conflito, 1],
    [{ ...q, armazenamento: 'temporario' }, false, conflito, 1], [q, false, Error('Rede'), 1],
  ]) {
    let tentativas = 0
    const api = {
      abrir: async () => ({ ...q, versao: '6' }),
      salvar: async () => { tentativas++; throw problema },
    }
    await assert.rejects(salvarComRevisao(api, documento, base, saindo), problema)
    assert.equal(tentativas, esperado)
  }
})

test('Rascunhos são isolados e uma versão antiga ou um lote inválido não sobrescrevem nada', async () => {
  const a = new Espaco(), b = new Espaco()
  const p = await a.pasta(undefined, 'Ativação')
  const novo = await a.criar(vazio, false, p.id)
  assert.equal(novo.armazenamento, 'temporario')
  await assert.rejects(b.ler(novo.id), { status: 404 })
  const { quadro } = await a.aplicar(novo.id, operacoes, 'mcp')
  await assert.rejects(a.salvar(novo.id, novo, 'tela'), { status: 409 })
  await assert.rejects(a.aplicar(novo.id, [
    { tipo: 'renomear', nome: 'Não persistir' },
    { tipo: 'ligar', de: 'inicio', para: 'nunca-criado' },
  ], 'mcp'))
  assert.deepEqual(await a.ler(novo.id), quadro)
  await assert.rejects(a.pasta(p.id, null), { status: 409 })
  await a.mover(novo.id)
  await a.pasta(p.id, null)
  await a.apagar(novo.id)
  await assert.rejects(a.ler(novo.id), { status: 404 })
})

test('O JSON importado não define destino nem versão e precisa ter conexões válidas', () => {
  const conteudo = validar({ ...q, pastaId: 'pasta-de-outro', painel: 'privado' })
  assert.deepEqual(Object.keys(conteudo).sort(), ['edges', 'nodes', 'nome'])
  assert(!('versao' in documento(q)))
  assert.throws(() => validar({ ...q, nodes: [] }), { status: 400 })
  assert.throws(() => validar({ ...q, nodes: [...q.nodes, q.nodes[0]] }), { status: 400 })
})

test('Tucano exige a pasta da equipe, persiste sem o painel e reabre com outro conector', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fluxos-teste-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const offline = conectorTucano(dir, async () => false)
  await assert.rejects(offline('/api/quadros'), /pasta da equipe/)
  assert.deepEqual(await readdir(dir), [])
  await writeFile(join(dir, 'tucano.db'), '')
  const post = body => ({ method: 'POST', body: JSON.stringify(body) })
  const pasta = await offline('/api/pastas', post({ nome: 'Pedidos' }))
  const novo = await offline('/api/quadros', post({ nome: 'Primeiro pedido', pastaId: pasta.id }))
  const path = '/api/quadros/' + novo.id
  const resultado = await offline(path + '/operacoes', post({ operacoes }))
  assert.equal(resultado.indisponivel, true)
  const disco = JSON.parse(await readFile(join(dir, 'fluxos', novo.id + '.json'), 'utf8'))
  assert.equal(disco.pastaId, pasta.id)
  assert.equal(disco.nodes.length, 2)
  assert.equal(disco.edges.length, 1)
  const mensagens = []
  const online = conectorTucano(dir, async msg => { mensagens.push(msg); return true })
  assert.deepEqual(await online(path), documento(disco))
  const visto = await online(path + '/mostrar', post({}))
  assert.equal(visto.painel, novo.painel)
  assert.equal(visto.indisponivel, false)
  assert.equal(mensagens.length, 1)
  assert.deepEqual(mensagens[0].quadro, documento(disco))
  assert(!('painel' in mensagens[0].quadro))
  assert(!('pastaId' in mensagens[0].quadro))
  await assert.rejects(online('/api/quadros/..'), /Identificador inválido/)
})

test('Biblioteca completa com IDs únicos, arquivos corretos e traços seguros para o painel', async () => {
  const { todos } = await import('../src/simbolos/indice.ts')
  const { lotes, total } = await import('../src/simbolos/lotes.ts')
  const { arquivoDoIcone } = await import('../src/simbolos/desenho.ts')
  const { iconeValido } = await import('../src/simbolos/validar.ts')
  const { iconeDoPainel } = await import('../servidor/simbolos.ts')
  const ids = new Set()
  for (const [, hash] of lotes) {
    const arq = hash + '.json'
    const lote = JSON.parse(await readFile(new URL('../public/icones/' + arq, import.meta.url)))
    for (const [id, desenho] of Object.entries(lote)) {
      assert.equal(arquivoDoIcone(id), arq)
      assert.ok(iconeValido(id) && !ids.has(id), id)
      ids.add(id)
      for (const [d, largura, fundo] of desenho) {
        assert.match(d, /^M[MLCQZ0-9 .-]+$/)
        assert.ok(Number.isFinite(largura) && [0,1,2].includes(fundo))
      }
    }
  }
  assert.equal(ids.size, total)
  assert.equal([...ids].sort().join(' '), todos)
  for (const id of ['people','swarm','computers','tabler:brand-docker','mdi:kubernetes','simple-icons:openai']) {
    const tracos = iconeDoPainel({width: 72, height: 72, data: {texto: '', forma: 'texto', cor: 'azul', icone: id}})
    assert.ok(tracos.length)
    for (const t of tracos) {
      assert.match(t.d, /^M[MLCQZ0-9 .-]+$/)
      assert.ok(t.d.length < 300000 && Number.isFinite(t.strokeWidth))
      assert.ok(t.fill === '#1f3a6b' || t.stroke === '#1f3a6b')
    }
  }
})

test('A busca bilíngue aceita termos com e sem acento, categorias e marcas', async () => {
  const { buscarIcones } = await import('../src/simbolos/busca.ts')
  for (const [termo, id] of [
    ['people','people'], ['peaple','people'], ['pessoas','people'], ['enxame','swarm'], ['swarm','swarm'],
    ['computers','computers'], ['computadores','computers'], ['robô','bot'], ['robo','bot'],
    ['banco de dados','database'], ['Inteligência artificial','brain-circuit'], ['agentes','swarm'],
  ]) assert.ok(buscarIcones(termo).slice(0, 3).some(i => i.id === id), termo)
  assert.equal(buscarIcones('WhatsApp', 'Marcas', 'Simple Icons')[0].id, 'simple-icons:whatsapp')
  assert.equal(buscarIcones('inexistentexyz').length, 0)
})

test('Ícone solto, edição e animação são compatíveis com os quadros anteriores', async () => {
  const { encenar } = await import('../src/operacoes.ts')
  const { arquivoEditavel } = await import('../src/arquivos.ts')
  const ops = normalizar(vazio, [
    { tipo: 'criar_forma', id: 'equipe', icone: 'people' },
    { tipo: 'criar_forma', id: 'maquina', texto: 'Servidor', icone: 'computer', ligar_de: 'equipe' },
    { tipo: 'editar_forma', id: 'maquina', icone: 'computers' },
    { tipo: 'organizar', direcao: 'direita' },
  ])
  const final = aplicar(vazio, ops)
  assert.deepEqual(final.nodes.map(n => n.data.icone), ['people', 'computers'])
  assert.equal(final.nodes[0].data.forma, 'texto')
  assert.equal(final.nodes[0].width, 72)
  assert.equal(final.nodes[1].data.forma, 'retangulo')
  const animado = encenar(vazio, ops).reduce((q,p) => aplicar(q, p.ops || []), vazio)
  assert.deepEqual(animado.nodes.map(n => n.data), final.nodes.map(n => n.data))
  const mudancas = normalizar(final, [
    { tipo: 'editar_forma', id: 'equipe', icone: 'swarm' },
    { tipo: 'editar_forma', id: 'maquina', icone: null },
  ])
  assert.equal(encenar(final, mudancas).filter(p => p.tipo === 'mudar').length, 2)
  const novo = aplicar(final, mudancas)
  assert.equal(novo.nodes[0].data.icone, 'swarm')
  assert.ok(!('icone' in novo.nodes[1].data))
  assert.equal(novo.nodes[1].data.texto, 'Servidor')
  const json = JSON.parse(await arquivoEditavel({ ...q, ...novo }).text())
  assert.ok(!('versao' in json) && !('armazenamento' in json))
  assert.deepEqual(validar(json).nodes, novo.nodes)
  assert.equal(validar(json).edges.length, 1)
  assert.deepEqual(validar(q).nodes, q.nodes)
  for (const icone of ['javascript:1', '<svg/>', 'https://foo', '../../etc', 'constructor', 'fantasma-inexistente', 12, {}]) {
    assert.throws(() => normalizar(novo, [{ tipo: 'editar_forma', id: 'maquina', icone }]), /Ícone desconhecido/)
    const errado = structuredClone(json)
    errado.nodes[0].data.icone = icone
    assert.throws(() => validar(errado), { status: 400 })
  }
})

test('Uma troca de ícone feita no Drive impede a regravação de outra versão', async () => {
  const outro = { ...q, versao: '6', nodes: q.nodes.map(n => ({...n, data: {...n.data, icone: 'swarm'}})) }
  let tentativas = 0
  await assert.rejects(salvarComRevisao({ abrir: async () => outro, salvar: async () => {
    tentativas++
    throw conflito
  }}, q, base, false), {status: 409})
  assert.equal(tentativas, 1)
})

test('Abrir um arquivo da equipe separa metadados internos do desenho editável', async () => {
  const { prepararImportacao, arquivoEditavel, vinculo } = await import('../src/arquivos.ts')
  const { desenho } = await import('../src/revisao.ts')
  const interno = { ...q, armazenamento: 'Tucano', pastaId: 'equipe', painel: 'referencia-interna', viewport: { x: 12, y: 10, zoom: 1 } }
  const copia = prepararImportacao(interno, 'copia.json')
  assert.equal(copia.interno, true)
  assert.deepEqual(copia.conteudo, validar(interno))
  assert.deepEqual(Object.keys(copia.conteudo).sort(), ['edges', 'nodes', 'nome', 'viewport'])
  const baixado = JSON.parse(await arquivoEditavel(interno).text())
  assert.equal(prepararImportacao(baixado, 'Pedido.fluxos.json').interno, false)
  assert.equal(prepararImportacao(baixado, baixado.id + '.json').interno, true)
  const disco = vinculo({}, { size: 500, lastModified: 10 }, q)
  assert.equal(disco.desenho, desenho({ ...q, nodes: q.nodes.map(n => ({ ...n, selected: true })) }))
  assert.notEqual(disco.desenho, desenho({ ...q, nodes: q.nodes.map(n => ({ ...n, data: { ...n.data, icone: 'people' } })) }))
  for (const invalido of [null, 'texto', {}, { nome: 'x', nodes: [], edges: null }]) {
    assert.throws(() => prepararImportacao(invalido, 'errado.json'), /não é um fluxo/)
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Espaco } from '../servidor/espaco.ts'
import { validar } from '../servidor/dados.ts'
import { conectorTucano } from '../mcp/tucano.mjs'
import { arquivoEditavel, prepararImportacao } from '../src/arquivos.ts'
import { geometriaSeta } from '../src/geometria.ts'
import { MODOS } from '../src/modos.ts'
import { aplicar, arvoreMapa, corDoFilho, montarMapa, normalizar, organizar, organizarMapa, ramoCompleto } from '../src/operacoes.ts'
import { desenharSeta } from '../src/rabisco.ts'
import { documento, resumir } from '../src/tipos.ts'

const vazio = { nome: 'Mapa', nodes: [], edges: [] }
const montar = (centro, ramos, base = vazio) => aplicar(base, normalizar(base, montarMapa(centro, ramos)))
const caixa = n => ({ x: n.position.x, y: n.position.y, w: n.width, h: n.height })
const centroX = n => n.position.x + n.width / 2
const cruzam = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const ramos = [
  { texto: 'Praia', filhos: [{ texto: 'Sol' }, { texto: 'Mar', filhos: [{ texto: 'Onda' }, { texto: 'Prancha de surfe alugada no quiosque' }] }] },
  { texto: 'Montanha', filhos: [{ texto: 'Trilha' }] },
  { texto: 'Cidade com um nome bem comprido para quebrar a linha', filhos: [{ texto: 'Museu' }, { texto: 'Teatro' }, { texto: 'Feira' }] },
  { texto: 'Campo' },
  { texto: 'Ilha', cor: 'verde', filhos: [{ texto: 'Barco' }] },
  { texto: 'Deserto' },
  { texto: 'Floresta', filhos: [{ texto: 'Rio', filhos: [{ texto: 'Peixe', filhos: [{ texto: 'Isca', filhos: [{ texto: 'Minhoca' }] }] }] }] },
]

test('organizarMapa: sem sobreposição, raiz parada, lados equilibrados e cada ramo inteiro de um lado', () => {
  const mapa = montar('Férias', ramos)
  const raiz = mapa.nodes.find(n => n.id === 'centro')
  assert.deepEqual(raiz.position, { x: 0, y: 0 })
  for (const [i, a] of mapa.nodes.entries()) {
    for (const b of mapa.nodes.slice(i + 1)) assert.ok(!cruzam(caixa(a), caixa(b)), `${a.id} cruza ${b.id}`)
  }
  const arvore = arvoreMapa(mapa)
  assert.equal(arvore.raiz, 'centro')
  const lados = arvore.filhos.get('centro').map(r => {
    const lado = Math.sign(centroX(mapa.nodes.find(n => n.id === r)) - centroX(raiz))
    for (const id of ramoCompleto(mapa, r)) {
      assert.equal(Math.sign(centroX(mapa.nodes.find(n => n.id === id)) - centroX(raiz)), lado, `${id} fora do lado de ${r}`)
    }
    return lado
  })
  const primeiraEsquerda = lados.indexOf(-1)
  assert.ok(primeiraEsquerda > 0 && lados.slice(primeiraEsquerda).every(l => l === -1), 'a direita recebe os primeiros ramos')

  const altura = ids => {
    const ys = ids.flatMap(r => ramoCompleto(mapa, r)).map(id => mapa.nodes.find(n => n.id === id))
    return Math.max(...ys.map(n => n.position.y + n.height)) - Math.min(...ys.map(n => n.position.y))
  }
  const ids = arvore.filhos.get('centro')
  const lado = lista => lista.reduce((t, r) => t + altura([r]), 0) + 20 * Math.max(0, lista.length - 1)
  assert.equal(altura(ids.slice(0, primeiraEsquerda)), lado(ids.slice(0, primeiraEsquerda)))
  const diferenca = k => Math.abs(lado(ids.slice(0, k)) - lado(ids.slice(k)))
  for (const k of [primeiraEsquerda - 1, primeiraEsquerda + 1]) {
    if (k > 0 && k < ids.length) assert.ok(diferenca(primeiraEsquerda) <= diferenca(k), `corte em ${k} equilibraria melhor`)
  }
  assert.ok(diferenca(primeiraEsquerda) <= Math.max(...ids.map(r => altura([r]))) + 20)
})

test('organizarMapa é determinístico e não depende das posições anteriores dos ramos', () => {
  const mapa = montar('Férias', ramos)
  const baguncado = { ...mapa, nodes: mapa.nodes.map((n, i) => n.id === 'centro' ? n : { ...n, position: { x: i * 37 - 400, y: (i % 3) * 91 } }) }
  assert.deepEqual(organizarMapa(baguncado), organizarMapa(mapa))
  assert.deepEqual(organizarMapa(mapa), organizarMapa(structuredClone(mapa)))
  const parado = aplicar(mapa, organizarMapa(mapa))
  assert.deepEqual(parado.nodes.map(n => n.position), mapa.nodes.map(n => n.position))
})

test('organizarMapa: raiz pela maior árvore, ciclos sem laço e formas soltas no lugar', () => {
  const base = montar('Tema', [{ texto: 'A', filhos: [{ texto: 'B' }] }, { texto: 'C' }])
  const solta = { id: 'solta', type: 'forma', position: { x: 900, y: 900 }, width: 168, height: 64, data: { texto: 'Solta', forma: 'nota', cor: 'amarelo' } }
  const comCiclo = {
    ...base,
    nodes: [solta, ...base.nodes],
    edges: [...base.edges, { id: 'volta', type: 'seta', source: 'r1-1', target: 'centro' }, { id: 'laco', type: 'seta', source: 'r2', target: 'r2' }],
  }
  const arvore = arvoreMapa(comCiclo)
  assert.equal(arvore.raiz, 'centro')
  assert.deepEqual(arvore.filhos.get('r1-1'), [])
  const ops = organizarMapa(comCiclo)
  assert.ok(!ops.some(o => o.id === 'solta' || o.id === 'centro'))
  assert.deepEqual(ramoCompleto(comCiclo, 'r1'), ['r1', 'r1-1'])
  assert.deepEqual(ramoCompleto(comCiclo, 'solta'), ['solta'])
})

test('montarMapa: ids previsíveis, cores por ramo, herança, limites e só mapas ou quadros vazios', () => {
  const mapa = montar('Viagem', [
    { texto: 'Ida', filhos: [{ texto: 'Voo', filhos: [{ texto: 'Janela' }] }] },
    { texto: 'Hotel', cor: 'azul' },
    { texto: 'Volta' },
    { texto: 'Mala', icone: 'people' },
  ])
  assert.equal(mapa.tipo, 'mapa')
  const cor = Object.fromEntries(mapa.nodes.map(n => [n.id, n.data.cor]))
  assert.deepEqual(cor, { centro: 'branco', r1: 'azul', 'r1-1': 'azul', 'r1-1-1': 'azul', r2: 'azul', r3: 'verde', r4: 'amarelo' })
  assert.equal(mapa.nodes.find(n => n.id === 'centro').data.forma, 'pilula')
  assert.equal(mapa.nodes.find(n => n.id === 'r4').data.icone, 'people')
  assert.deepEqual(mapa.edges.map(e => [e.source, e.target]),
    [['centro', 'r1'], ['r1', 'r1-1'], ['r1-1', 'r1-1-1'], ['centro', 'r2'], ['centro', 'r3'], ['centro', 'r4']])
  assert.ok(mapa.edges.every(e => !e.data?.texto))

  const fundo = n => n ? [{ texto: 'x', filhos: fundo(n - 1) }] : undefined
  assert.doesNotThrow(() => montarMapa('T', fundo(5)))
  assert.throws(() => montarMapa('T', fundo(6)), /5 níveis/)
  assert.throws(() => montarMapa('T', Array.from({ length: 300 }, () => ({ texto: 'x' }))), /300 formas/)

  const fluxo = aplicar(vazio, normalizar(vazio, [{ tipo: 'criar_forma', id: 'a', texto: 'Passo' }]))
  assert.throws(() => normalizar(fluxo, montarMapa('T', [{ texto: 'x' }])), /já tem um fluxograma/)
  const substituido = aplicar(mapa, normalizar(mapa, montarMapa('Outro', [{ texto: 'y' }], mapa.nodes.map(n => n.id))))
  assert.deepEqual(substituido.nodes.map(n => n.data.texto), ['Outro', 'y'])
})

test('Novas formas ligadas num mapa ganham a cor do ramo; num fluxograma nada muda', () => {
  const mapa = montar('Tema', [{ texto: 'A' }, { texto: 'B' }])
  assert.equal(corDoFilho(mapa, 'centro'), 'amarelo')
  assert.equal(corDoFilho(mapa, 'r2'), 'verde')
  const novo = aplicar(mapa, normalizar(mapa, [
    { tipo: 'criar_forma', id: 'c', texto: 'C', ligar_de: 'centro' },
    { tipo: 'criar_forma', id: 'b1', texto: 'B1', ligar_de: 'r2' },
    { tipo: 'organizar' },
  ]))
  assert.equal(novo.nodes.find(n => n.id === 'c').data.cor, 'amarelo')
  assert.equal(novo.nodes.find(n => n.id === 'b1').data.cor, 'verde')
  assert.ok(novo.nodes.find(n => n.id === 'c').position.x < 0, 'o terceiro ramo vai para a esquerda')

  const entradas = [
    { tipo: 'criar_forma', id: 'inicio', texto: 'Receber pedido', forma: 'pilula' },
    { tipo: 'criar_forma', id: 'fim', texto: 'Enviar', ligar_de: 'inicio' },
    { tipo: 'organizar', direcao: 'direita' },
  ]
  const fluxo = aplicar(vazio, normalizar(vazio, entradas))
  assert.ok(!('tipo' in fluxo))
  assert.equal(fluxo.nodes[1].data.cor, 'branco')
  assert.deepEqual(organizar(fluxo, 'direita'), normalizar(fluxo, [{ tipo: 'organizar', direcao: 'direita' }]))
})

test('Setas de fluxograma continuam idênticas; galhos de mapa são curvas sem ponta na cor do ramo', () => {
  const a = { x: 0, y: 0, w: 168, h: 64 }, b = { x: 300, y: 120, w: 168, h: 64 }
  const g = geometriaSeta(a, b, [], false)
  const seta = MODOS.fluxo.ligacao({ a, b, outras: [], temIda: false, id: 's1', corDestino: 'rosa', selecionada: false, tracejada: false })
  assert.deepEqual(seta, { ...g, ...desenharSeta(g.caminho, g.ponta, 's1', '#4b5262', false) })
  const galho = MODOS.mapa.ligacao({ a, b, outras: [], temIda: false, id: 's1', corDestino: 'rosa', selecionada: false, tracejada: false })
  assert.match(galho.caminho, /^M168,32 C/)
  assert.deepEqual(galho.ponta, [])
  assert.ok(galho.linha.length && galho.linha.every(t => t.stroke === '#efa3bc'))
  const esquerda = MODOS.mapa.ligacao({ a: b, b: a, outras: [], temIda: false, id: 's2', corDestino: 'azul', selecionada: true, tracejada: false })
  assert.match(esquerda.caminho, /^M300,152 C.* 168,32$/)
  assert.ok(esquerda.linha.every(t => t.stroke === '#5b7fd6'))
})

test('O tipo atravessa validação, documento, arquivo, rascunho e o conector da equipe', async t => {
  const mapa = { ...montar('Tema', [{ texto: 'A' }]), id: 'm', atualizadoEm: '2026-12-20T10:00:00Z', armazenamento: 'temporario', versao: '1' }
  assert.equal(validar(mapa).tipo, 'mapa')
  const { tipo: _, ...semTipo } = mapa
  assert.ok(!('tipo' in validar(semTipo)))
  assert.throws(() => validar({ ...mapa, tipo: 'doc' }), { status: 400 })
  assert.equal(documento(mapa).tipo, 'mapa')
  assert.equal(resumir(mapa).tipo, 'mapa')
  const arquivo = JSON.parse(await arquivoEditavel(mapa).text())
  const aberto = prepararImportacao(arquivo, 'Tema.fluxos.json')
  const json = d => JSON.parse(JSON.stringify(d))
  assert.deepEqual(json(validar(aberto.conteudo)), json(validar(mapa)))
  assert.ok(!('tipo' in prepararImportacao({ ...arquivo, tipo: undefined }, 'x.json').conteudo))

  const e = new Espaco()
  const copia = await e.criar(aberto.conteudo, false, undefined, true)
  assert.equal((await e.ler(copia.id)).tipo, 'mapa')
  const novo = await e.criar({ nome: 'Novo', tipo: 'mapa', nodes: [], edges: [] }, false)
  assert.equal((await e.listar()).quadros.find(q => q.id === novo.id).tipo, 'mapa')
  const { quadro } = await e.aplicar(novo.id, montarMapa('Centro', [{ texto: 'Ramo' }]), 'mcp')
  assert.equal(quadro.tipo, 'mapa')
  const salvo = await e.salvar(novo.id, { ...quadro, nome: 'Renomeado' }, 'tela')
  assert.equal(salvo.tipo, 'mapa')
  const vazioFluxo = await e.criar({ nome: 'Era fluxo', nodes: [], edges: [] }, false)
  assert.equal((await e.aplicar(vazioFluxo.id, montarMapa('C', [{ texto: 'R' }]), 'mcp')).quadro.tipo, 'mapa')

  const dir = await mkdtemp(join(tmpdir(), 'fluxos-mapa-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'tucano.db'), '')
  const equipe = conectorTucano(dir, async () => false)
  const post = body => ({ method: 'POST', body: JSON.stringify(body) })
  const criado = await equipe('/api/quadros', post({ nome: 'Mapa da equipe', tipo: 'mapa' }))
  await equipe('/api/quadros/' + criado.id + '/operacoes', post({ operacoes: montarMapa('Centro', [{ texto: 'Ramo' }]) }))
  assert.equal(JSON.parse(await readFile(join(dir, 'fluxos', criado.id + '.json'), 'utf8')).tipo, 'mapa')
  assert.equal((await equipe('/api/quadros/' + criado.id)).tipo, 'mapa')
  assert.equal((await equipe('/api/quadros')).find(q => q.id === criado.id).tipo, 'mapa')
})

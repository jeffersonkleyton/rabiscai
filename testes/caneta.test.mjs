import test from 'node:test'
import assert from 'node:assert/strict'
import { BlockNoteEditor } from '@blocknote/core'
import { validar } from '../servidor/dados.ts'
import { RABISCO, lerRabisco } from '../src/blocos.ts'
import { caixaDoTraco, contorno, desnormalizarPontos, normalizarPontos, simplificar, tocaTraco, tracoDoRabisco, tracoEmCaixa } from '../src/caneta/traco.ts'
import { esquemaDocumento } from '../src/esquemaDocumento.ts'
import { blocosParaMarkdown, markdownParaBlocos } from '../src/markdown.ts'
import { aplicar, arvoreMapa, montarMapa, normalizar, organizar, organizarMapa } from '../src/operacoes.ts'
import { canonico, desenho } from '../src/revisao.ts'

const distanciaAoSegmento = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}
const ateALinha = (p, linha) => Math.min(...linha.slice(1).map((b, i) => distanciaAoSegmento(p, linha[i], b)))
const onda = (n = 400) => Array.from({ length: n }, (_, i) => [i * 0.5, Math.sin(i / 9) * 30 + (i % 3) * 0.05, 0.5])

const traco = (id, extra = {}) => ({
  id, type: 'traco', position: { x: 10, y: 20 }, width: 120, height: 40,
  data: { pontos: [[0.1, 0.2, 0.5], [0.5, 0.9, 0.6], [0.9, 0.1, 0.4]], cor: 'grafite', espessura: 'media' }, ...extra,
})
const forma = (id, x = 0, y = 0) => ({ id, type: 'forma', position: { x, y }, width: 160, height: 60, data: { texto: id, forma: 'retangulo', cor: 'branco' } })

test('Simplificar: nenhum ponto retirado fica a mais de 0,5 px do traço, e as pontas ficam', () => {
  const pontos = onda()
  const simples = simplificar(pontos, 0.5)
  assert.ok(simples.length < pontos.length / 3, `sobraram ${simples.length} de ${pontos.length}`)
  assert.deepEqual(simples[0], pontos[0])
  assert.deepEqual(simples.at(-1), pontos.at(-1))
  for (const p of pontos) assert.ok(ateALinha(p, simples) <= 0.5 + 1e-9)
  assert.equal(simplificar(Array.from({ length: 50 }, (_, i) => [i, i * 2, 0.5]), 0.5).length, 2)
})

test('Traço no quadro: a caixa contém o desenho, os pontos vão de 0 a 1 e voltam ao lugar', () => {
  const pincel = { cor: 'azul', espessura: 'grossa' }
  const pontos = onda(9000)
  const { caixa, pontos: rel } = tracoEmCaixa(pontos, pincel, 0.01)
  assert.ok(rel.length <= 4000, `${rel.length} pontos`)
  for (const [x, y, p] of rel) assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1 && p >= 0 && p <= 1)
  for (const [x, y] of pontos) assert.ok(x > caixa.x && x < caixa.x + caixa.w && y > caixa.y && y < caixa.y + caixa.h)
  const medio = onda(200)
  const c = caixaDoTraco(medio, 3)
  const volta = desnormalizarPontos(normalizarPontos(medio, c), c.w, c.h, c.x, c.y)
  for (const [i, [x, y]] of volta.entries()) {
    assert.ok(Math.abs(x - medio[i][0]) <= c.w * 5e-5 && Math.abs(y - medio[i][1]) <= c.h * 5e-5, `ponto ${i}`)
  }
  const reta = caixaDoTraco([[5, 5, 0.5], [50, 5, 0.5]], 3)
  assert.ok(reta.h > 0 && reta.w > 0, 'traço reto ainda tem caixa')
  assert.deepEqual(normalizarPontos([[5, 5, 0.512345]], reta), [[0.0588, 0.5, 0.51]])
})

test('Borracha: toca quando passa perto, cruza ou anda rápido por cima; não toca de longe', () => {
  const pontos = [[0, 0, 0.5], [100, 0, 0.5], [100, 100, 0.5]]
  assert.ok(tocaTraco(pontos, { x: 50, y: 4 }, { x: 50, y: 4 }, 5))
  assert.ok(!tocaTraco(pontos, { x: 50, y: 20 }, { x: 50, y: 20 }, 5))
  assert.ok(tocaTraco(pontos, { x: 50, y: -40 }, { x: 50, y: 40 }, 1), 'cruzou de um lado ao outro entre dois eventos')
  assert.ok(!tocaTraco(pontos, { x: 120, y: -40 }, { x: 160, y: 40 }, 5))
  assert.ok(tocaTraco([[10, 10, 0.5]], { x: 0, y: 12 }, { x: 20, y: 12 }, 3), 'um ponto solto também apaga')
})

test('Contorno: caminho fechado para traço, ponto solto e marca-texto', () => {
  for (const [pontos, pincel] of [
    [onda(30), { cor: 'grafite', espessura: 'fina' }],
    [[[4, 4, 0.5]], { cor: 'rosa', espessura: 'media' }],
    [onda(30), { cor: 'amarelo', espessura: 'grossa', marca: true }],
  ]) {
    const d = contorno(pontos, pincel)
    assert.match(d, /^M [\d.-]+ [\d.-]+ Q .+ Z$/)
  }
  const grosso = contorno(onda(30), { cor: 'grafite', espessura: 'grossa' })
  assert.notEqual(grosso, contorno(onda(30), { cor: 'grafite', espessura: 'grossa', marca: true }))
})

test('Esquema: traços válidos entram; pontos demais, fora de 0 a 1 ou cor estranha ficam de fora', () => {
  const quadro = { nome: 'Anotado', nodes: [forma('a'), forma('b', 0, 200), traco('t1'), traco('t2', { data: { ...traco().data, marca: true, cor: 'amarelo' } })],
    edges: [{ id: 's', type: 'seta', source: 'a', target: 'b' }] }
  const v = validar(quadro)
  assert.deepEqual(v.nodes.map((n) => n.type), ['forma', 'forma', 'traco', 'traco'])
  assert.equal(v.nodes[3].data.marca, true)
  const recusa = (no) => assert.throws(() => validar({ nome: 'x', nodes: [no], edges: [] }), { status: 400 })
  recusa(traco('t', { data: { ...traco().data, pontos: Array.from({ length: 4001 }, () => [0.5, 0.5, 0.5]) } }))
  recusa(traco('t', { data: { ...traco().data, pontos: [[1.2, 0.5, 0.5]] } }))
  recusa(traco('t', { data: { ...traco().data, pontos: [[0.5, 0.5]] } }))
  recusa(traco('t', { data: { ...traco().data, pontos: [] } }))
  recusa(traco('t', { data: { ...traco().data, cor: 'branco' } }))
  recusa(traco('t', { data: { ...traco().data, espessura: 'enorme' } }))
  recusa(traco('t', { data: { ...traco().data, marca: false } }))
  recusa(traco('t', { width: 0 }))
  recusa({ ...traco('t'), type: 'risco' })
  assert.equal(validar({ nome: 'x', nodes: [traco('t', { data: { ...traco().data, texto: '', forma: 'traco' } })], edges: [] }).nodes[0].data.texto, undefined,
    'o JSON baixado do painel do Capivara volta sem os campos de exibição')
})

test('Esquema: setas só ligam formas, e quadros antigos continuam válidos', () => {
  const seta = (source, target) => ({ id: 's', type: 'seta', source, target })
  assert.throws(() => validar({ nome: 'x', nodes: [forma('a'), traco('t')], edges: [seta('a', 't')] }), /setas sem forma/)
  assert.throws(() => validar({ nome: 'x', nodes: [forma('a'), traco('t')], edges: [seta('t', 'a')] }), /setas sem forma/)
  const antigo = {
    nome: 'Fluxo de 2026', tipo: 'fluxo', viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [{ id: 'inicio', type: 'forma', position: { x: 0, y: 0 }, width: 160, height: 52, data: { texto: 'Início', forma: 'pilula', cor: 'verde' } },
      { id: 'passo', type: 'forma', position: { x: 0, y: 140 }, width: 168, height: 64, data: { texto: 'Passo', forma: 'retangulo', cor: 'branco', icone: 'database' } }],
    edges: [{ id: 'e1', type: 'seta', source: 'inicio', target: 'passo', sourceHandle: null, targetHandle: null, data: { texto: 'sim' } }],
  }
  const v = validar(antigo)
  assert.equal(v.nodes.length, 2)
  assert.equal(v.edges[0].data.texto, 'sim')
})

test('Operações e layout ignoram traços: o mapa não move nem enraíza um traço', () => {
  const base = { nome: 'Mapa', nodes: [], edges: [] }
  const mapa = aplicar(base, normalizar(base, montarMapa('Férias', [{ texto: 'Praia', filhos: [{ texto: 'Sol' }] }, { texto: 'Serra' }])))
  const anotado = { ...mapa, nodes: [traco('marca', { position: { x: -900, y: -900 }, width: 4000, height: 3000 }), ...mapa.nodes, traco('nota')] }
  assert.equal(arvoreMapa(anotado).raiz, 'centro')
  const ops = organizarMapa(anotado)
  assert.ok(ops.every((o) => o.id !== 'marca' && o.id !== 'nota'))
  assert.deepEqual(ops, organizarMapa(mapa))
  assert.ok(organizar(anotado).every((o) => o.id !== 'nota' && o.id !== 'marca'))
  const ligado = normalizar(anotado, [{ tipo: 'criar_forma', id: 'Mar', texto: 'Mar', ligar_de: 'r1' }, { tipo: 'organizar' }])
  const final = aplicar(anotado, ligado)
  assert.deepEqual(final.nodes.find((n) => n.id === 'nota').position, { x: 10, y: 20 })
  assert.throws(() => normalizar(anotado, [{ tipo: 'ligar', de: 'centro', para: 'nota' }]), /inexistente/)
  assert.throws(() => normalizar(anotado, [{ tipo: 'editar_forma', id: 'nota', texto: 'x' }]), /inexistente/)
  assert.throws(() => normalizar(anotado, [{ tipo: 'criar_forma', id: 'nota', texto: 'x' }]), /traço/)
  const semNota = aplicar(anotado, normalizar(anotado, [{ tipo: 'apagar', ids: ['nota'] }]))
  assert.deepEqual(semNota.nodes.map((n) => n.id).filter((id) => id === 'nota' || id === 'marca'), ['marca'])
  const soRabisco = { nome: 'x', tipo: 'fluxo', nodes: [traco('t')], edges: [] }
  assert.equal(aplicar(soRabisco, normalizar(soRabisco, montarMapa('Tema', [{ texto: 'Ramo' }]))).tipo, 'mapa', 'só traços não impedem virar mapa')
})

test('Revisão do Drive compara os traços também', () => {
  const a = { nodes: [traco('t')], edges: [] }
  const b = { nodes: [traco('t', { data: { ...traco().data, cor: 'rosa' } })], edges: [] }
  assert.notEqual(desenho(a), desenho(b))
})

const pontosDoc = [[10, 10, 0.5], [700, 790, 0.4]]
const tracosDoc = JSON.stringify([{ cor: 'lilas', espessura: 'fina', pontos: pontosDoc }, { cor: 'amarelo', espessura: 'grossa', marca: true, pontos: [[0, 0, 1]] }])
const rabisco = (props = {}) => ({ id: 'rab-1', type: 'rabisco', props: { tracos: tracosDoc, altura: 320, ...props }, children: [] })
const doc = (blocos) => ({ nome: 'Notas', tipo: 'doc', nodes: [], edges: [], blocos })

test('Rabisco no documento: aceita traços no espaço de 720 e recusa o que sai do formato', () => {
  assert.equal(lerRabisco(tracosDoc).length, 2)
  const v = validar(doc([{ type: 'paragraph', content: [] }, rabisco()]))
  assert.equal(v.blocos[1].props.tracos, tracosDoc)
  const recusa = (bloco, re = /Documento inválido/) => assert.throws(() => validar(doc([bloco])), (e) => re.test(e.message) && e.status === 400)
  recusa(rabisco({ tracos: '{' }), /ilegível/)
  recusa(rabisco({ tracos: JSON.stringify([{ cor: 'lilas', espessura: 'fina', pontos: [[721, 3, 0.5]] }]) }), /fora da área/)
  recusa(rabisco({ tracos: JSON.stringify([{ cor: 'lilas', espessura: 'fina', pontos: [[1, 801, 0.5]] }]) }), /fora da área/)
  recusa(rabisco({ tracos: JSON.stringify([{ cor: 'lilas', espessura: 'fina', pontos: [[1, 1, 0.5]], script: 'x' }]) }), /formato/)
  recusa(rabisco({ tracos: JSON.stringify(Array.from({ length: RABISCO.tracos + 1 }, () => ({ cor: 'lilas', espessura: 'fina', pontos: [[1, 1, 0.5]] }))) }), /traços por rabisco/)
  recusa(rabisco({ tracos: JSON.stringify(Array.from({ length: 11 }, () => ({ cor: 'lilas', espessura: 'fina', pontos: Array(4000).fill([1, 1, 0.5]) }))) }), /pontos por rabisco/)
  recusa(rabisco({ altura: 900 }))
  recusa(rabisco({ altura: 100 }))
  recusa({ type: 'rabisco', props: { altura: 200 } })
  recusa({ type: 'paragraph', props: { tracos: tracosDoc } })
  const grande = Array.from({ length: 900 }, () => ({ cor: 'grafite', espessura: 'fina', pontos: Array(44).fill([719.9, 799.9, 0.55]) }))
  assert.throws(() => validar(doc(Array.from({ length: 8 }, (_, i) => rabisco({ tracos: JSON.stringify(grande) })).map((b, i) => ({ ...b, id: 'r' + i })))), { status: 413 })
})

test('O editor de documento guarda o rabisco igual ao que o servidor aceita', () => {
  const editor = BlockNoteEditor.create({ schema: esquemaDocumento, initialContent: [{ type: 'paragraph', content: 'antes' }, rabisco(), { type: 'rabisco' }] })
  const [, cheio, novo] = editor.document
  assert.equal(cheio.props.tracos, tracosDoc)
  assert.deepEqual(novo.props, { tracos: '[]', altura: RABISCO.altura.padrao })
  const v = validar(doc(editor.document))
  assert.equal(canonico(v.blocos), canonico(editor.document))
  const traco = tracoDoRabisco([[10.04, 20.06, 0.123], [10.05, 20.07, 0.5], [30, 40, 0.5]], { cor: 'verde', espessura: 'media' }, 0.5)
  assert.deepEqual(traco, { cor: 'verde', espessura: 'media', pontos: [[10, 20.1, 0.12], [30, 40, 0.5]] })
})

test('Markdown: o rabisco vira marcador; mantido, volta igual; tirado, some', () => {
  const blocos = [{ id: 'p1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'Veja o esboço:', styles: {} }], children: [] }, rabisco()]
  const md = blocosParaMarkdown(blocos)
  assert.equal(md, 'Veja o esboço:\n\n<!-- rabisco:rab-1 -->')
  const editado = markdownParaBlocos(md.replace('Veja o esboço:', 'Novo texto antes do desenho.'), blocos)
  assert.equal(editado.length, 2)
  assert.deepEqual(editado[1], rabisco())
  assert.equal(editado[0].content[0].text, 'Novo texto antes do desenho.')
  assert.deepEqual(markdownParaBlocos('Só texto agora.', blocos).map((b) => b.type), ['paragraph'])
  assert.deepEqual(markdownParaBlocos('<!-- rabisco:outro -->\n\nTexto', blocos).map((b) => b.type), ['paragraph'], 'marcador desconhecido some')
  assert.deepEqual(markdownParaBlocos(md).map((b) => b.type), ['paragraph'], 'sem o documento atual não há o que religar')
  assert.deepEqual(markdownParaBlocos(md + '\n\n' + md.split('\n').at(-1), blocos).filter((b) => b.type === 'rabisco').length, 1, 'cada rabisco volta uma vez')
  const lista = [{ id: 'l', type: 'bulletListItem', props: {}, content: [{ type: 'text', text: 'item', styles: {} }], children: [rabisco()] }]
  assert.deepEqual(markdownParaBlocos(blocosParaMarkdown(lista), lista)[0].children[0], rabisco(), 'também dentro de uma lista')
  assert.equal(blocosParaMarkdown([rabisco()], (b) => `![Rabisco](data:image/png;base64,AAAA) ${b.id}`), '![Rabisco](data:image/png;base64,AAAA) rab-1')
  validar(doc(editado))
})

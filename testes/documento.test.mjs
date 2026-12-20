import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlockNoteEditor } from '@blocknote/core'
import { Espaco } from '../servidor/espaco.ts'
import { MAX_BYTES, validar } from '../servidor/dados.ts'
import { Drive } from '../servidor/drive.ts'
import { conectorTucano } from '../mcp/tucano.mjs'
import { arquivoEditavel, prepararImportacao } from '../src/arquivos.ts'
import { blocosParaMarkdown, documentoDeMarkdown, markdownDoDocumento, markdownParaBlocos } from '../src/markdown.ts'
import { esquemaDocumento } from '../src/esquemaDocumento.ts'
import { aplicar, normalizar } from '../src/operacoes.ts'
import { canonico, desenho } from '../src/revisao.ts'
import { TIPOS_BLOCO, sanear } from '../src/blocos.ts'
import { documento, resumir } from '../src/tipos.ts'
import { provedor } from '../nuvem/testes/google-simulado.mjs'

const editor = blocos => BlockNoteEditor.create({ schema: esquemaDocumento, ...(blocos.length && { initialContent: blocos }) })
const doc = blocos => ({ nome: 'Notas', tipo: 'doc', nodes: [], edges: [], blocos })
const semIds = v => JSON.parse(JSON.stringify(v, (k, x) => (k === 'id' ? undefined : x)))

const MD = `## Reunião de **segunda**

Pauta com _itálico_, ~~riscado~~, <u>sublinhado</u>, \`código\` e [site](https://exemplo.com/pagina).\\
Segunda linha da mesma pauta, com snake\\_case e 2\\. sem virar lista.

### Itens

- Café
- Pão **com _manteiga_**
  - Integral
- [ ] Comprar fita
- [x] Ligar para a gráfica

3. Terceiro
4. Quarto

<details>
<summary>Detalhes</summary>

Texto escondido.

- Um item escondido

</details>

> Uma citação

\`\`\`ts
const total = itens.reduce((a, b) => a + b, 0)
\`\`\`

---

| Item | Preço |
| --- | --- |
| Café \\| forte | 12<br>por kg |
| Pão |  |

![Logotipo](https://exemplo.com/logo.png)`

// Documento com todos os tipos habilitados, gerado pelo próprio BlockNote.
function documentoCompleto() {
  return editor([
    { type: 'heading', props: { level: 1, textColor: 'blue' }, content: [{ type: 'text', text: 'Título', styles: { bold: true, backgroundColor: 'yellow' } }] },
    { type: 'heading', props: { level: 2 }, content: 'Seção' },
    { type: 'heading', props: { level: 3, textAlignment: 'center' }, content: 'Subseção' },
    { type: 'paragraph', content: [{ type: 'text', text: 'texto ', styles: { italic: true, underline: true, strike: true } },
      { type: 'link', href: 'mailto:oi@exemplo.com', content: 'contato' }, { type: 'text', text: ' x', styles: { code: true } }] },
    { type: 'bulletListItem', content: 'marcador', children: [{ type: 'numberedListItem', content: 'dentro' }] },
    { type: 'numberedListItem', props: { start: 4 }, content: 'número' },
    { type: 'checkListItem', props: { checked: true }, content: 'feito' },
    { type: 'toggleListItem', content: 'abre', children: [{ type: 'paragraph', content: 'escondido' }] },
    { type: 'quote', content: 'citação' },
    { type: 'codeBlock', props: { language: 'python' }, content: 'print(1)' },
    { type: 'divider' },
    { type: 'table', content: { type: 'tableContent', headerRows: 1, rows: [{ cells: ['a', 'b'] }, { cells: [[{ type: 'text', text: 'c', styles: { bold: true } }], 'd'] }] } },
    { type: 'image', props: { url: 'data:image/png;base64,iVBORw0KGgo=', caption: 'pixel', previewWidth: 320 } },
    { type: 'image', props: { url: 'https://exemplo.com/foto.jpg', name: 'foto.jpg' } },
    { type: 'rabisco', props: { tracos: '[{"cor":"grafite","espessura":"media","pontos":[[1,2,0.5],[30,40,0.7]]}]', altura: 200 } },
  ]).document
}

test('Aceita o JSON real do BlockNote para cada bloco habilitado, sem perder nada', () => {
  const blocos = documentoCompleto()
  assert.deepEqual(new Set(blocos.flatMap(function tipos(b) { return [b.type, ...b.children.flatMap(tipos)] })), new Set(TIPOS_BLOCO))
  const v = validar(doc(blocos))
  assert.equal(canonico(v.blocos), canonico(blocos))
  assert.deepEqual(Object.keys(v).sort(), ['blocos', 'edges', 'nodes', 'nome', 'tipo'])
  assert.equal(validar({ ...doc(undefined) }).blocos.length, 0)
})

test('Recusa blocos desconhecidos, URLs perigosas, props fora da lista e bombas', () => {
  const recusa = (blocos, re = /Documento inválido/) => assert.throws(() => validar(doc(blocos)), e => re.test(e.message) && e.status >= 400)
  const p = (content, extra = {}) => [{ type: 'paragraph', content, ...extra }]
  recusa([{ type: 'script', content: [] }])
  recusa([{ type: 'video', props: { url: 'https://exemplo.com/a.mp4' } }])
  recusa([{ type: 'paragraph', props: { onclick: 'alert(1)' } }])
  recusa([{ type: 'paragraph', props: { textColor: 'red; background:url(x)' } }])
  recusa([{ type: 'heading', props: { level: 4 } }])
  recusa(p([{ type: 'text', text: 'x', styles: { fontFamily: 'x' } }]))
  recusa(p([{ type: 'text', text: 'x', styles: {}, html: '<b>' }]))
  for (const href of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'vbscript:x', '//exemplo.com', 'https://a.b/"onmouseover="x']) {
    recusa(p([{ type: 'link', href, content: [{ type: 'text', text: 'x', styles: {} }] }]), /links só/)
  }
  for (const url of ['http://exemplo.com/a.png', 'javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,<script>']) {
    recusa([{ type: 'image', props: { url } }], /imagens só/)
  }
  recusa([{ type: 'divider', content: [{ type: 'text', text: 'x', styles: {} }] }])
  recusa([{ type: 'table', content: [{ type: 'text', text: 'x', styles: {} }] }])
  let fundo = { type: 'paragraph', children: [] }
  for (let i = 0; i < 100000; i++) fundo = { type: 'paragraph', children: [fundo] }
  recusa([fundo], /níveis/)
  recusa(Array.from({ length: 5000 }, () => ({ type: 'divider' })), /blocos por documento/)
  assert.throws(() => validar(doc([{ type: 'codeBlock', content: [{ type: 'text', text: 'x'.repeat(30000), styles: {} }] }].concat(
    Array.from({ length: 150 }, () => ({ type: 'codeBlock', content: [{ type: 'text', text: 'y'.repeat(30000), styles: {} }] }))))), { status: 413 })
  assert.throws(() => validar({ ...doc([]), nodes: [{ id: 'a' }] }), { status: 400 })
  assert.throws(() => validar({ nome: 'Fluxo', nodes: [], edges: [], blocos: [] }), /Só documentos/)
  assert.throws(() => validar({ nome: 'Mapa', tipo: 'mapa', nodes: [], edges: [], blocos: [] }), /Só documentos/)
})

test('Um documento não aceita operações de desenho e um quadro não vira documento', () => {
  assert.throws(() => normalizar(doc([]), [{ tipo: 'criar_forma', texto: 'x' }]), /ler_documento e editar_documento/)
  assert.throws(() => normalizar({ nome: 'x', nodes: [], edges: [] }, [{ tipo: 'definir_tipo', valor: 'doc' }]), /desconhecido/)
  const fluxo = aplicar({ nome: 'x', nodes: [], edges: [] }, normalizar({ nome: 'x', nodes: [], edges: [] }, [{ tipo: 'criar_forma', id: 'a', texto: 'A' }]))
  assert.deepEqual(Object.keys(validar(fluxo)).sort(), ['edges', 'nodes', 'nome'])
})

// O rabisco não nasce do Markdown: o marcador só religa um desenho que já existe (testes/caneta.test.mjs).
test('Markdown ida e volta para cada bloco habilitado', () => {
  const blocos = markdownParaBlocos(MD)
  const tipos = new Set(blocos.flatMap(function t(b) { return [b.type, ...(b.children ?? []).flatMap(t)] }))
  assert.deepEqual(tipos, new Set(TIPOS_BLOCO.filter((t) => t !== 'rabisco')))
  const md = blocosParaMarkdown(blocos)
  assert.equal(blocosParaMarkdown(markdownParaBlocos(md)), md)
  assert.deepEqual(semIds(markdownParaBlocos(md)), semIds(blocos))
  // O que o conversor produz é aceito pelo servidor e pelo BlockNote, e o BlockNote devolve o mesmo Markdown.
  validar(doc(blocos))
  const normalizado = editor(blocos).document
  assert.equal(blocosParaMarkdown(normalizado), md)
  validar(doc(normalizado))
  const lista = blocos.find(b => b.type === 'bulletListItem' && b.children.length)
  assert.equal(lista.children[0].content[0].text, 'Integral')
  assert.deepEqual(blocos.find(b => b.type === 'numberedListItem').props, { start: 3 })
  assert.deepEqual(blocos.filter(b => b.type === 'checkListItem').map(b => b.props.checked), [false, true])
  const tabela = blocos.find(b => b.type === 'table').content
  assert.equal(tabela.rows[1].cells[0][0].text, 'Café | forte')
  assert.equal(tabela.rows[1].cells[1][0].text, '12\npor kg')
  assert.equal(blocos.find(b => b.type === 'codeBlock').props.language, 'ts')
  const paragrafo = blocos.find(b => b.type === 'paragraph')
  assert.ok(paragrafo.content.some(t => t.type === 'link' && t.href === 'https://exemplo.com/pagina'))
  assert.ok(paragrafo.content.at(-1).text.includes('\nSegunda linha'))
  assert.ok(paragrafo.content.at(-1).text.includes('snake_case e 2. sem'))
})

test('O Markdown do BlockNote com estilos misturados volta igual', () => {
  const original = documentoCompleto()
  const md = blocosParaMarkdown(original)
  assert.equal(blocosParaMarkdown(markdownParaBlocos(md, original)), md)
  for (const marcas of [
    [{ bold: true }, { bold: true, italic: true }, {}],
    [{ italic: true }, { italic: true, bold: true }, { italic: true }],
    [{ bold: true, italic: true }, { bold: true }],
    [{ italic: true, bold: true }, { italic: true }],
    [{ strike: true, underline: true }, { underline: true, code: true }],
  ]) {
    const linha = marcas.map((styles, i) => ({ type: 'text', text: 'parte' + i, styles }))
    const [volta] = markdownParaBlocos(blocosParaMarkdown([{ type: 'paragraph', content: linha }]))
    assert.deepEqual(volta.content, linha, JSON.stringify(marcas))
  }
  for (const texto of ['# não é título', '- não é lista', '1. não é lista', '> não', '---', '| a |', '*x*', '`x`', '\\', '<details>', '[x](https://a.b)', '![x](https://a.b/c.png)']) {
    const [p] = markdownParaBlocos(blocosParaMarkdown([{ type: 'paragraph', content: [{ type: 'text', text: texto, styles: {} }] }]))
    assert.equal(p.type, 'paragraph', texto)
    assert.deepEqual(p.content, [{ type: 'text', text: texto, styles: {} }], texto)
  }
})

test('Markdown do agente com links e imagens inseguras vira texto, nunca link', () => {
  const blocos = markdownParaBlocos('[clique](javascript:alert(1)) e ![x](http://inseguro.com/a.png)\n\n![y](data:text/html;base64,AAAA)')
  validar(doc(blocos))
  assert.ok(!JSON.stringify(blocos).includes('javascript:'))
  assert.ok(!blocos.some(b => b.type === 'image'))
})

test('Abrir e baixar: .md vira documento e o JSON editável preserva os blocos', async () => {
  const { nome, blocos } = documentoDeMarkdown(markdownDoDocumento('Plano da semana', markdownParaBlocos(MD)), 'qualquer.md')
  assert.equal(nome, 'Plano da semana')
  assert.equal(blocosParaMarkdown(blocos), blocosParaMarkdown(markdownParaBlocos(MD)))
  assert.equal(documentoDeMarkdown('texto solto', 'Ideias.md').nome, 'Ideias')
  const q = { ...doc(documentoCompleto()), id: 'doc-1', atualizadoEm: '2026-12-20T10:00:00Z', versao: '3', armazenamento: 'drive' }
  const baixado = JSON.parse(await arquivoEditavel(q).text())
  assert.ok(!('versao' in baixado) && !('armazenamento' in baixado))
  const { conteudo } = prepararImportacao(baixado, 'Notas.fluxos.json')
  assert.equal(canonico(validar(conteudo).blocos), canonico(q.blocos))
  assert.equal(desenho(validar(conteudo)), desenho(q))
  assert.equal(resumir(q).tipo, 'doc')
  assert.ok(!('blocos' in resumir(q)))
})

test('Rascunho: cria, salva com revisão, recusa escrita antiga e avisa a tela', async () => {
  const e = new Espaco()
  const eventos = []
  e.eventos.emitir = ev => eventos.push(ev)
  const criado = await e.criar(doc(markdownParaBlocos('# Oi')), false)
  assert.equal(criado.tipo, 'doc')
  const lido = await e.ler(criado.id)
  assert.equal(lido.blocos[0].type, 'heading')
  const novos = [...lido.blocos, ...markdownParaBlocos('- item')]
  const r = await e.escreverBlocos(criado.id, novos, lido.versao, 'mcp')
  assert.notEqual(r.versao, lido.versao)
  await assert.rejects(e.escreverBlocos(criado.id, [], lido.versao, 'mcp'), { status: 409 })
  assert.equal((await e.ler(criado.id)).blocos.length, 2)
  assert.deepEqual(eventos.filter(ev => ev.tipo === 'salvo'), [{ tipo: 'salvo', quadroId: criado.id, origem: 'mcp' }])
  await assert.rejects(e.aplicar(criado.id, [{ tipo: 'criar_forma', texto: 'x' }], 'mcp'), /documento/)
  const fluxo = await e.criar({ nome: 'Fluxo', nodes: [], edges: [] }, false)
  await assert.rejects(e.escreverBlocos(fluxo.id, [], fluxo.versao, 'mcp'), { status: 400 })
  const salvo = await e.salvar(criado.id, { ...lido, versao: r.versao, nome: 'Renomeado', blocos: [] }, 'tela')
  assert.equal(salvo.nome, 'Renomeado')
  assert.deepEqual((await e.ler(criado.id)).blocos, [])
})

test('Drive grava o tipo e devolve os blocos iguais', async () => {
  const google = provedor()
  google.perfis.set('chave', { sub: 'ana', name: 'Ana', email: 'ana@example.test' })
  const g = { pedir: async (caminho, init = {}) => {
    const headers = new Headers(init.headers)
    headers.set('authorization', 'Bearer chave')
    const r = await google.handler(new Request('https://www.googleapis.com' + caminho, { ...init, headers }))
    if (!r.ok) throw Object.assign(Error('Drive ' + r.status), { status: r.status })
    return r
  } }
  const drive = await Drive.conectar(g)
  const blocos = documentoCompleto()
  const criado = await drive.gravar({ ...validar(doc(blocos)), id: 'doc-drive', atualizadoEm: '' }, true)
  const arquivo = [...google.arquivos.get('ana').values()].find(a => a.appProperties.chave === 'doc-drive')
  assert.equal(arquivo.appProperties.modo, 'doc')
  const lista = await drive.listar()
  assert.equal(lista.quadros.find(q => q.id === 'doc-drive').tipo, 'doc')
  const lido = await drive.ler('doc-drive')
  assert.equal(lido.tipo, 'doc')
  assert.equal(canonico(lido.blocos), canonico(blocos))
  await drive.gravar({ ...lido, blocos: [] })
  await assert.rejects(drive.gravar({ ...lido, blocos: [] }), { status: 409 })
  assert.equal(criado.versao, '1')
})

test('Tucano guarda documentos, recusa o painel e escrita antiga', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fluxos-doc-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'tucano.db'), '')
  const painel = []
  const tucano = conectorTucano(dir, async m => { painel.push(m); return true })
  const post = body => ({ method: 'POST', body: JSON.stringify(body) })
  const blocos = markdownParaBlocos(MD)
  const novo = await tucano('/api/quadros', post({ nome: 'Ata', tipo: 'doc', blocos }))
  assert.equal(novo.tipo, 'doc')
  assert.ok(!('painel' in novo))
  const lido = await tucano('/api/quadros/' + novo.id)
  assert.deepEqual(semIds(lido.blocos), semIds(blocos))
  assert.deepEqual(await tucano('/api/quadros/' + novo.id), documento(JSON.parse(await readFile(join(dir, 'fluxos', novo.id + '.json'), 'utf8'))))
  await assert.rejects(tucano('/api/quadros/' + novo.id + '/mostrar', post({})), /painel da conversa mostra/)
  await assert.rejects(tucano('/api/quadros/' + novo.id + '/operacoes', post({ operacoes: [{ tipo: 'organizar' }] })), /documento/)
  const r = await tucano('/api/quadros/' + novo.id + '/blocos', post({ blocos: [], versao: lido.atualizadoEm }))
  assert.equal(r.blocos.length, 0)
  await assert.rejects(tucano('/api/quadros/' + novo.id + '/blocos', post({ blocos: [], versao: lido.atualizadoEm })), /mudou depois da leitura/)
  assert.equal(painel.length, 0)
  const lista = await tucano('/api/quadros')
  assert.equal(lista[0].tipo, 'doc')
  assert.ok(MAX_BYTES > JSON.stringify(lido).length)
})

test('Antes de salvar, link colado inseguro vira texto e imagem http passa a https', () => {
  const colado = [
    { type: 'paragraph', content: [{ type: 'link', href: 'javascript:alert(1)', content: [{ type: 'text', text: 'clique', styles: {} }] },
      { type: 'link', href: 'https://ok.com', content: [{ type: 'text', text: 'ok', styles: {} }] }] },
    { type: 'image', props: { url: 'http://exemplo.com/a.png' } },
    { type: 'image', props: { url: 'file:///etc/passwd' } },
    { type: 'table', content: { type: 'tableContent', columnWidths: [null], rows: [{ cells: [{ type: 'tableCell', props: {},
      content: [{ type: 'link', href: 'data:text/html,x', content: [{ type: 'text', text: 'célula', styles: {} }] }] }] }] } },
  ]
  const limpo = validar(doc(sanear(colado))).blocos
  assert.deepEqual(limpo[0].content.map(t => t.type), ['text', 'link'])
  assert.equal(limpo[1].props.url, 'https://exemplo.com/a.png')
  assert.equal(limpo[2].props.url, '')
  assert.deepEqual(limpo[3].content.rows[0].cells[0].content, [{ type: 'text', text: 'célula', styles: {} }])
  const seguro = editor([]).document
  assert.equal(canonico(sanear(seguro)), canonico(seguro))
})

test('Listas aninhadas saem no recuo do CommonMark, sem linha em branco entre itens', () => {
  const md = '- [x] Roteiro\n- [ ] Gravar a aula 2\n  - [ ] Revisar o áudio\n  - [x] Cortar\n- [ ] Publicar\n\n1. Abertura\n   - ponto\n2. Conteúdo'
  const blocos = markdownParaBlocos(md)
  assert.deepEqual(blocos.map(b => [b.type, b.children.length]),
    [['checkListItem', 0], ['checkListItem', 2], ['checkListItem', 0], ['numberedListItem', 1], ['numberedListItem', 0]])
  assert.equal(blocosParaMarkdown(blocos), md)
  assert.equal(blocosParaMarkdown(editor(blocos).document), md)
})

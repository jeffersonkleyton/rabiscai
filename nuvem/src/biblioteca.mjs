import { Buffer } from 'node:buffer'
import { DOCUMENTO_MUDOU, Falha, ID, nomePasta, validar } from '../../servidor/dados.ts'
import { ehDocumento, novoId, resumir } from '../../src/tipos.ts'
import { aplicar, normalizar } from '../../src/operacoes.ts'
import { resposta } from './seguranca.mjs'

const ausente = () => new Falha(404, 'Quadro ou pasta indisponível nesta sessão.')
const conflito = () => new Falha(409, 'O fluxo mudou em outra tela. Baixe suas alterações antes de reabrir.')
const PARTE = 512 * 1024

// A sessão tem o seu próprio armazenamento. O índice permite listar sem ler os desenhos.
// Os blocos mantêm um JSON de 4 MB abaixo do limite individual de uma linha SQLite.
export class Biblioteca {
  constructor(storage, drive, avisar) {
    this.storage = storage
    this.kv = storage.kv
    this.drive = drive
    this.avisar = avisar
  }

  valores(prefix) {
    return Array.from(this.kv.list({ prefix }), ([, item]) => item)
  }

  async listar() {
    const pastas = this.valores('pasta:')
    const quadros = this.valores('resumo:').map(({ dados }) => dados)
    let aviso
    if (this.drive) {
      try {
        const nuvem = await this.drive.listar()
        pastas.push(...nuvem.pastas)
        quadros.push(...nuvem.quadros)
      } catch (erro) {
        aviso = erro instanceof Falha ? erro.message : 'O Drive não respondeu. Atualize a lista para tentar de novo.'
      }
    }
    pastas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    quadros.sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm))
    return { quadros, pastas, aviso }
  }

  async ler(id) {
    const meta = this.kv.get('resumo:' + id)
    if (meta) {
      const blocos = Array.from({ length: meta.partes }, (_, i) => this.kv.get('bloco:' + id + ':' + i))
      return JSON.parse(Buffer.concat(blocos).toString('utf8'))
    }
    if (!this.drive?.tem(id)) throw ausente()
    return this.drive.ler(id)
  }

  descartar(id) {
    const meta = this.kv.get('resumo:' + id)
    if (!meta) return
    this.storage.transactionSync(() => {
      for (let i = 0; i < meta.partes; i++) this.kv.delete('bloco:' + id + ':' + i)
      this.kv.delete('resumo:' + id)
    })
  }

  async gravar(quadro, criar = false) {
    const q = { ...quadro, ...validar(quadro), atualizadoEm: new Date().toISOString() }
    if (q.armazenamento === 'drive') {
      if (!this.drive) throw new Falha(401, 'Entre com o Google para salvar no Drive.')
      return this.drive.gravar(q, criar)
    }
    if (q.pastaId && !this.kv.get('pasta:' + q.pastaId)) throw ausente()
    q.versao = novoId()
    const dados = Buffer.from(JSON.stringify(q))
    const outros = this.valores('resumo:').filter(m => m.dados.id !== q.id)
    if (outros.length >= 100 || outros.reduce((total, m) => total + m.bytes, dados.length) > 16 * 1024 * 1024) {
      throw new Falha(413, 'Baixe ou descarte um dos seus rascunhos para liberar espaço.')
    }
    const partes = Math.ceil(dados.length / PARTE)
    this.storage.transactionSync(() => {
      const anterior = this.kv.get('resumo:' + q.id)
      for (let i = 0; i < partes; i++) {
        this.kv.put('bloco:' + q.id + ':' + i, Uint8Array.from(dados.subarray(i * PARTE, (i + 1) * PARTE)))
      }
      for (let i = partes; i < (anterior?.partes ?? 0); i++) this.kv.delete('bloco:' + q.id + ':' + i)
      this.kv.put('resumo:' + q.id, { dados: resumir(q), bytes: dados.length, partes })
    })
    return q
  }

  async criar(documento, pastaId, temporario) {
    return this.gravar({ ...validar(documento), id: novoId(), pastaId,
      armazenamento: this.drive && !temporario ? 'drive' : 'temporario' }, true)
  }

  async pasta(id, metodo, dados) {
    const local = id && this.kv.get('pasta:' + id)
    const nuvem = id ? !local : this.drive && !dados.temporaria
    if (nuvem && !this.drive) throw ausente()
    const nome = metodo === 'DELETE' ? null : nomePasta(dados.nome)
    const pastas = nuvem ? (await this.drive.listar()).pastas : this.valores('pasta:')
    if (id && !pastas.some(p => p.id === id)) throw ausente()
    if (nome && pastas.some(p => p.id !== id && p.nome.localeCompare(nome, 'pt-BR', { sensitivity: 'base' }) === 0)) {
      throw new Falha(409, 'Já existe uma pasta com este nome.')
    }
    let pasta
    if (nuvem && id) await this.drive.alterarPasta(id, nome)
    else if (nuvem) pasta = await this.drive.criarPasta(nome)
    else if (nome === null) {
      if (this.valores('resumo:').some(m => m.dados.pastaId === id)) {
        throw new Falha(409, 'Mova os quadros antes de remover a pasta.')
      }
      this.kv.delete('pasta:' + id)
    } else {
      if (!id && pastas.length >= 100) throw new Falha(429, 'Limite de pastas temporárias atingido.')
      pasta = { id: id ?? novoId(), nome, armazenamento: 'temporario' }
      this.kv.put('pasta:' + pasta.id, pasta)
    }
    this.avisar({ tipo: 'lista' })
    return pasta ? resposta(pasta, 201) : resposta(undefined, 204)
  }

  abrir(id) {
    this.kv.put('aberto', id)
    this.avisar({ tipo: 'abrir', quadroId: id })
  }

  async atender(caminho, metodo, dados, origem, mcp) {
    const [grupo, id, sub, extra] = caminho.slice(5).split('/')
    if (extra !== undefined || (id !== undefined && !ID.test(id))) throw ausente()
    if (dados.pastaId != null && (typeof dados.pastaId !== 'string' || !ID.test(dados.pastaId))) throw ausente()
    if (grupo === 'biblioteca' && !id && metodo === 'GET') return resposta(await this.listar())
    if (grupo === 'pastas' && !sub) {
      if (!id && metodo === 'GET') return resposta((await this.listar()).pastas)
      if (id ? ['PUT', 'DELETE'].includes(metodo) : metodo === 'POST') return this.pasta(id, metodo, dados)
    }
    if (grupo !== 'quadros') throw ausente()
    if (!id) {
      if (metodo === 'GET') return resposta((await this.listar()).quadros)
      if (metodo !== 'POST') throw ausente()
      const documento = dados.documento ?? { nome: dados.nome || 'Sem título', tipo: dados.tipo, nodes: [], edges: [], blocos: dados.blocos }
      const q = await this.criar(documento, dados.pastaId, dados.temporario)
      this.avisar({ tipo: 'lista' })
      if (dados.abrir !== false) this.abrir(q.id)
      return resposta(q, 201)
    }

    const antes = await this.ler(id)
    if (sub === 'operacoes' && metodo === 'POST' && mcp) {
      if (!Array.isArray(dados.operacoes) || dados.operacoes.length < 1 || dados.operacoes.length > 500) {
        throw new Falha(400, 'Envie entre 1 e 500 operações por vez.')
      }
      const operacoes = normalizar(antes, dados.operacoes)
      const quadro = await this.gravar({ ...antes, ...aplicar(antes, operacoes) })
      this.kv.put('aberto', id)
      this.avisar({ tipo: 'operacoes', quadroId: id, operacoes, origem, versao: quadro.versao })
      this.avisar({ tipo: 'lista' })
      return resposta({ quadro, operacoes })
    }
    if (sub === 'blocos' && metodo === 'POST' && mcp) {
      if (!ehDocumento(antes.tipo)) throw new Falha(400, 'Este quadro não é um documento.')
      if (dados.versao !== antes.versao) throw new Falha(409, DOCUMENTO_MUDOU)
      const q = await this.gravar({ ...antes, blocos: dados.blocos })
      this.avisar({ tipo: 'salvo', quadroId: id, origem })
      this.avisar({ tipo: 'lista' })
      this.abrir(id)
      return resposta(resumir(q))
    }
    if (sub === 'mostrar' && metodo === 'POST') {
      this.abrir(id)
      return resposta({ nome: antes.nome })
    }
    if (sub === 'mover' && metodo === 'POST') {
      const converter = dados.drive && antes.armazenamento !== 'drive'
      if (converter && !this.drive) throw new Falha(401, 'Entre com o Google antes de salvar no Drive.')
      const q = converter ? await this.criar(antes, dados.pastaId, false) : await this.gravar({ ...antes, pastaId: dados.pastaId })
      if (converter) this.descartar(id)
      else this.avisar({ tipo: 'salvo', quadroId: id, origem: 'pasta' })
      this.avisar({ tipo: 'lista' })
      return resposta(q)
    }
    if (sub) throw ausente()
    if (metodo === 'GET') return resposta(antes)
    if (metodo === 'PUT') {
      if (dados.id !== id) throw new Falha(400, 'Identificador divergente.')
      if (dados.versao !== antes.versao) throw conflito()
      const q = await this.gravar({ ...antes, ...validar(dados) })
      this.avisar({ tipo: 'salvo', quadroId: id, origem })
      if (antes.nome !== q.nome) this.avisar({ tipo: 'lista' })
      return resposta(resumir(q))
    }
    if (metodo === 'DELETE') {
      if (antes.armazenamento === 'drive') await this.drive.apagar(id)
      else this.descartar(id)
      if (this.kv.get('aberto') === id) this.kv.delete('aberto')
      this.avisar({ tipo: 'lista' })
      return resposta(undefined, 204)
    }
    throw ausente()
  }
}

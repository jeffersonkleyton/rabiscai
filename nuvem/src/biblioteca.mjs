import { DOCUMENTO_MUDOU, Falha, ID, nomePasta, validar } from '../../servidor/dados.ts'
import { ehDocumento, novoId, resumir } from '../../src/tipos.ts'
import { aplicar, normalizar } from '../../src/operacoes.ts'
import { ausente } from './gaveta.mjs'
import { resposta } from './seguranca.mjs'

const conflito = () => new Falha(409, 'O fluxo mudou em outra tela. Baixe suas alterações antes de reabrir.')
const SILENCIO = {
  conta: 'Sua conta não respondeu. Atualize a lista para tentar de novo.',
  drive: 'O Drive não respondeu. Atualize a lista para tentar de novo.',
}
// A ordem da busca por um ID: o que vive na sessão primeiro, o Drive por último.
const ORDEM = ['temporario', 'conta', 'drive']

// Um roteador sobre os lugares da sessão. Todos respondem à mesma interface do adaptador do Drive.
export class Biblioteca {
  constructor({ lugares, padrao, kv, avisar }) {
    this.lugares = lugares
    this.padrao = padrao
    this.kv = kv
    this.avisar = avisar
  }

  #lugar(nome) {
    const lugar = this.lugares[nome]
    if (!lugar) throw ausente()
    return lugar
  }

  async #localizar(id) {
    for (const nome of ORDEM) {
      if (await this.lugares[nome]?.tem(id)) return this.lugares[nome]
    }
    throw ausente()
  }

  // Pastas do Drive não ficam em cache: o adaptador confirma a existência em cada operação.
  async #lugarDaPasta(id) {
    for (const nome of ORDEM) {
      const lugar = this.lugares[nome]
      if (lugar && (nome === 'drive' || await lugar.temPasta(id))) return [nome, lugar]
    }
    throw ausente()
  }

  async listar() {
    const pastas = [], quadros = []
    let aviso
    for (const nome of ORDEM) {
      const lugar = this.lugares[nome]
      if (!lugar) continue
      try {
        const lista = await lugar.listar()
        pastas.push(...lista.pastas)
        quadros.push(...lista.quadros)
      } catch (erro) {
        if (nome === 'temporario') throw erro
        aviso = erro instanceof Falha ? erro.message : SILENCIO[nome]
      }
    }
    pastas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    quadros.sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm))
    return { quadros, pastas, aviso }
  }

  async ler(id) { return (await this.#localizar(id)).ler(id) }

  #novo(destino, documento, pastaId) {
    const q = { ...validar(documento), id: novoId(), pastaId, armazenamento: destino, atualizadoEm: new Date().toISOString() }
    return this.#lugar(destino).gravar(q, true)
  }

  async #gravar(quadro) {
    const q = { ...quadro, ...validar(quadro), atualizadoEm: new Date().toISOString() }
    return (await this.#localizar(q.id)).gravar(q)
  }

  async criar(documento, pastaId, temporario) {
    const destino = temporario ? 'temporario' : pastaId ? (await this.#lugarDaPasta(pastaId))[0] : this.padrao
    return this.#novo(destino, documento, pastaId)
  }

  async pasta(id, metodo, dados) {
    const nome = metodo === 'DELETE' ? null : nomePasta(dados.nome)
    const lugar = id ? (await this.#lugarDaPasta(id))[1] : this.#lugar(dados.temporaria ? 'temporario' : this.padrao)
    const { pastas } = await lugar.listar()
    if (id && !pastas.some(p => p.id === id)) throw ausente()
    if (nome && pastas.some(p => p.id !== id && p.nome.localeCompare(nome, 'pt-BR', { sensitivity: 'base' }) === 0)) {
      throw new Falha(409, 'Já existe uma pasta com este nome.')
    }
    const pasta = id ? await lugar.alterarPasta(id, nome) : await lugar.criarPasta(nome)
    this.avisar({ tipo: 'lista' })
    return id ? resposta(undefined, 204) : resposta(pasta, 201)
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
      const quadro = await this.#gravar({ ...antes, ...aplicar(antes, operacoes) })
      this.kv.put('aberto', id)
      this.avisar({ tipo: 'operacoes', quadroId: id, operacoes, origem, versao: quadro.versao })
      this.avisar({ tipo: 'lista' })
      return resposta({ quadro, operacoes })
    }
    if (sub === 'blocos' && metodo === 'POST' && mcp) {
      if (!ehDocumento(antes.tipo)) throw new Falha(400, 'Este quadro não é um documento.')
      if (dados.versao !== antes.versao) throw new Falha(409, DOCUMENTO_MUDOU)
      const q = await this.#gravar({ ...antes, blocos: dados.blocos })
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
      const destino = dados.destino
      const converter = destino != null && antes.armazenamento === 'temporario'
      if (destino != null && (!converter || destino === 'temporario' || !Object.hasOwn(this.lugares, destino))) {
        throw new Falha(401, 'Entre na sua conta antes de salvar este rascunho.')
      }
      let q
      if (converter) {
        if (dados.pastaId && (await this.#lugarDaPasta(dados.pastaId))[0] !== destino) throw ausente()
        q = await this.#novo(destino, antes, dados.pastaId)
        await this.lugares.temporario.apagar(id)
      } else {
        q = await this.#gravar({ ...antes, pastaId: dados.pastaId })
        this.avisar({ tipo: 'salvo', quadroId: id, origem: 'pasta' })
      }
      this.avisar({ tipo: 'lista' })
      return resposta(q)
    }
    if (sub) throw ausente()
    if (metodo === 'GET') return resposta(antes)
    if (metodo === 'PUT') {
      if (dados.id !== id) throw new Falha(400, 'Identificador divergente.')
      if (dados.versao !== antes.versao) throw conflito()
      const q = await this.#gravar({ ...antes, ...validar(dados) })
      this.avisar({ tipo: 'salvo', quadroId: id, origem })
      if (antes.nome !== q.nome) this.avisar({ tipo: 'lista' })
      return resposta(resumir(q))
    }
    if (metodo === 'DELETE') {
      await (await this.#localizar(id)).apagar(id)
      if (this.kv.get('aberto') === id) this.kv.delete('aberto')
      this.avisar({ tipo: 'lista' })
      return resposta(undefined, 204)
    }
    throw ausente()
  }
}

import { Buffer } from 'node:buffer'
import { Falha } from '../../servidor/dados.ts'
import { novoId, resumir } from '../../src/tipos.ts'

const PARTE = 512 * 1024
const MB = 1024 * 1024

export const TEMPORARIO = {
  lugar: 'temporario', itens: 100, bytes: 16 * MB, pastas: 100,
  cheia: 'Baixe ou descarte um dos seus rascunhos para liberar espaço.',
  muitasPastas: 'Limite de pastas temporárias atingido.',
}
export const CONTA = {
  lugar: 'conta', itens: 500, bytes: 100 * MB, pastas: 200,
  cheia: 'Sua conta está cheia. Apague algum item para liberar espaço.',
  muitasPastas: 'Limite de pastas da conta atingido.',
}

export const ausente = () => new Falha(404, 'Quadro ou pasta indisponível nesta sessão.')
const conflito = () => new Falha(409, 'O fluxo mudou em outra tela. Baixe suas alterações antes de reabrir.')

// Quadros e pastas no armazenamento de um Durable Object. O índice permite listar sem ler os desenhos.
// Os blocos mantêm um JSON de 4 MB abaixo do limite individual de uma linha SQLite.
export class Gaveta {
  constructor(storage, limites) {
    this.storage = storage
    this.kv = storage.kv
    this.limites = limites
  }

  #valores(prefix) {
    return Array.from(this.kv.list({ prefix }), ([, item]) => item)
  }

  listar() {
    return { pastas: this.#valores('pasta:'), quadros: this.#valores('resumo:').map(({ dados }) => dados) }
  }

  tem(id) { return !!this.kv.get('resumo:' + id) }
  temPasta(id) { return !!this.kv.get('pasta:' + id) }

  ler(id) {
    const meta = this.kv.get('resumo:' + id)
    if (!meta) throw ausente()
    const blocos = Array.from({ length: meta.partes }, (_, i) => this.kv.get('bloco:' + id + ':' + i))
    return JSON.parse(Buffer.concat(blocos).toString('utf8'))
  }

  apagar(id) {
    const meta = this.kv.get('resumo:' + id)
    if (!meta) throw ausente()
    this.storage.transactionSync(() => {
      for (let i = 0; i < meta.partes; i++) this.kv.delete('bloco:' + id + ':' + i)
      this.kv.delete('resumo:' + id)
    })
  }

  // Sem await entre a conferência da revisão e a escrita: duas sessões da mesma conta não se sobrepõem.
  gravar(quadro, criar = false) {
    const { lugar, itens, bytes, cheia } = this.limites
    const anterior = this.kv.get('resumo:' + quadro.id)
    if (criar ? anterior : anterior?.dados.versao !== quadro.versao) throw anterior ? conflito() : ausente()
    if (quadro.pastaId && !this.temPasta(quadro.pastaId)) throw ausente()
    const q = { ...quadro, armazenamento: lugar, versao: novoId() }
    const dados = Buffer.from(JSON.stringify(q))
    const outros = this.#valores('resumo:').filter(m => m.dados.id !== q.id)
    if (outros.length >= itens || outros.reduce((total, m) => total + m.bytes, dados.length) > bytes) throw new Falha(413, cheia)
    const partes = Math.ceil(dados.length / PARTE)
    this.storage.transactionSync(() => {
      for (let i = 0; i < partes; i++) {
        this.kv.put('bloco:' + q.id + ':' + i, Uint8Array.from(dados.subarray(i * PARTE, (i + 1) * PARTE)))
      }
      for (let i = partes; i < (anterior?.partes ?? 0); i++) this.kv.delete('bloco:' + q.id + ':' + i)
      this.kv.put('resumo:' + q.id, { dados: resumir(q), bytes: dados.length, partes })
    })
    return q
  }

  criarPasta(nome) {
    if (this.#valores('pasta:').length >= this.limites.pastas) throw new Falha(429, this.limites.muitasPastas)
    const pasta = { id: novoId(), nome, armazenamento: this.limites.lugar }
    this.kv.put('pasta:' + pasta.id, pasta)
    return pasta
  }

  alterarPasta(id, nome) {
    const pasta = this.kv.get('pasta:' + id)
    if (!pasta) throw ausente()
    if (nome !== null) {
      this.kv.put('pasta:' + id, { ...pasta, nome })
      return
    }
    if (this.#valores('resumo:').some(m => m.dados.pastaId === id)) throw new Falha(409, 'Mova os quadros antes de remover a pasta.')
    this.kv.delete('pasta:' + id)
  }
}

const METODOS = ['listar', 'tem', 'temPasta', 'ler', 'apagar', 'gravar', 'criarPasta', 'alterarPasta']

// Erros perdem campos próprios na chamada entre objetos. Status e mensagem viajam no resultado.
export function atenderGaveta(gaveta, metodo, args) {
  if (!METODOS.includes(metodo)) throw new Error('Método indisponível.')
  try {
    return { ok: gaveta[metodo](...args) }
  } catch (erro) {
    if (erro instanceof Falha) return { falha: { status: erro.status, mensagem: erro.message } }
    throw erro
  }
}

export function gavetaRemota(stub) {
  const chamar = async (metodo, args) => {
    const r = await stub.executar(metodo, args)
    if (r.falha) throw new Falha(r.falha.status, r.falha.mensagem)
    return r.ok
  }
  return Object.fromEntries(METODOS.map(m => [m, (...args) => chamar(m, args)]))
}

import { DurableObject } from 'cloudflare:workers'
import { Falha, ID } from '../../servidor/dados.ts'
import { Drive } from '../../servidor/drive.ts'
import { ErroOperacao } from '../../src/operacoes.ts'
import { Biblioteca } from './biblioteca.mjs'
import { cadastrar, contaDoLink, entrarComGoogle, entrarComSenha, geracaoAtual, OUTRA_CONTA, pedirRedefinicao, redefinir,
  resumoConta } from './contas.mjs'
import { enviar, redefinicao } from './correio.mjs'
import { atenderGaveta, CONTA, Gaveta, gavetaRemota, TEMPORARIO } from './gaveta.mjs'
import { autorizar, clienteDrive, configurado, identificar } from './google.mjs'
import { acesso, aleatorio, chaveDoLimite, cookie, digest, DURACAO, iguais, lerCorpo, NOVO_ACESSO, origem as origemDe,
  proteger, recuperar, resposta } from './seguranca.mjs'

const INICIAR = '/api/sessao'
const VOLTAR = '/api/google/retorno'
const EVENTOS = '/api/eventos'
const INVALIDA = 'A conexão MCP expirou. Gere outra chave no Rabiscaí.'
const CONFERIR_CONTA = 60_000
const LIMITADAS = /^\/api\/conta\/(?:cadastrar|entrar|esqueci|link|redefinir)$/
const vazio = () => resposta(undefined, 204)

function falhar(erro) {
  if (erro instanceof Falha) return resposta({ erro: erro.message }, erro.status)
  if (erro instanceof ErroOperacao) return resposta({ erro: erro.message }, 400)
  // Sem cabeçalhos, URL, dados do desenho ou resposta do provedor.
  console.error(JSON.stringify({ evento: 'falha_fluxos', tipo: erro?.name ?? 'Erro' }))
  return resposta({ erro: 'Não foi possível concluir a operação. Tente de novo.' }, 502)
}

async function rotear(req, env, ctx) {
  const { pathname, origin } = new URL(req.url)
  const ORIGEM = origemDe(env)
  if (origin !== ORIGEM) return resposta(undefined, 403)
  const metodo = req.method
  if (pathname === '/healthz' && ['GET', 'HEAD'].includes(metodo)) {
    return resposta({ ok: true, google: configurado(env) })
  }
  if (!/^\/api\/(sessao|biblioteca|aberto|eventos|mcp|google\/(?:entrar|retorno)|conta\/(?:cadastrar|entrar|sair|esqueci|link|redefinir)|(?:quadros|pastas)(?:\/[a-z0-9-]{1,64}(?:\/(?:mover|operacoes|mostrar|blocos))?)?)$/.test(pathname)) {
    return resposta(undefined, 404)
  }
  if (!['GET', 'PUT', 'POST', 'DELETE'].includes(metodo)) return resposta(undefined, 405)
  const credencial = acesso(req)
  const mcp = !!credencial?.mcp
  const tela = req.headers.get('x-origem') ?? ''
  const origem = req.headers.get('Origin')
  if (req.headers.has('x-fluxos-sessao')) return resposta(undefined, 403)
  if (mcp) {
    const leitura = metodo === 'GET' && /^\/api\/(?:aberto|pastas|quadros(?:\/[a-z0-9-]{1,64})?)$/.test(pathname)
    const escrita = metodo === 'POST' && /^\/api\/(?:pastas|quadros(?:\/[a-z0-9-]{1,64}\/(?:operacoes|mover|mostrar|blocos))?)$/.test(pathname)
    if (tela !== 'mcp' || origem || (!leitura && !escrita)) return resposta(undefined, 403)
  } else {
    const callback = pathname === VOLTAR && metodo === 'GET'
    if (origem && origem !== ORIGEM) return resposta(undefined, 403)
    if (!callback && req.headers.get('sec-fetch-site') === 'cross-site') return resposta(undefined, 403)
    if (!callback && pathname !== EVENTOS && !/^tela-[a-z0-9-]{1,64}$/.test(tela)) return resposta(undefined, 403)
    if (metodo !== 'GET' && origem !== ORIGEM) return resposta(undefined, 403)
    if (/\/(?:operacoes|blocos)$/.test(pathname)) return resposta(undefined, 403)
    if (pathname === EVENTOS && (origem !== ORIGEM || metodo !== 'GET' || req.headers.get('Upgrade')?.toLowerCase() !== 'websocket')) {
      return resposta(undefined, 403)
    }
  }
  if (metodo !== 'GET' && req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return resposta(undefined, 415)
  if (LIMITADAS.test(pathname) && !(await env.LIMITE.limit({ key: chaveDoLimite(req.headers.get('CF-Connecting-IP')) })).success) {
    return resposta({ erro: 'Muitas tentativas. Espere um minuto e tente de novo.' }, 429)
  }
  if (credencial) {
    const sessao = ctx.exports.SessaoFluxos.getByName(credencial.id)
    const res = pathname === EVENTOS ? await sessao.fetch(req) : await sessao.atender(req)
    if (res.status === 401 && pathname === VOLTAR) {
      return resposta(undefined, 303, { Location: '/?google=expirou' })
    }
    if (res.status !== 401 || mcp || pathname !== INICIAR) return res
  }
  if (pathname === VOLTAR) return resposta(undefined, 303, { Location: '/?google=expirou' })
  if (pathname !== INICIAR || metodo !== 'GET') return resposta({ erro: NOVO_ACESSO }, 401)
  const id = aleatorio()
  const chave = aleatorio()
  await ctx.exports.SessaoFluxos.getByName(id).iniciar(await digest(chave))
  return resposta({ web: true, configurado: configurado(env), conta: null }, 200,
    { 'Set-Cookie': cookie(id, chave) })
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await rotear(request, env, ctx)
    } catch (erro) { return falhar(erro) }
  },
}

export class SessaoFluxos extends DurableObject {
  #fila = Promise.resolve()
  #drive
  #conferida = 0

  get kv() { return this.ctx.storage.kv }

  async iniciar(prova) {
    if (this.kv.get('prova')) throw new Error('Sessão já iniciada.')
    this.kv.put('prova', prova)
    await this.#renovar()
  }

  async #renovar() {
    const prazo = Date.now() + DURACAO
    if (prazo - (this.kv.get('expira') ?? 0) < 60_000) return
    this.kv.put('expira', prazo)
    await this.ctx.storage.setAlarm(prazo)
  }

  async alarm() {
    const prazo = this.kv.get('expira') ?? 0
    if (prazo > Date.now()) return this.ctx.storage.setAlarm(prazo)
    this.#drive = undefined
    this.#fecharTelas()
    await this.ctx.storage.deleteAll()
  }

  #fecharTelas() {
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, 'Sessão atualizada')
  }

  #avisar = evento => {
    const linha = JSON.stringify(evento)
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(linha) } catch { ws.close(1011, 'Reconecte a tela') }
    }
  }

  async #validar(req) {
    const cred = acesso(req)
    if (!cred || (this.kv.get('expira') ?? 0) <= Date.now()) throw new Falha(401, NOVO_ACESSO)
    if (cred.mcp) {
      const salvo = this.kv.get('mcp')
      if (!salvo || salvo.expira <= Date.now()) throw new Falha(401, INVALIDA)
      cred.chave = await recuperar(cred.chave, salvo.envelope, 'mcp')
    }
    if (!iguais(this.kv.get('prova'), await digest(cred.chave))) throw new Falha(401, NOVO_ACESSO)
    await this.#renovar()
    await this.#conferirConta()
    if (cred.mcp && !this.kv.get('conta')) throw new Falha(401, INVALIDA)
    return cred
  }

  // Trocar ou redefinir a senha muda a geração da conta e encerra as outras sessões no próximo minuto.
  async #conferirConta() {
    const conta = this.kv.get('conta')
    if (!conta) {
      if (this.kv.get('google')) this.#encerrarConta()
      return
    }
    if (Date.now() - this.#conferida < CONFERIR_CONTA) return
    const geracao = await geracaoAtual(this.env.USUARIOS, conta.id)
    this.#conferida = Date.now()
    if (geracao !== conta.geracao) this.#encerrarConta()
  }

  #encerrarConta() {
    this.ctx.storage.transactionSync(() => {
      for (const chave of ['conta', 'google', 'mcp', 'login', 'aberto']) this.kv.delete(chave)
    })
    this.#drive = undefined
    this.#fecharTelas()
  }

  // WebSocket de saída com hibernação. Toda edição é validada pela API HTTP.
  async fetch(req) {
    try {
      const cred = await this.#validar(req)
      if (cred.mcp || this.ctx.getWebSockets().length >= 12) return resposta(undefined, 429)
      const [cliente, servidor] = Object.values(new WebSocketPair())
      this.ctx.acceptWebSocket(servidor)
      return new Response(null, { status: 101, webSocket: cliente })
    } catch (erro) { return falhar(erro) }
  }
  webSocketMessage(ws) { ws.close(1008, 'Somente leitura') }
  webSocketClose(ws, codigo) { if (codigo !== 1006) ws.close() }

  // Serialização por sessão inclui as idas ao Drive. Nenhuma outra pessoa espera nesta fila.
  async atender(req) {
    const antes = this.#fila
    const { promise, resolve } = Promise.withResolvers()
    this.#fila = promise
    await antes
    try {
      return await this.#executar(req)
    } catch (erro) { return falhar(erro) }
    finally { resolve() }
  }

  async #conectar(chave, identidade) {
    const google = clienteDrive(this.env, identidade, async tokens => {
      identidade.tokens = tokens
      this.kv.put('google', await proteger(chave, identidade, 'google'))
    })
    return Drive.conectar(google)
  }

  // Todo login e saída troca a chave do cookie. Os rascunhos da sessão continuam.
  // No login com Google, `google` traz a chave nova e o Drive já conectado com ela.
  async #trocarConta(conta = null, google = null) {
    const chave = google?.chave ?? aleatorio()
    const prova = await digest(chave)
    const drive = google?.drive
    if (google) google.identidade.link = drive.link
    const dados = google && await proteger(chave, google.identidade, 'google')
    this.ctx.storage.transactionSync(() => {
      this.kv.delete('mcp')
      this.kv.delete('aberto')
      this.kv.delete('login')
      this.kv.put('prova', prova)
      if (conta) this.kv.put('conta', conta)
      else this.kv.delete('conta')
      if (dados) this.kv.put('google', dados)
      else this.kv.delete('google')
    })
    this.#drive = drive || undefined
    this.#conferida = Date.now()
    this.#fecharTelas()
    return chave
  }

  async #publica(chave) {
    const conta = this.kv.get('conta')
    const salvo = this.kv.get('google')
    const usuario = salvo && await recuperar(chave, salvo, 'google')
    const expira = this.kv.get('mcp')?.expira
    return { web: true, configurado: configurado(this.env), conta: conta ? { nome: conta.nome, email: conta.email } : null,
      acesso: conta?.metodo, googleNaConta: conta?.google || undefined, pastaDrive: usuario?.link,
      mcpExpira: expira > Date.now() ? expira : undefined }
  }

  async #entrar(cred, conta) {
    const chave = await this.#trocarConta(conta)
    return resposta(await this.#publica(chave), 200, { 'Set-Cookie': cookie(cred.id, chave) })
  }

  async #conta(cred, acao, dados) {
    const db = this.env.USUARIOS
    if (acao === 'sair') return resposta(undefined, 204, { 'Set-Cookie': cookie(cred.id, await this.#trocarConta()) })
    // A resposta é a mesma com ou sem conta, e o envio acontece depois dela.
    if (acao === 'esqueci') {
      const pedido = await pedirRedefinicao(db, dados.email)
      if (pedido) {
        const link = origemDe(this.env) + '/#redefinir=' + pedido.token
        this.ctx.waitUntil(enviar(this.env, redefinicao({ ...pedido, link })))
      }
      return resposta(undefined, 202)
    }
    if (acao === 'link') return resposta({ email: (await contaDoLink(db, dados.token)).email })
    if (acao === 'redefinir') {
      // Sem esta conferência, o link trocaria a conta aberta neste navegador sem aviso.
      const atual = this.kv.get('conta')
      if (atual && atual.id !== (await contaDoLink(db, dados.token)).id) throw new Falha(409, OUTRA_CONTA)
      return this.#entrar(cred, resumoConta(await redefinir(db, dados), 'senha'))
    }
    if (this.kv.get('conta')) throw new Falha(409, 'Saia da conta atual antes de entrar em outra.')
    const linha = acao === 'cadastrar' ? await cadastrar(db, dados) : await entrarComSenha(db, dados)
    return this.#entrar(cred, resumoConta(linha, 'senha'))
  }

  async #retorno(cred, params) {
    const login = this.kv.get('login')
    const voltar = (resultado, extras = {}) => resposta(undefined, 303, {
      Location: '/?google=' + resultado + (login?.retorno || ''), ...extras,
    })
    if (!login || login.expira <= Date.now() || !iguais(login.estado, params.get('state'))) return voltar('expirou')
    this.kv.delete('login')
    if (params.has('error') || !params.get('code')) return voltar('cancelado')
    try {
      const identidade = await identificar(this.env, login, params.get('code'))
      // O Drive conecta antes de mexer na conta. Se ele falhar, a senha e o aviso de que ela saiu continuam.
      const chave = aleatorio()
      const drive = await this.#conectar(chave, identidade)
      const { linha, senhaRemovida } = await entrarComGoogle(this.env.USUARIOS, identidade)
      await this.#trocarConta(resumoConta(linha, 'google'), { chave, identidade, drive })
      return voltar(senhaRemovida ? 'senha' : 'ok', { 'Set-Cookie': cookie(cred.id, chave) })
    } catch (erro) {
      const status = erro instanceof Falha ? erro.status : 502
      console.warn(JSON.stringify({ evento: 'login_recusado', status }))
      return voltar(status === 403 ? 'permissao' : status === 409 ? 'outra' : 'falhou')
    }
  }

  async #executar(req) {
    const { pathname, searchParams } = new URL(req.url)
    const cred = await this.#validar(req)
    const metodo = req.method
    if (pathname === VOLTAR && metodo === 'GET') return this.#retorno(cred, searchParams)
    const dados = metodo === 'GET' ? {} : await lerCorpo(req, pathname.startsWith('/api/quadros') ? undefined : 4096)
    if (pathname.startsWith('/api/conta/') && metodo === 'POST' && !cred.mcp) return this.#conta(cred, pathname.slice(11), dados)
    const salvo = this.kv.get('google')
    const conta = this.kv.get('conta')
    if (pathname === '/api/google/entrar' && metodo === 'POST') {
      if (salvo) throw new Falha(409, 'Saia da conta atual antes de conectar outra.')
      const { login, url } = await autorizar(this.env, dados.retorno)
      this.kv.put('login', login)
      return resposta({ url })
    }
    if (pathname === INICIAR && metodo === 'GET') return resposta(await this.#publica(cred.chave))
    if (pathname === '/api/mcp' && conta) {
      if (metodo === 'DELETE') {
        this.kv.delete('mcp')
        return vazio()
      }
      if (metodo === 'POST') {
        const chave = aleatorio()
        const expira = Date.now() + 3_600_000
        this.kv.put('mcp', { expira, envelope: await proteger(chave, cred.chave, 'mcp') })
        return resposta({ token: cred.id + '.' + chave, expira })
      }
    }
    if (pathname === '/api/aberto') {
      if (metodo === 'GET') return resposta({ quadroId: this.kv.get('aberto') ?? null })
      if (metodo === 'POST') {
        if (dados.quadroId != null && (typeof dados.quadroId !== 'string' || !ID.test(dados.quadroId))) throw new Falha(400, 'Quadro inválido.')
        this.kv.put('aberto', dados.quadroId ?? null)
        return vazio()
      }
    }
    if (!/^\/api\/(biblioteca|quadros|pastas)(\/|$)/.test(pathname)) return resposta(undefined, 404)
    if (salvo && !this.#drive) this.#drive = await this.#conectar(cred.chave, await recuperar(cred.chave, salvo, 'google'))
    const lugares = { temporario: new Gaveta(this.ctx.storage, TEMPORARIO), drive: this.#drive,
      conta: conta && gavetaRemota(this.ctx.exports.ContaFluxos.getByName(conta.id)) }
    const padrao = lugares.drive ? 'drive' : lugares.conta ? 'conta' : 'temporario'
    const biblioteca = new Biblioteca({ lugares, padrao, kv: this.kv, avisar: this.#avisar })
    return biblioteca.atender(pathname, metodo, dados, req.headers.get('x-origem'), cred.mcp)
  }
}

// Itens permanentes de uma conta, com o mesmo formato em blocos dos rascunhos.
export class ContaFluxos extends DurableObject {
  #gaveta = new Gaveta(this.ctx.storage, CONTA)
  executar(metodo, args) { return atenderGaveta(this.#gaveta, metodo, args) }
}

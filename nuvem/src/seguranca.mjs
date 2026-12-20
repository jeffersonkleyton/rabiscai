import { Buffer } from 'node:buffer'
import { Falha } from '../../servidor/dados.ts'

const PRODUCAO = 'https://fluxos.prismapps.com.br'
/** O endereço público vem da configuração. Sem ela, vale o de produção. */
export const origem = env => env.ORIGEM || PRODUCAO
export const DURACAO = 12 * 60 * 60 * 1000
export const NOVO_ACESSO = 'A sessão expirou. Recarregue o Rabiscaí para continuar.'
export const aleatorio = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
export const digest = async texto => Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(texto))).toString('base64url')
export const iguais = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
  /^[A-Za-z0-9_-]+$/.test(b) && crypto.subtle.timingSafeEqual(Buffer.from(a), Buffer.from(b))

// Um provedor costuma entregar uma rede /64 inteira a cada cliente IPv6. Contar por endereço deixaria
// uma pessoa trocar de IP a cada tentativa. IPv4 dentro de IPv6 conta como o próprio IPv4.
export function chaveDoLimite(ip) {
  if (!ip) return 'sem-ip'
  if (!ip.includes(':')) return ip
  const endereco = ip.split('%')[0].toLowerCase()
  const ipv4 = /:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(endereco)
  if (ipv4) return ipv4[1]
  const partes = endereco.split('::').map(parte => parte ? parte.split(':') : [])
  const [antes, depois] = partes
  const grupos = depois ? [...antes, ...Array(Math.max(0, 8 - antes.length - depois.length)).fill('0'), ...depois] : antes
  if (partes.length > 2 || grupos.length !== 8 || !grupos.every(g => /^[0-9a-f]{1,4}$/.test(g))) return ip
  return grupos.slice(0, 4).map(g => Number.parseInt(g, 16).toString(16)).join(':') + '::/64'
}

export function acesso(req) {
  if (req.headers.has('Authorization')) {
    const m = /^Bearer ([\w-]{43})\.([\w-]{43})$/.exec(req.headers.get('Authorization'))
    if (!m || req.headers.has('Cookie')) throw new Falha(401, 'Chave do MCP inválida.')
    return { id: m[1], chave: m[2], mcp: true }
  }
  const m = /(?:^|;\s*)__Host-fluxos=([\w-]{43})\.([\w-]{43})(?:;|$)/.exec(req.headers.get('Cookie') ?? '')
  return m ? { id: m[1], chave: m[2], mcp: false } : null
}

export const cookie = (id, chave) => '__Host-fluxos=' + id + '.' + chave + '; Path=/; Secure; HttpOnly; SameSite=Lax'

// A parte secreta do cookie só existe no navegador. As credenciais do Google
// ficam cifradas no objeto da sessão até o logout ou até sua expiração.
const importarChave = chave => crypto.subtle.importKey('raw', Buffer.from(chave, 'base64url'), 'AES-GCM', false, ['encrypt', 'decrypt'])
export async function proteger(chave, valor, uso) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const dados = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: Buffer.from(uso) },
    await importarChave(chave), Buffer.from(JSON.stringify(valor)))
  return { iv, dados }
}
export async function recuperar(chave, envelope, uso) {
  try {
    const dados = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: envelope.iv, additionalData: Buffer.from(uso) },
      await importarChave(chave), envelope.dados)
    return JSON.parse(Buffer.from(dados).toString('utf8'))
  } catch {
    throw new Falha(401, NOVO_ACESSO)
  }
}

export function resposta(dados, status = 200, extras = {}) {
  return new Response(dados === undefined ? null : JSON.stringify(dados), {
    status, headers: {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", ...extras,
    },
  })
}

const excedeu = () => new Falha(413, 'Envie um arquivo de até 4 MB.')

export async function lerCorpo(req, limite = 4 * 1024 * 1024 + 4096) {
  if (!req.body) return {}
  if (Number(req.headers.get('content-length')) > limite) throw excedeu()
  const partes = []
  let total = 0
  for await (const parte of req.body) {
    total += parte.byteLength
    if (total > limite) throw excedeu()
    partes.push(parte)
  }
  try {
    const valor = JSON.parse(Buffer.concat(partes).toString('utf8') || '{}')
    if (valor && typeof valor === 'object' && !Array.isArray(valor)) return valor
  } catch { /* O erro abaixo não inclui o documento enviado. */ }
  throw new Falha(400, 'JSON inválido.')
}

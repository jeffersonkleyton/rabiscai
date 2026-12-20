import { Miniflare } from 'miniflare'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export const site = 'https://fluxos.prismapps.com.br'

// Faz o papel do binding send_email: guarda as mensagens para o teste ler e pode simular uma falha.
const CORREIO = `
import { WorkerEntrypoint } from 'cloudflare:workers'
const caixa = []
let falhar = false
export class Correio extends WorkerEntrypoint {
  async send(mensagem) {
    if (falhar) throw Object.assign(new Error('Falha simulada'), { code: 'E_DELIVERY_FAILED' })
    caixa.push(mensagem)
    return { messageId: crypto.randomUUID() }
  }
}
export default {
  async fetch(req) {
    if (req.method === 'PUT') falhar = (await req.text()) === 'falhar'
    return Response.json(caixa.splice(0))
  },
}`

async function migrar(db, nome) {
  const sql = await readFile(new URL('../migrations/' + nome, import.meta.url), 'utf8')
  const comandos = sql.replace(/^--.*$/gm, '').split(/;\s*$/m).map(c => c.trim()).filter(Boolean)
  await db.batch(comandos.map(c => db.prepare(c)))
}

/** `antes` recebe o banco com o esquema antigo, para conferir a migração de cadastros existentes. */
export async function simular(handler, antes) {
  const raiz = resolve('.cloudflare/output/v1/workers/default')
  const { name, compatibilityDate, compatibilityFlags, exports } = JSON.parse(await readFile(raiz + '/worker.config.json'))
  const contents = await readFile(raiz + '/bundle/index.js', 'utf8')
  const registros = []
  const mf = new Miniflare({
    cf: false, logRequests: false, enableDevRegistry: false,
    handleStructuredLogs: ({ level, message }) => registros.push({ level, message }),
    workers: [{
      config: {
        name, compatibilityDate, compatibilityFlags, exports,
        manifest: { mainModule: 'index.js', modulesRoot: raiz + '/bundle', modules: { 'index.js': { type: 'esm', contents } } },
        env: {
          USUARIOS: { type: 'd1', id: 'teste-isolado' },
          GOOGLE_CLIENT_ID: { type: 'text', value: 'fluxos.example.test' },
          GOOGLE_CLIENT_SECRET: { type: 'text', value: 'ficticio' },
          LIMITE: { type: 'rate-limit', namespace: '1001', simple: { limit: 10, period: 60 } },
          EMAIL: { type: 'worker', worker: 'correio', exportName: 'Correio' },
          EMAIL_REMETENTE: { type: 'text', value: 'nao-responda@example.test' },
        },
      },
      dev: { outboundService: { type: 'fetcher', handler } },
    }, {
      config: {
        name: 'correio', compatibilityDate,
        manifest: { mainModule: 'correio.js', modulesRoot: raiz, modules: { 'correio.js': { type: 'esm', contents: CORREIO } } },
      },
    }],
  })
  try {
    const db = await mf.getD1Database('USUARIOS')
    await migrar(db, '0001_usuarios.sql')
    await antes?.(db)
    await migrar(db, '0002_contas.sql')
    return { mf, db, registros }
  } catch (erro) {
    await mf.dispose()
    throw erro
  }
}

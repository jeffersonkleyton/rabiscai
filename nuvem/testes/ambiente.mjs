import { Miniflare } from 'miniflare'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export const site = 'https://fluxos.prismapps.com.br'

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
  const mf = new Miniflare({
    cf: false, logRequests: false, enableDevRegistry: false,
    workers: [{
      config: {
        name, compatibilityDate, compatibilityFlags, exports,
        manifest: { mainModule: 'index.js', modulesRoot: raiz + '/bundle', modules: { 'index.js': { type: 'esm', contents } } },
        env: {
          USUARIOS: { type: 'd1', id: 'teste-isolado' },
          GOOGLE_CLIENT_ID: { type: 'text', value: 'fluxos.example.test' },
          GOOGLE_CLIENT_SECRET: { type: 'text', value: 'ficticio' },
        },
      },
      dev: { outboundService: { type: 'fetcher', handler } },
    }],
  })
  try {
    const db = await mf.getD1Database('USUARIOS')
    await migrar(db, '0001_usuarios.sql')
    await antes?.(db)
    await migrar(db, '0002_contas.sql')
    return { mf, db }
  } catch (erro) {
    await mf.dispose()
    throw erro
  }
}

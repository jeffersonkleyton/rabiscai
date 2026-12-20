import { Miniflare } from 'miniflare'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export const site = 'https://fluxos.prismapps.com.br'

export async function simular(handler) {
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
    const sql = await readFile(new URL('../migrations/0001_usuarios.sql', import.meta.url), 'utf8')
    await db.prepare(sql).run()
    return { mf, db }
  } catch (erro) {
    await mf.dispose()
    throw erro
  }
}

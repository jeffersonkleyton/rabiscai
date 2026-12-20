import { bindings, defineConfig, exports } from 'cf/config'
import * as entrypoint from './src/worker.mjs' with { type: 'cf-worker' }

export default defineConfig({
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
  worker: {
    name: 'rabiscai',
    entrypoint,
    compatibilityDate: '2026-12-19',
    compatibilityFlags: ['nodejs_compat'],
    workersDev: false,
    previewUrls: false,
    domains: [process.env.RABISCAI_DOMINIO!],
    assets: { runWorkerFirst: ['/api/*', '/healthz'] },
    env: {
      USUARIOS: bindings.d1({ id: process.env.RABISCAI_D1_ID! }),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
    },
    exports: {
      SessaoFluxos: exports.durableObject({ storage: 'sqlite' }),
      ContaFluxos: exports.durableObject({ storage: 'sqlite' }),
    },
    // Não registrar URLs de OAuth e dados pessoais em logs automáticos.
    observability: {
      enabled: true,
      logs: { enabled: true, invocationLogs: false },
      traces: { enabled: true, persist: false, headSamplingRate: 0 },
    },
  },
})

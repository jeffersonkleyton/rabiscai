import cloudflare from '@cloudflare/oxlint-config'
import { defineConfig } from 'oxlint'

export default defineConfig({
  extends: [cloudflare],
  options: { ...cloudflare.options, typeAware: false, typeCheck: false },
  env: cloudflare.env,
  globals: { WebSocketPair: 'readonly' },
  rules: {
    // Mesmo estilo de controles e exceções dos módulos compartilhados do Fluxos.
    curly: ['error', 'multi-line'],
    eqeqeq: ['error', 'always', { null: 'ignore' }],
    'unicorn/catch-error-name': ['error', { name: 'erro' }],
    '@nkzw/no-instanceof': 'off',
    'no-console': ['error', { allow: ['warn', 'error'] }],
  },
  ignorePatterns: cloudflare.ignorePatterns,
})

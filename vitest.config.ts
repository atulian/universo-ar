import { defineConfig } from 'vitest/config'

export default defineConfig({
  define: { __LOCAL_SERVER__: 'false', __P2P__: 'false', __INLINE_MODELS__: 'false' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 20000 },
})

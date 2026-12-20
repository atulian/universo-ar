import { defineConfig } from 'vitest/config'

export default defineConfig({
  define: { __LOCAL_SERVER__: 'false' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 20000 },
})

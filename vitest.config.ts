import { defineConfig } from 'vitest/config'
import unyaml from '@cordisjs/unyaml/vite'

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  // The ui-client entry imports its locale .yml files, which supply the host controls' labels the client tests query.
  plugins: [unyaml()],
  test: { include: ['tests/**/*.test.{ts,tsx}'], testTimeout: 30000, fileParallelism: false }
})

import { defineConfig } from 'vitest/config'
import dotenv from 'dotenv'

dotenv.config()

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'jsdom',
    include: [
      'tests/unit/**/*.test.ts',
      'tests/unit/**/*.test.tsx',
      'tests/integration/**/*.test.ts',
      'src/**/*.test.ts',
    ],
    globals: false,
    maxWorkers: 6,
    // Hang detectors, not performance assertions: DB and jsdom cases outlast
    // the 5s and 10s defaults when the machine is busy with dev servers.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})

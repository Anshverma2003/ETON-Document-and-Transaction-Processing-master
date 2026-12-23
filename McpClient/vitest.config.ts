import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: [
        'Application/**/*.ts',
        'api/**/*.ts',
        'infrastructure/**/*.ts',
        'utilities/**/*.ts',
        'app.ts',
      ],
      exclude: [
        'tests/**',
        'node_modules/**',
        'dist/**',
        'Application/interface/**',
        'Application/dtos/**',
        'utilities/prompts.ts',
      ],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
  resolve: {
    extensionAlias: {
      '.js': ['.ts', '.js'],
    },
  },
})

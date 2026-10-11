import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // todos os arquivos escrevem no mesmo SQLite de arquivo; em paralelo dao EBUSY
    fileParallelism: false,
    setupFiles: ['./vitest.setup.js']
  }
});
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    // `globals: true` engancha el auto-cleanup de @testing-library/react entre tests.
    // Sin esto el DOM se acumula de un test a otro y produce fallos fantasma:
    // una consulta encuentra dos coincidencias del mismo texto y revienta.
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/setupTests.ts'],
  },
})

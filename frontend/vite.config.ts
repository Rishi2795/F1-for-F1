import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import vercel from './vercel.json'
import { withData } from './vite.data'

// `vite preview` (and so every browser test) sends the same security headers as the live site, so a page that breaks the policy
// fails here first. Two differences: a local API is allowed where one is used, and there is no https to upgrade to.
const previewHeaders = Object.fromEntries(
  vercel.headers[0].headers.map(({ key, value }) => [
    key,
    value.replace("connect-src 'self'", `connect-src 'self' ${process.env.PREVIEW_API ?? ''}`.trim()).replace('; upgrade-insecure-requests', ''),
  ]),
)

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), withData()],
  preview: { headers: previewHeaders },
  test: {
    // Unit tests live next to the code. The Playwright browser tests in e2e/ have their own runner
    // (`npm run e2e`) and must never be picked up here.
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
  },
  build: {
    rollupOptions: {
      output: {
        // Keep big third-party libraries in their own long-cached chunks.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          motion: ['framer-motion'],
        },
      },
    },
  },
})

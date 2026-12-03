import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const { API_TARGET } = loadEnv(mode, process.cwd(), 'API_TARGET')
  const proxy = {
    target: API_TARGET || 'http://127.0.0.1:5001',
    changeOrigin: true,
    configure(server) {
      server.on('error', (_error, _request, response) => {
        if (!response || response.headersSent || response.writableEnded) return
        response.writeHead(502, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ error: 'Cannot reach the AgriLoop server. Try again shortly.' }))
      })
    }
  }

  return {
    plugins: [react()],
    server: {
      port: 3000,
      strictPort: true,
      proxy: {
        '^/api(?:[/?]|$)': proxy,
        '^/uploads(?:[/?]|$)': proxy
      }
    },
    preview: { port: 3000 },
    // The on-device AI runs in a module Web Worker (utils/visionWorker.js).
    worker: { format: 'es' }
  }
})

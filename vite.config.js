import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { garminMiddleware } from './server/garmin.js'

export default defineConfig(({ mode }) => {
  // Load all .env values (not only VITE_*) for the server. Only VITE_* values
  // are exposed to the browser, so GARMIN_API_KEY stays on the server.
  const env = loadEnv(mode, process.cwd(), '')

  const garminApi = {
    name: 'garmin-api',
    configureServer(server) {
      server.middlewares.use(garminMiddleware(env))
    },
    configurePreviewServer(server) {
      server.middlewares.use(garminMiddleware(env))
    },
  }

  return {
    plugins: [react(), garminApi],
    server: { port: 5173, strictPort: true },
    preview: { port: 5173, strictPort: true },
  }
})

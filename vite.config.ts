import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createReadStream, readdirSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'

const dictionary = new URL('./node_modules/@sglkc/kuromoji/dict/', import.meta.url)
const dictionaryPath = '/lyric-dictionary/'
const dictionaryFiles = readdirSync(dictionary).filter(name => name.endsWith('.dat.gz'))

// Kuromoji decompresses the dictionary itself. Serve the gzip bytes as data.
function serveDictionary(request: IncomingMessage, response: ServerResponse, next: () => void) {
  const filename = request.url?.slice(dictionaryPath.length)
  if (!request.url?.startsWith(dictionaryPath) || !filename || !dictionaryFiles.includes(filename)) return next()
  const stream = createReadStream(new URL(filename, dictionary))
  stream.on('error', () => { response.statusCode = 404; response.end() })
  response.setHeader('Content-Type', 'application/octet-stream')
  stream.pipe(response)
}

export default defineConfig({
  plugins: [react(), {
    name: 'lyric-dictionary',
    configureServer(server) { server.middlewares.use(serveDictionary) },
    configurePreviewServer(server) { server.middlewares.use(serveDictionary) },
    generateBundle() {
      for (const file of dictionaryFiles) {
        this.emitFile({ type: 'asset', fileName: dictionaryPath.slice(1) + file, source: readFileSync(new URL(file, dictionary)) })
      }
    },
  }],
  optimizeDeps: { include: ['@sglkc/kuromoji', 'es-hangul', 'pinyin-pro', 'wanakana'] },
  worker: { format: 'es' },
  base: './', server: { port: 5173, strictPort: true }, build: { target: 'es2022' },
})

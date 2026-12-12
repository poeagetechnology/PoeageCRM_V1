// Starts the web app's dev server for the browser test. Environment files are read
// from an empty directory, so the developer's .env.local cannot point it anywhere
// else: only the VITE_* variables in this process apply.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from '../../node_modules/vite/dist/node/index.js'

// A lower-case drive letter would make the dev server serve one source file under two
// addresses, giving the test its own second copy of the app's modules.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  .replace(/^[a-z]:/, (drive) => drive.toUpperCase())
const [port, scratch] = process.argv.slice(2)

const server = await createServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  envDir: scratch,
  cacheDir: path.join(scratch, 'vite-cache'),
  server: { port: Number(port), strictPort: true },
})
await server.listen()
process.stdout.write('vite_ready\n')

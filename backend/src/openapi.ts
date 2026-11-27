// Writes openapi.json. Needs no credentials: nothing is read from Firebase.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createApp, openApiDocument } from './bootstrap'
import { loadConfig } from './config/config'

async function main() {
  process.env.LOG_LEVEL = 'silent'
  const app = await createApp(loadConfig({ NODE_ENV: 'development', FIREBASE_PROJECT_ID: 'demo-poeagecrm' }))
  const document = openApiDocument(app)
  const target = resolve(process.cwd(), 'openapi.json')
  writeFileSync(target, JSON.stringify(document, null, 2))
  process.stdout.write(`Wrote ${Object.keys(document.paths).length} paths to ${target}\n`)
  await app.close()
}

main().catch((error) => {
  process.stderr.write(`${error}\n`)
  process.exit(1)
})

import { createApp } from './bootstrap'
import { describeError, log } from './common/logger'
import { loadConfig } from './config/config'

async function main() {
  const config = loadConfig()
  const app = await createApp(config)
  await app.listen(config.port)
  log('info', 'api_listening', { port: config.port, projectId: config.projectId, emulators: config.usingEmulators })
}

main().catch((error) => {
  log('error', 'api_start_failed', { error: describeError(error) })
  process.exit(1)
})

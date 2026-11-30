// Runs compiled node:test files for one suite ("unit", "integration" or "e2e").
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const suite = process.argv[2]
if (!['unit', 'integration', 'e2e'].includes(suite)) {
  console.error('Usage: node scripts/run-tests.js <unit|integration|e2e>')
  process.exit(1)
}

const dir = path.resolve(__dirname, '..', 'dist-test', 'test', suite)
const only = process.argv[3]
const files = fs.readdirSync(dir)
  .filter((f) => f.endsWith('.test.js') && (!only || f.includes(only)))
  .map((f) => path.join(dir, f))

if (!files.length) {
  console.error(`No ${suite} tests found in ${dir}`)
  process.exit(1)
}

// Integration and browser suites share one emulator, so run files one at a time.
const args = ['--test', '--test-reporter=spec']
if (suite !== 'unit') args.push('--test-concurrency=1', '--test-force-exit')
const run = spawnSync(process.execPath, [...args, ...files], { stdio: 'inherit', env: process.env })
process.exit(run.status ?? 1)

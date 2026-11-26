// Compiles with the @nestjs/swagger transformer so DTO schemas in OpenAPI are
// generated from the TypeScript types and class-validator decorators.
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const { before } = require('@nestjs/swagger/plugin')

const root = path.resolve(__dirname, '..')
const configFile = process.argv[2] || 'tsconfig.build.json'

const parsed = ts.getParsedCommandLineOfConfigFile(path.join(root, configFile), {}, {
  ...ts.sys,
  onUnRecoverableConfigFileDiagnostic: (d) => {
    throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'))
  },
})

fs.rmSync(parsed.options.outDir, { recursive: true, force: true })

const program = ts.createProgram(parsed.fileNames, parsed.options)
const transformer = before({ classValidatorShim: true, dtoFileNameSuffix: ['.dto.ts'] }, program)
const result = program.emit(undefined, undefined, undefined, false, { before: [transformer] })
const diagnostics = ts.getPreEmitDiagnostics(program).concat(result.diagnostics)

if (diagnostics.length) {
  process.stdout.write(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => root,
    getCanonicalFileName: (f) => f,
    getNewLine: () => '\n',
  }))
  process.exit(1)
}

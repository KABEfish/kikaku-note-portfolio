import '../runtime.mjs'
import { readdirSync, mkdtempSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
const env = { ...process.env, TEMP: mkdtempSync(join(tmpdir(), 'kikaku-ci-')) }
delete env.OPENAI_API_KEY
delete env.KIKAKU_DB
delete env.NODE_PATH
function run(args, timeout = 90000) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', timeout, env })
  if (result.error) console.error(result.error.message)
  return result.status === 0
}
const quick = process.argv.includes('--quick')
const sources = ['.', 'src/ai', 'src/mock', 'src/output', 'scripts', 'tests'].flatMap((d) =>
  readdirSync(d)
    .filter((f) => /\.[cm]?js$/.test(f))
    .map((f) => join(d, f)),
)
for (const file of sources) if (!run(['--check', file])) process.exit(1)
if (!quick && !run(['offline.mjs'])) process.exit(1)
const tests = readdirSync('tests').filter(
  (f) => f.endsWith('.mjs') || (!quick && f.endsWith('.cjs')),
)
const failures = []
for (const file of tests) {
  console.log('TEST', file)
  // Phase 1 runs multiple full browser scenarios in one process.
  const timeout = file === 'phase1.cjs' ? 150000 : undefined
  if (!run([resolve('tests', file)], timeout)) failures.push(file)
}
console.log(tests.length - failures.length + '/' + tests.length + ' passed', ...failures)
if (failures.length) process.exitCode = 1

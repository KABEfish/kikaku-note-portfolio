import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
if (Number(process.versions.node.split('.')[0]) < 24) {
  const config = new URL('./node-path.local', import.meta.url)
  const bin = existsSync(config) ? readFileSync(config, 'utf8').trim() : ''
  if (process.env.KIKAKU_NODE_RESTARTED || !isAbsolute(bin) || !existsSync(bin)) {
    console.error('Node.js 24 以上が必要です。node -v と PATH を確認してください。')
    process.exit(1)
  }
  const run = spawnSync(bin, process.argv.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, KIKAKU_NODE_RESTARTED: '1' },
  })
  if (run.error) console.error(run.error.message)
  process.exit(run.status ?? 1)
}

import { existsSync, statSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const local = (name) => fileURLToPath(new URL('../' + name, import.meta.url))
const bundle = local('dist/ui.js')
const components = readdirSync(local('src'), { recursive: true })
  .filter((name) => /\.(?:tsx?|m?js)$/.test(name))
  .map((name) => 'src/' + name)
if (
  !existsSync(bundle) ||
  [...components, 'app.js', 'vite.config.mjs', 'package-lock.json', 'tsconfig.json'].some(
    (name) => statSync(local(name)).mtimeMs > statSync(bundle).mtimeMs,
  )
) {
  const { build } = await import('vite')
  await build({ root: local('.'), logLevel: 'warn' })
}

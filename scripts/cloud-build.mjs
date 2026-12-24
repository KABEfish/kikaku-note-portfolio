import { budgetDefaults, maxReservationYen } from '../src/ai/settings.mjs'
import '../runtime.mjs'
import { build } from 'vite'
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
const outDir = '.wrangler/site'
await build({ build: { outDir, emptyOutDir: true } })
for (const file of ['style.css', 'login.js']) copyFileSync(file, outDir + '/' + file)
const trial = readFileSync('cloud/trial.html', 'utf8')
  .replace('{{maxReservationYen}}', String(maxReservationYen))
  .replace('{{yen}}', String(budgetDefaults.yen))
writeFileSync(outDir + '/trial.html', trial)
let page = readFileSync('index.html', 'utf8').replace('<html ', '<html data-cloud="owner" ')
for (const file of ['ui.js', 'login.js', 'style.css']) {
  const version = createHash('sha256')
    .update(readFileSync(outDir + '/' + file))
    .digest('hex')
    .slice(0, 12)
  page = page.replace('"/' + file + '"', '"/' + file + '?v=' + version + '"')
}
writeFileSync(outDir + '/index.html', page)

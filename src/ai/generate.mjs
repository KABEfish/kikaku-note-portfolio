import { readFileSync } from 'node:fs'
import { createGenerator } from './generator.mjs'
export { DraftError } from './generator.mjs'
const read = (name) => readFileSync(new URL('../../prompts/' + name, import.meta.url), 'utf8')
export const { generate, requestBody } = createGenerator(
  read('editor.md'),
  JSON.parse(read('response.schema.json')),
)

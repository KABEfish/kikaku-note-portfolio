import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const config = JSON.parse(readFileSync('wrangler.jsonc'))
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
  import instructions from './prompts/editor.md'
  import schema from './prompts/response.schema.json'
  import {createGenerator} from './src/ai/generator.mjs'
  const generator=createGenerator(instructions,schema)
  export default {async fetch(){
    try{
      const result=await generator.generate({message:'test'},'dummy-local-only')
      return new Response(result.answer)
    }catch(e){return new Response(e.message)}
  }}`,
  },
  bundle: true,
  write: false,
  format: 'esm',
  loader: { '.md': 'text' },
})
let calls = 0
const mf = new Miniflare(
  convertV4MiniflareOptions({
    compatibilityDate: config.compatibility_date,
    modules: true,
    script: outputFiles[0].text,
    outboundService: async (req) => {
      calls++
      assert.equal(req.url, 'https://api.openai.com/v1/responses')
      if (calls === 1)
        return new Response(null, {
          status: 307,
          headers: { Location: 'https://redirect.invalid/' },
        })
      const text = JSON.stringify({ answer: 'ok', drafts: [], suggestions: [], question: null })
      return Response.json({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
      })
    },
  }),
)
try {
  const run = async () => await (await mf.dispatchFetch('https://local.invalid/')).text()
  const first = await run()
  console.log('First result:', first, 'intercepted calls:', calls)
  assert.equal(first, 'REDIRECT_BLOCKED')
  assert.equal(calls, 1)
  assert.equal(await run(), 'ok')
  assert.equal(calls, 2)
} finally {
  await mf.dispose()
}

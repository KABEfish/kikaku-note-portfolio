import instructions from '../prompts/editor.md'
import schema from '../prompts/response.schema.json'
import { createGenerator } from '../src/ai/generator.mjs'
import { createWorker } from './worker.mjs'

export default createWorker(createGenerator(instructions, schema))

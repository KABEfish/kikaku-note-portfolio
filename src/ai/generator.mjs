import { localModel, outputTokens } from './settings.mjs'
import { planDrafts } from './policy.mjs'
export class DraftError extends Error {}

export function createGenerator(instructions, schema) {
  const allowed = schema.properties.drafts.items.anyOf.flatMap((s) => s.properties.key.enum)
  // 目次案を他の項目と区別するため、APIとの通信時だけ先頭のキーを chapterKey に変える。
  const responseSchema = structuredClone(schema)
  const chapter = responseSchema.properties.drafts.items.anyOf[1]
  chapter.properties = { chapterKey: chapter.properties.key, value: chapter.properties.value }
  chapter.required = ['chapterKey', 'value']

  function valid(rule, value) {
    if (rule.anyOf) return rule.anyOf.some((x) => valid(x, value))
    const type =
      value === null
        ? 'null'
        : Array.isArray(value)
          ? 'array'
          : Number.isInteger(value)
            ? 'integer'
            : typeof value
    if (![rule.type].flat().includes(type) || (rule.enum && !rule.enum.includes(value)))
      return false
    if (type === 'array') return value.every((x) => valid(rule.items, x))
    if (type === 'object')
      return (
        Object.keys(value).length === rule.required.length &&
        rule.required.every((k) => Object.hasOwn(value, k) && valid(rule.properties[k], value[k]))
      )
    return true
  }
  function requestBody(input, model, limit) {
    return JSON.stringify({
      model,
      store: false,
      instructions,
      input: JSON.stringify(input),
      reasoning: { effort: 'low' },
      max_output_tokens: limit,
      text: {
        format: { type: 'json_schema', name: 'editor_reply', strict: true, schema: responseSchema },
      },
    })
  }
  async function generate(
    input,
    key,
    send = fetch,
    model = localModel,
    limit = outputTokens.create,
    onUsage = () => {},
    onResponse = () => {},
  ) {
    key = key.trim()
    if (!/^[!-~]+$/.test(key)) throw new DraftError('KEY_FORMAT')
    const response = await send('https://api.openai.com/v1/responses', {
      method: 'POST',
      redirect: 'manual',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(60000),
      body: requestBody(input, model, limit),
    }).catch((e) => {
      if (e?.name === 'TimeoutError') throw new DraftError('TIMEOUT')
      if (e?.message?.includes('Invalid redirect value'))
        throw new DraftError('INVALID_REDIRECT_MODE')
      const code = e?.cause?.code
      throw new DraftError(
        [
          'ENOTFOUND',
          'ETIMEDOUT',
          'ECONNRESET',
          'EAI_AGAIN',
          'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
        ].includes(code)
          ? code
          : 'NETWORK',
      )
    })
    onResponse(response.status, response.headers?.get?.('x-request-id'))
    if (response.status >= 300 && response.status < 400) throw new DraftError('REDIRECT_BLOCKED')
    if (!response.ok) {
      const detail = await response.json().catch(() => null)
      const code = detail?.error?.code
      const reason = [
        'invalid_api_key',
        'invalid_json_schema',
        'insufficient_quota',
        'rate_limit_exceeded',
        'model_not_found',
        'unsupported_parameter',
        'invalid_request_error',
      ].includes(code)
        ? code
        : ''
      throw new DraftError('API_' + response.status + (reason ? '_' + reason : ''))
    }
    const result = await response.json().catch(() => {
      throw new DraftError('RESPONSE_JSON')
    })
    if (!result || typeof result !== 'object') throw new DraftError('RESPONSE_JSON')
    onUsage(result.usage, result.model || model)
    if (result.status !== 'completed') throw new DraftError('INCOMPLETE')
    const raw = result.output
      ?.find((x) => x.type === 'message')
      ?.content?.find((x) => x.type === 'output_text')?.text
    if (!raw) throw new DraftError('NO_TEXT')
    let reply
    try {
      reply = JSON.parse(raw)
    } catch {
      throw new DraftError('OUTPUT_JSON')
    }
    if (!valid(responseSchema, reply)) throw new DraftError('SCHEMA')
    reply.drafts = reply.drafts.map((d) =>
      d.chapterKey ? { key: d.chapterKey, value: d.value } : d,
    )
    try {
      planDrafts(reply, {}, {}, allowed)
    } catch {
      throw new DraftError('DRAFT_INVALID')
    }
    return { ...reply, model: result.model || model, usage: result.usage }
  }
  return { requestBody, generate }
}

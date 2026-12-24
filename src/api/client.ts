export type Session = { uid: string; mode: 'mock' | 'live' }
type Failure = 'network' | 'http' | 'invalid-response'

export class ApiError extends Error {
  kind: Failure
  status?: number
  code?: string
  detail?: string

  constructor(kind: Failure, status?: number, code?: string) {
    super(kind)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.code = code
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function createClient(
  session: Pick<Session, 'mode'> & { uid?: string },
  send: typeof fetch = fetch,
) {
  return async function post(path: string, body: object, signal?: AbortSignal): Promise<unknown> {
    // 送信待ちの間に企画が編集されても、このリクエストの内容は変えない。
    const payload = JSON.stringify({ ...body, uid: session.uid, mode: session.mode })
    let response: Response
    try {
      response = await send('/api/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        signal,
      })
    } catch {
      throw new ApiError('network')
    }

    if (!response.ok) {
      // エラー本文の形式にかかわらず、認証切れ・競合の判定にはHTTPステータスを使う。
      const error: unknown = await response.json().catch(() => null)
      const code = isObject(error) && typeof error.code === 'string' ? error.code : undefined
      const failure = new ApiError('http', response.status, code)
      if (isObject(error) && typeof error.message === 'string') failure.detail = error.message
      throw failure
    }
    try {
      return await response.json()
    } catch (error) {
      throw new ApiError(
        error instanceof SyntaxError ? 'invalid-response' : 'network',
        response.status,
      )
    }
  }
}

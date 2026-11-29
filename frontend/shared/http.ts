// 两端共用请求层统一处理会话、CSRF、幂等键和错误响应。
export type Session = { user: string; roles: string[]; csrfToken: string }

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public traceId = '',
    public currentStatus = '',
    public allowedActions: string[] = [],
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

let csrf = ''
let user = ''
const pending = new Map<string, Promise<unknown>>()
const REQUEST_TIMEOUT_MS = 15_000
let transport: typeof fetch = (...args) => fetch(...args)
type RequestKeyStorage = {
  getItem(key: string): string | null | Promise<string | null>
  setItem(key: string, value: string): void | Promise<void>
  removeItem(key: string): void | Promise<void>
}
let requestKeys: RequestKeyStorage | undefined

// 默认沿用浏览器代理；用户端可在启动时注入 Android 请求和存储。
export function configureHttp(options: {
  transport: typeof fetch
  requestKeys: RequestKeyStorage
}) {
  transport = options.transport
  requestKeys = options.requestKeys
}

async function request(path: string, options: RequestInit = {}): Promise<Response> {
  let response: Response
  try {
    response = await transport('/api' + path, {
      ...options,
      credentials: 'include',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    const timeout =
      error instanceof DOMException && ['TimeoutError', 'AbortError'].includes(error.name)
    throw new ApiError(
      timeout ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
      timeout
        ? '请求超时，请稍后重试。未确认的操作会使用原请求号重试。'
        : '暂时无法连接商城服务，请确认服务已启动后重试。',
    )
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new ApiError(
      error?.code || (response.status === 401 ? 'UNAUTHENTICATED' : 'SERVICE_UNAVAILABLE'),
      error?.message ||
        (response.status === 401 ? '登录已过期，请重新登录。' : '商城服务暂时不可用，请稍后重试。'),
      error?.traceId,
      error?.currentStatus,
      error?.allowedActions,
    )
  }
  return response
}

async function jsonResponse<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T
  } catch {
    throw new ApiError('INVALID_RESPONSE', '服务返回了异常内容，请刷新页面后重试。')
  }
}

export async function session(): Promise<Session> {
  const result = await jsonResponse<Session>(await request('/session'))
  if (typeof result.user !== 'string' || !Array.isArray(result.roles) || !result.csrfToken) {
    throw new ApiError('INVALID_RESPONSE', '登录服务响应不完整，请检查商城服务版本。')
  }
  csrf = result.csrfToken
  user = result.user
  return result
}

export async function login(username: string, password: string): Promise<Session> {
  await session()
  await request('/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-XSRF-TOKEN': csrf },
    body: new URLSearchParams({ username, password }),
  })
  return session()
}

export async function logout(): Promise<void> {
  await request('/session/logout', { method: 'POST', headers: { 'X-XSRF-TOKEN': csrf } })
  csrf = ''
  user = ''
}

export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  onRequestKey?: (key: string, storageKey: string) => void | Promise<void>,
): Promise<T> {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const identity = user + ':' + method + ':' + path + ':' + payload
  const storage = requestKeys ?? sessionStorage
  if (method !== 'GET' && pending.has(identity)) return pending.get(identity) as Promise<T>
  const execute = async () => {
    let storageKey = ''
    let key = ''
    if (method !== 'GET') {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity))
      storageKey =
        'tradetrail:pending:' +
        Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
      const previousKey = await storage.getItem(storageKey)
      key = previousKey || crypto.randomUUID()
      if (!previousKey) await storage.setItem(storageKey, key)
      try {
        await onRequestKey?.(key, storageKey)
      } catch (error) {
        if (!previousKey) await storage.removeItem(storageKey)
        throw error
      }
    }
    try {
      const response = await request(path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(method === 'GET' ? {} : { 'X-XSRF-TOKEN': csrf, 'Idempotency-Key': key }),
        },
        body: body === undefined ? undefined : payload,
      })
      const result = response.status === 204 ? undefined : await jsonResponse<T>(response)
      if (storageKey) await storage.removeItem(storageKey)
      return result as T
    } catch (error) {
      const retryable = [
        'NETWORK_ERROR',
        'REQUEST_TIMEOUT',
        'SERVICE_UNAVAILABLE',
        'INTERNAL_ERROR',
        'INVALID_RESPONSE',
      ]
      const sessionNeedsRefresh =
        requestKeys &&
        error instanceof ApiError &&
        ['UNAUTHENTICATED', 'FORBIDDEN'].includes(error.code)
      if (
        storageKey &&
        error instanceof ApiError &&
        !retryable.includes(error.code) &&
        !sessionNeedsRefresh
      )
        await storage.removeItem(storageKey)
      if (error instanceof ApiError && error.code === 'UNAUTHENTICATED')
        window.dispatchEvent(new Event('tradetrail:unauthenticated'))
      throw error
    }
  }
  const promise = execute()
  if (method !== 'GET') pending.set(identity, promise)
  try {
    return await promise
  } finally {
    pending.delete(identity)
  }
}

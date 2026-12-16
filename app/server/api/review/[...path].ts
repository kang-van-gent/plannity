// Agency review portal BFF (growth spec §6): browser → Nuxt → Strapi /api/campboard/review/*.
//  - start:  the link secret from /review/<token> is exchanged for an email code; the secret then lives
//            only in a short-lived HttpOnly cookie (path /api/review), never in page JS or the URL again.
//  - verify: secret (cookie) + code → review session, kept in its own HttpOnly cookie.
//  - other calls forward that session as `x-review-session`; `claim` also forwards the Plannity login.
// Every answer is no-store / no-referrer; nothing here is logged with the secret.
const LINK_COOKIE = 'plannity_review_link'
const SESSION_COOKIE = 'plannity_review'
const ROUTES: Record<string, { method: 'GET' | 'POST' | 'PATCH'; path: (rest: string[]) => string | null }> = {
  start: { method: 'POST', path: () => 'start' },
  verify: { method: 'POST', path: () => 'verify' },
  logout: { method: 'POST', path: () => 'logout' },
  summary: { method: 'GET', path: () => 'summary' },
  applicants: { method: 'GET', path: () => 'applicants' },
  batch: { method: 'POST', path: () => 'applicants/batch' },
  applicant: { method: 'PATCH', path: (r) => (r[0] && /^[\w-]{6,64}$/.test(r[0]) ? `applicants/${r[0]}` : null) },
  claim: { method: 'POST', path: () => 'claim' },
}

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'Referrer-Policy', 'no-referrer')
  setHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  const [name = '', ...rest] = (getRouterParam(event, 'path') ?? '').split('/')
  const route = ROUTES[name]
  const upstreamPath = route?.path(rest)
  if (!route || !upstreamPath || event.method !== route.method) throw createError({ statusCode: 404, data: { error: { code: 'NOT_FOUND', message: 'Not found' } } })
  // CSRF: cookie-authenticated mutations must carry the custom header (cannot be set cross-site without CORS).
  if (event.method !== 'GET' && getHeader(event, 'x-requested-with') !== 'plannity') {
    throw createError({ statusCode: 403, data: { error: { code: 'FORBIDDEN', message: 'CSRF check failed' } } })
  }
  const secure = !import.meta.dev
  const headers: Record<string, string> = { accept: 'application/json', ...traceHeaders(event) }
  const fwd = getHeader(event, 'x-forwarded-for')
  if (fwd) headers['x-forwarded-for'] = fwd
  let body: Record<string, unknown> | undefined
  if (event.method !== 'GET') {
    const raw = ((await readBody<Record<string, unknown>>(event).catch(() => ({}))) ?? {}) as Record<string, unknown>
    const input = (raw.data ?? raw) as Record<string, unknown>
    if (name === 'start') {
      // A fresh link from the URL, or a "send again" that reuses the remembered one.
      const token = typeof input.token === 'string' && input.token ? input.token : getCookie(event, LINK_COOKIE) ?? ''
      body = { token, resend: input.resend === true }
    } else if (name === 'verify') {
      body = { token: getCookie(event, LINK_COOKIE) ?? '', code: String(input.code ?? '') }
    } else {
      body = input
    }
  }
  const session = getCookie(event, SESSION_COOKIE)
  if (session && name !== 'start' && name !== 'verify') headers['x-review-session'] = session
  if (name === 'claim') {
    const jwt = await accessToken(event)
    if (!jwt) throw createError({ statusCode: 401, data: { error: { code: 'UNAUTHENTICATED', message: 'Sign in to Plannity first' } } })
    headers.authorization = `Bearer ${jwt}`
  }
  const search = event.method === 'GET' ? getRequestURL(event).search : ''
  let res
  try {
    res = await $fetch.raw<{ data?: Record<string, unknown>; error?: { code?: string } }>(`${strapiBase(event)}/api/campboard/review/${upstreamPath}${search}`, {
      method: route.method, headers, body: body ? { data: body } : undefined, ignoreResponseError: true,
    })
  } catch {
    throw createError({ statusCode: 503, data: { error: { code: 'PROVIDER_UNAVAILABLE', message: 'API is unavailable' } } })
  }
  setResponseStatus(event, res.status)
  const data = res._data
  if (name === 'start' && res.status < 300 && typeof body?.token === 'string' && body.token) {
    setCookie(event, LINK_COOKIE, body.token, { httpOnly: true, secure, sameSite: 'strict', path: '/api/review', maxAge: 30 * 60 })
  }
  if (name === 'verify' && res.status < 300 && typeof data?.data?.session === 'string') {
    const exp = Date.parse(String(data.data.expiresAt ?? '')) || Date.now() + 3600_000
    setCookie(event, SESSION_COOKIE, data.data.session, { httpOnly: true, secure, sameSite: 'strict', path: '/api/review', maxAge: Math.max(60, Math.floor((exp - Date.now()) / 1000)) })
    deleteCookie(event, LINK_COOKIE, { path: '/api/review' })
    return { data: { expiresAt: data.data.expiresAt } }
  }
  if (name === 'logout' || (res.status === 401 && data?.error?.code === 'REVIEW_SESSION_REQUIRED')) deleteCookie(event, SESSION_COOKIE, { path: '/api/review' })
  if (res.status === 410) deleteCookie(event, LINK_COOKIE, { path: '/api/review' })
  return data
})

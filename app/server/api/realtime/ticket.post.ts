// POST /api/realtime/ticket — a short-lived, single-use ticket for the realtime socket
// (03-notifications.md §6), plus where to connect. The browser never sees the session JWT:
// it sends this ticket as the first socket frame, never in the URL.
export default defineEventHandler(async (event) => {
  if (getHeader(event, 'x-requested-with') !== 'plannity') throw createError({ statusCode: 403, data: { error: { code: 'FORBIDDEN', message: 'CSRF check failed' } } })
  const jwt = await accessToken(event)
  if (!jwt) throw createError({ statusCode: 401, data: { error: { code: 'UNAUTHORIZED', message: 'Sign in first' } } })
  const res = await $fetch.raw<{ data?: { ticket: string; expiresIn: number; path: string } }>(`${strapiBase(event)}/api/realtime/ticket`, {
    method: 'POST', headers: { authorization: `Bearer ${jwt}`, accept: 'application/json', ...traceHeaders(event) }, ignoreResponseError: true,
  }).catch(() => null)
  if (!res || res.status >= 400 || !res._data?.data) throw createError({ statusCode: res?.status === 404 ? 404 : 503, data: { error: { code: 'MODULE_UNAVAILABLE', message: 'Realtime is unavailable' } } })
  const c = useRuntimeConfig(event)
  const base = new URL(String(c.strapiPublicUrl || c.strapiUrl))
  base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
  base.pathname = res._data.data.path
  return { data: { ticket: res._data.data.ticket, expiresIn: res._data.data.expiresIn, url: base.toString() } }
})

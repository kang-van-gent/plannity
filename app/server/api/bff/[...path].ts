// Backend-for-frontend proxy: browser → Nuxt (cookie session) → Strapi (Bearer JWT).
// Only used when NUXT_PUBLIC_DATA_SOURCE=strapi.
export default defineEventHandler(async (event): Promise<unknown> => {
  const path = getRouterParam(event, 'path') ?? ''
  const method = event.method
  if (!/^[\w\-/.]+$/.test(path) || path.includes('..')) throw createError({ statusCode: 400, statusMessage: 'Bad path' })

  // CSRF: cookie-authenticated mutations must carry the custom header (cannot be set cross-site without CORS).
  if (method !== 'GET' && getHeader(event, 'x-requested-with') !== 'plannity') {
    throw createError({ statusCode: 403, data: { error: { code: 'FORBIDDEN', message: 'CSRF check failed' } } })
  }

  const headers: Record<string, string> = { accept: 'application/json', ...traceHeaders(event) }
  const jwt = await accessToken(event)
  if (jwt) headers.authorization = `Bearer ${jwt}`
  // Staff console: the MFA session cookie travels only with admin/* calls, never to other routes.
  const isAdmin = path.startsWith('admin/')
  if (isAdmin) {
    const staff = getCookie(event, STAFF_COOKIE)
    if (staff) headers['x-staff-session'] = staff
    // Background polls (menu badges, live feeds) must not keep an idle console unlocked.
    if (getHeader(event, 'x-staff-background') === '1') headers['x-staff-background'] = '1'
    if (path === 'admin/session/lock') clearStaffCookie(event)
  }
  const idem = getHeader(event, 'idempotency-key')
  if (idem) headers['idempotency-key'] = idem
  // Product analytics: ties server outcomes to the browser's (random, rotating) session id. UUID only.
  const sid = getHeader(event, 'x-analytics-session')
  if (sid && /^[0-9a-f-]{36}$/i.test(sid)) headers['x-analytics-session'] = sid

  let body: string | Uint8Array | undefined
  if (method !== 'GET' && method !== 'HEAD') {
    const ct = getHeader(event, 'content-type') ?? ''
    if (ct.startsWith('multipart/form-data')) {
      // Post image uploads: pass the multipart body through untouched (boundary included).
      body = (await readRawBody(event, false)) ?? undefined
      headers['content-type'] = ct
    } else {
      body = (await readRawBody(event)) ?? undefined
      if (body) headers['content-type'] = 'application/json'
    }
  }
  // Image downloads, chat attachments and private documents are binary; everything else is JSON (CSV export is text).
  const binary = /^contents\/[^/]+\/images\/[^/]+\/download$/.test(path)
    || /^chat\/attachments\/\d+\/file$/.test(path)
    || /^campboard\/creator-docs\/\d+\/file$/.test(path)
    || /^campboard\/doc-requests\/\d+\/files\/\d+$/.test(path)

  const search = getRequestURL(event).search
  const send = () => $fetch.raw<unknown>(`${strapiBase(event)}/api/${path}${search}`, {
    method: method as 'GET',
    headers,
    body,
    ignoreResponseError: true,
    responseType: binary ? 'arrayBuffer' : path.startsWith('contents/export') ? 'text' : 'json',
  })
  try {
    let res = await send()
    // Access token revoked or expired early: renew once and retry.
    if (res.status === 401 && jwt) {
      const fresh = await accessToken(event, { force: true })
      if (fresh) { headers.authorization = `Bearer ${fresh}`; res = await send() }
    }
    setResponseStatus(event, res.status)
    // MFA confirm / unlock return a staff session: keep it in the HttpOnly cookie, never hand it to page JS.
    if (isAdmin && res.status < 300) {
      const d = (res._data as { data?: { staffSession?: string; expiresIn?: number } } | undefined)?.data
      if (d?.staffSession) {
        setStaffCookie(event, d.staffSession, d.expiresIn ?? 1800)
        delete d.staffSession
      }
    }
    // Sliding staff session: Strapi re-signs the token while the console is in use.
    const renewed = isAdmin ? res.headers.get('x-staff-session-renew') : null
    if (renewed && res.status !== 401) {
      const ttl = Number(res.headers.get('x-staff-session-expires-in'))
      setStaffCookie(event, renewed, Number.isFinite(ttl) && ttl > 0 ? ttl : 1800)
    }
    if (isAdmin && res.status === 401) {
      const code = (res._data as { error?: { code?: string } } | undefined)?.error?.code
      if (code === 'STAFF_LOCKED') clearStaffCookie(event)
    }
    // Staff changed a price: the website's cached plan list must not keep showing the old one.
    if (isAdmin && method !== 'GET' && res.status < 300 && path.startsWith('admin/pricing/')) await clearPlansCache()
    // Private files also keep their nosniff + sandbox headers, so an uploaded file can never run as a page.
    for (const h of ['content-type', 'content-disposition', 'cache-control', ...(binary ? ['x-content-type-options', 'content-security-policy'] : [])]) {
      const v = res.headers.get(h)
      if (v) setHeader(event, h, v)
    }
    return binary && res._data instanceof ArrayBuffer ? new Uint8Array(res._data) : res._data
  } catch {
    throw createError({ statusCode: 503, data: { error: { code: 'PROVIDER_UNAVAILABLE', message: 'API is unavailable' } } })
  }
})

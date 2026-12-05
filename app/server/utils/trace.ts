import type { H3Event } from 'h3'

// One request id per incoming request, passed on to Strapi, so the proxy log,
// this Nuxt request and Strapi's `rid=` log line can be matched.
// Uses the proxy's X-Request-Id (nginx: proxy_set_header X-Request-Id $request_id)
// when it is a sane value, else makes one.
const RID = /^[A-Za-z0-9._:-]{8,128}$/

export function requestId(event: H3Event): string {
  const ctx = event.context as { requestId?: string }
  if (!ctx.requestId) {
    const incoming = getHeader(event, 'x-request-id') ?? ''
    ctx.requestId = RID.test(incoming) ? incoming : crypto.randomUUID()
  }
  return ctx.requestId
}

/** Headers to add to every Nuxt → Strapi call. */
export function traceHeaders(event: H3Event): Record<string, string> {
  return { 'x-request-id': requestId(event) }
}

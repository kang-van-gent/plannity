// Echo the request id on every response (see server/utils/trace.ts), so a slow
// request seen in the browser or the proxy log can be found in the Strapi log.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('request', (event) => {
    setHeader(event, 'x-request-id', requestId(event))
  })
})

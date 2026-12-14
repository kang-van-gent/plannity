// The public plan catalog (/api/plans) is cached for a few seconds. A price change in the staff
// console (/admin/pricing, through the BFF) drops this instance's copy at once, so the next page
// render shows the new prices. Other web instances follow when their copy expires (PLANS_CACHE_SECONDS).
export const PLANS_CACHE_SECONDS = 15
// Same key defineCachedEventHandler builds from { name: 'plans', getKey: () => 'v1' }.
const PLANS_CACHE_KEY = '/cache:nitro/handlers:plans:v1.json'

export async function clearPlansCache() {
  await useStorage().removeItem(PLANS_CACHE_KEY).catch(() => {})
}

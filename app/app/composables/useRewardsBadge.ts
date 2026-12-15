import type { RewardSummary } from '~/types/rewards'

/**
 * Rewards menu badge. A number when something is waiting (a reward to get now, or a coupon /
 * trial not used yet); otherwise a "New" pill while a running event hasn't been opened yet.
 * Which events were seen is kept in this browser only (per account); opening Rewards marks
 * every running event as seen. Polls every 5 minutes while the tab is visible.
 */
const POLL_MS = 5 * 60_000
let started = false
let timer: ReturnType<typeof setInterval> | undefined
let offUser: (() => void) | undefined

export function useRewardsBadge() {
  const rw = useRewards()
  const session = useSession()
  const summary = useState<RewardSummary | null>('rw-summary', () => null)
  const seen = useState<string[]>('rw-seen', () => [])
  const storageKey = () => `plannity:rw-seen:${session.user.value?.id ?? 'anon'}`

  const count = computed(() => (summary.value ? summary.value.claimable + summary.value.unused : 0))
  const unseen = computed(() => (summary.value?.live ?? []).filter((id) => !seen.value.includes(id)).length)
  /** Nothing to get, but an event is running that this person hasn't looked at. */
  const fresh = computed(() => count.value === 0 && unseen.value > 0)
  const attention = computed(() => rw.enabled.value && (count.value > 0 || unseen.value > 0))

  function loadSeen() {
    try { seen.value = JSON.parse(localStorage.getItem(storageKey()) ?? '[]') } catch { seen.value = [] }
  }
  async function refresh() {
    if (!import.meta.client || !rw.enabled.value) return
    try { summary.value = await rw.summary() } catch { /* the badge just stays as it was */ }
  }
  /** On the Rewards page: everything running now counts as seen (only live ids are kept). */
  function markSeen() {
    if (!import.meta.client || !summary.value) return
    seen.value = [...summary.value.live]
    try { localStorage.setItem(storageKey(), JSON.stringify(seen.value)) } catch { /* private mode: badge only */ }
  }

  function onVisible() { if (document.visibilityState === 'visible') refresh() }
  function start() {
    if (!import.meta.client || started || !rw.enabled.value) return
    started = true
    loadSeen()
    refresh()
    // Another account signed in on this tab: its own seen list (one watcher for the singleton).
    offUser = watch(() => session.user.value?.id, () => { loadSeen(); refresh() })
    timer = setInterval(() => { if (document.visibilityState === 'visible') refresh() }, POLL_MS)
    document.addEventListener('visibilitychange', onVisible)
  }
  function stop() {
    started = false
    clearInterval(timer)
    offUser?.(); offUser = undefined
    document.removeEventListener('visibilitychange', onVisible)
  }
  return { enabled: rw.enabled, summary, count, fresh, attention, refresh, markSeen, start, stop }
}

import type { AccountPrefs, AccountType, ActiveView } from '~/types/campboard'

let inflight: Promise<void> | null = null

/**
 * Account types and the hiring/creator view (campboard spec §2). The view is a
 * stored preference only: every action is still authorized by the server.
 */
export function useCampboard() {
  const api = useApi()
  const features = useFeatures()
  const prefs = useState<AccountPrefs | null>('cb-prefs', () => null)
  const enabled = computed(() => features.campboard)

  async function load(force = false) {
    if (!enabled.value || (prefs.value && !force)) return
    inflight ??= api.campboard.prefs().then((p) => { prefs.value = p }).finally(() => { inflight = null })
    return inflight
  }
  async function update(patch: Partial<Omit<AccountPrefs, 'marketplaceTermsVersion'>>) {
    prefs.value = await api.campboard.updatePrefs(patch)
    return prefs.value
  }

  const isCreator = computed(() => !!prefs.value?.accountTypes.includes('creator'))
  const view = computed<ActiveView>(() => (isCreator.value ? prefs.value?.activeView ?? 'hiring' : 'hiring'))
  /** Ask once, never block: shown until answered or skipped. */
  const needsOnboarding = computed(() => enabled.value && !!prefs.value && !prefs.value.onboardingSeenAt)

  async function setView(v: ActiveView) {
    if (v === view.value) return
    await update({ activeView: v })
  }
  async function setTypes(types: AccountType[], primary?: AccountType | null) {
    await update({ accountTypes: types, primaryIntent: primary ?? types[0] ?? null, onboardingSeenAt: prefs.value?.onboardingSeenAt ?? new Date().toISOString() })
  }

  return { prefs, enabled, load, update, isCreator, view, needsOnboarding, setView, setTypes }
}

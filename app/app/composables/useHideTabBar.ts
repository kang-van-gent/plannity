/**
 * Hides the phone tab bar while this page is open (detail, checkout, chat, form flows: mobile
 * spec §2), so the page's own bottom action bar sits on the safe area. Restored on leave.
 * Pass a ref to hide it only while that condition holds.
 */
export function useHideTabBar(when?: Ref<boolean> | (() => boolean)) {
  const hidden = useState<boolean>('tabbar-hidden', () => false)
  const want = () => (when ? !!toValue(when) : true)
  // Applied on mount, not during setup: the previous page's unmount (which clears the flag)
  // can run after this page's setup when navigation goes through Suspense.
  onMounted(() => { hidden.value = want() })
  if (when) watch(when, () => { hidden.value = want() })
  onBeforeUnmount(() => { hidden.value = false })
}

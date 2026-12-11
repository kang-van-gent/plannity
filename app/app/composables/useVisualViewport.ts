/**
 * Tracks the *visual* viewport (what's left above the on-screen keyboard) as CSS vars on <html>:
 * --vvh (height) and --vvt (offset from the layout viewport's top). iOS Safari doesn't shrink
 * 100dvh for the keyboard, so full-screen phone layers (a chat room) size to these instead,
 * which keeps a bottom composer above the keyboard. Removed again when the caller unmounts.
 */
export function useVisualViewport() {
  if (import.meta.server) return
  const root = document.documentElement
  let raf = 0
  const apply = () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      const vv = window.visualViewport
      if (!vv) return
      root.style.setProperty('--vvh', `${Math.round(vv.height)}px`)
      root.style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`)
    })
  }
  onMounted(() => {
    apply()
    window.visualViewport?.addEventListener('resize', apply)
    window.visualViewport?.addEventListener('scroll', apply)
  })
  onBeforeUnmount(() => {
    cancelAnimationFrame(raf)
    window.visualViewport?.removeEventListener('resize', apply)
    window.visualViewport?.removeEventListener('scroll', apply)
    root.style.removeProperty('--vvh')
    root.style.removeProperty('--vvt')
  })
}

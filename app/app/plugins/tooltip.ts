import type { Directive } from 'vue'

/**
 * v-tip — a small styled tooltip for icon-only and compact buttons.
 *
 *   <button v-tip="t('common.close')" :aria-label="t('common.close')">…</button>
 *   <button v-tip="{ text: label, side: 'right' }">…</button>
 *   v-tip="collapsed ? label : null"   ← falsy = no tooltip
 *
 * Shows after a short hover delay (mouse/pen only, never on touch) and right
 * away on keyboard focus; hides on leave, click, blur, Escape, scroll and resize.
 * One shared element for the whole app, placed with position: fixed and
 * flipped/clamped to stay on screen. A native `title` on the same element is
 * removed so two tooltips never show. Text that differs from the element's
 * aria-label is also exposed to screen readers (aria-describedby).
 */
type Side = 'top' | 'bottom' | 'left' | 'right'
export type TipBinding = string | null | undefined | false | { text?: string | null; side?: Side }

interface TipEl extends HTMLElement {
  __tip?: { text: string; side: Side; cleanup: () => void }
}

const SHOW_DELAY = 350
const GAP = 8
const MARGIN = 8

export default defineNuxtPlugin((nuxtApp) => {
  const read = (v: TipBinding): { text: string; side: Side } => {
    if (!v) return { text: '', side: 'top' }
    if (typeof v === 'string') return { text: v, side: 'top' }
    return { text: v.text ?? '', side: v.side ?? 'top' }
  }

  // ---- the shared tooltip element (client only)
  let tip: HTMLDivElement | null = null
  let owner: TipEl | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const TIP_ID = 'app-tooltip'

  function el(): HTMLDivElement {
    if (tip) return tip
    tip = document.createElement('div')
    tip.id = TIP_ID
    tip.className = 'tooltip'
    tip.setAttribute('role', 'tooltip')
    tip.dataset.state = 'closed'
    document.body.appendChild(tip)
    return tip
  }

  function place(target: HTMLElement, side: Side) {
    const t = el()
    const r = target.getBoundingClientRect()
    const w = t.offsetWidth
    const h = t.offsetHeight
    const vw = window.innerWidth
    const vh = window.innerHeight
    // Flip to the other side when there's no room.
    let s = side
    if (s === 'top' && r.top - h - GAP < MARGIN) s = 'bottom'
    else if (s === 'bottom' && r.bottom + h + GAP > vh - MARGIN) s = 'top'
    else if (s === 'left' && r.left - w - GAP < MARGIN) s = 'right'
    else if (s === 'right' && r.right + w + GAP > vw - MARGIN) s = 'left'
    let x: number
    let y: number
    if (s === 'top' || s === 'bottom') {
      x = r.left + r.width / 2 - w / 2
      y = s === 'top' ? r.top - h - GAP : r.bottom + GAP
    } else {
      x = s === 'left' ? r.left - w - GAP : r.right + GAP
      y = r.top + r.height / 2 - h / 2
    }
    const cx = Math.min(Math.max(MARGIN, x), vw - w - MARGIN)
    const cy = Math.min(Math.max(MARGIN, y), vh - h - MARGIN)
    t.style.left = `${Math.round(cx)}px`
    t.style.top = `${Math.round(cy)}px`
    t.dataset.side = s
    // Arrow follows the target's centre even when the box was clamped.
    t.style.setProperty('--arrow-x', `${Math.round(r.left + r.width / 2 - cx)}px`)
    t.style.setProperty('--arrow-y', `${Math.round(r.top + r.height / 2 - cy)}px`)
  }

  function show(target: TipEl) {
    const data = target.__tip
    if (!data?.text || !target.isConnected) return
    const t = el()
    owner = target
    t.textContent = data.text
    t.dataset.state = 'measuring'
    place(target, data.side)
    t.dataset.state = 'open'
    if (data.text !== target.getAttribute('aria-label')) target.setAttribute('aria-describedby', TIP_ID)
  }

  function hide(target?: TipEl | null) {
    clearTimeout(timer)
    if (target && owner !== target) return
    if (owner?.getAttribute('aria-describedby') === TIP_ID) owner.removeAttribute('aria-describedby')
    owner = null
    if (tip) tip.dataset.state = 'closed'
  }

  if (import.meta.client) {
    const hideAll = () => hide()
    window.addEventListener('scroll', hideAll, { capture: true, passive: true })
    window.addEventListener('resize', hideAll, { passive: true })
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideAll() })
    nuxtApp.hook('page:start', hideAll)
  }

  const tipDirective: Directive<TipEl, TipBinding> = {
    mounted(target, binding) {
      const { text, side } = read(binding.value)
      if (target.hasAttribute('title')) target.removeAttribute('title')
      const enter = (e: PointerEvent) => {
        if (e.pointerType === 'touch' || !target.__tip?.text) return
        clearTimeout(timer)
        // Moving between buttons while one is open: switch at once.
        timer = setTimeout(() => show(target), owner ? 0 : SHOW_DELAY)
      }
      const leave = () => hide(target)
      const focus = () => { if (target.matches(':focus-visible')) show(target) }
      target.addEventListener('pointerenter', enter)
      target.addEventListener('pointerleave', leave)
      target.addEventListener('pointerdown', leave)
      target.addEventListener('focus', focus)
      target.addEventListener('blur', leave)
      target.__tip = {
        text, side,
        cleanup: () => {
          target.removeEventListener('pointerenter', enter)
          target.removeEventListener('pointerleave', leave)
          target.removeEventListener('pointerdown', leave)
          target.removeEventListener('focus', focus)
          target.removeEventListener('blur', leave)
        },
      }
    },
    updated(target, binding) {
      if (!target.__tip) return
      if (target.hasAttribute('title')) target.removeAttribute('title')
      const { text, side } = read(binding.value)
      target.__tip.text = text
      target.__tip.side = side
      if (owner === target) { if (text) show(target); else hide(target) }
    },
    beforeUnmount(target) {
      hide(target)
      target.__tip?.cleanup()
      target.__tip = undefined
    },
  }

  nuxtApp.vueApp.directive('tip', tipDirective)
})

declare module 'vue' {
  interface ComponentCustomProperties {
    vTip: Directive<HTMLElement, TipBinding>
  }
}

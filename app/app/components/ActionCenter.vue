<script setup lang="ts">
import { X } from '@lucide/vue'
import { gsap } from 'gsap'
import type { Notice, NoticeType } from '~/composables/useNotify'

// Global feedback layer: animated result cards slide in from the right for
// every action response; confirmations open as a right-side panel.
const { notices, dismiss, confirmReq } = useNotify()
const { t } = useLocale()
const timers = new Map<number, gsap.core.Tween>()
const panelStack = useState<number[]>('panel-stack', () => [])
const vw = ref(1440)
onMounted(() => { vw.value = window.innerWidth; window.addEventListener('resize', onResize) })
onBeforeUnmount(() => window.removeEventListener('resize', onResize))
function onResize() { vw.value = window.innerWidth }
// Sit to the left of an open right-side panel when there is room, so the panel header stays visible.
const offset = computed(() => {
  const w = panelStack.value[panelStack.value.length - 1] ?? 0
  return w && vw.value - w >= 420 ? w + 16 : 0
})

// Countdown ring colour around the close button.
const RING: Record<NoticeType, string> = {
  success: 'text-success', error: 'text-danger', warning: 'text-warning', cancel: 'text-muted', info: 'text-brand-500',
}
const GLOW: Record<NoticeType, string> = {
  success: 'from-success/15', error: 'from-danger/15', warning: 'from-warning/15', cancel: 'from-muted/10', info: 'from-brand-500/15',
}

function byEl(el: Element): Notice | undefined {
  return notices.value.find((n) => n.id === Number((el as HTMLElement).dataset.id))
}

function startTimer(el: HTMLElement, n: Notice) {
  if (n.timeout <= 0) return
  // The ring around the close button drains (pathLength 100) while the notice counts down.
  const ring = el.querySelector('[data-progress]')
  timers.set(n.id, gsap.fromTo(ring, { strokeDashoffset: 0 }, { strokeDashoffset: 100, duration: n.timeout / 1000, ease: 'none', onComplete: () => dismiss(n.id) }))
}

function onEnter(el: Element, done: () => void) {
  const n = byEl(el)
  const node = el as HTMLElement
  if (!n) return done()
  if (prefersReducedMotion()) { startTimer(node, n); return done() }
  const tl = gsap.timeline({ onComplete: () => { startTimer(node, n); done() } })
  const ease = n.type === 'cancel' ? 'power3.out' : 'back.out(1.5)'
  tl.fromTo(node, { x: '115%', rotate: n.type === 'cancel' ? 0 : 5, opacity: 0 }, { x: 0, rotate: 0, opacity: 1, duration: n.type === 'cancel' ? 0.5 : 0.7, ease })
  if (n.type === 'error') tl.to(node, { keyframes: { x: [0, -12, 10, -8, 6, -3, 0] }, duration: 0.5, ease: 'none' }, 0.55)
  if (n.type === 'success') tl.fromTo(node.querySelector('[data-glow]'), { opacity: 0 }, { opacity: 1, duration: 0.4, yoyo: true, repeat: 1 }, 0.4)
  if (n.type === 'warning') tl.to(node, { keyframes: { rotate: [0, -1.5, 1.2, -0.6, 0] }, duration: 0.5, ease: 'none', transformOrigin: '100% 50%' }, 0.55)
}

function onLeave(el: Element, done: () => void) {
  const node = el as HTMLElement
  timers.get(Number(node.dataset.id))?.kill()
  timers.delete(Number(node.dataset.id))
  if (prefersReducedMotion()) return done()
  gsap.to(node, {
    x: '115%', opacity: 0, duration: 0.3, ease: 'power2.in',
    onComplete: () => {
      // Take it out of the flow and let the cards below glide up (FLIP, transforms only).
      const below = Array.from(node.parentElement?.children ?? []).filter((c) => c !== node && (c.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING)) as HTMLElement[]
      const before = below.map((b) => b.getBoundingClientRect().top)
      node.style.display = 'none'
      below.forEach((b, i) => {
        const dy = before[i]! - b.getBoundingClientRect().top
        if (dy) gsap.fromTo(b, { y: dy }, { y: 0, duration: 0.35, ease: 'power3.out', clearProps: 'transform' })
      })
      done()
    },
  })
}

// Touch: swipe a notice to the right to dismiss it.
let swipe: { id: number; x0: number; y0: number; dx: number; lock: boolean; el: HTMLElement } | null = null
function swipeStart(e: PointerEvent, n: Notice) {
  if (e.pointerType === 'mouse' || (e.target as Element).closest('button')) return
  swipe = { id: n.id, x0: e.clientX, y0: e.clientY, dx: 0, lock: false, el: e.currentTarget as HTMLElement }
  pause(n)
}
function swipeMove(e: PointerEvent) {
  if (!swipe) return
  const dx = e.clientX - swipe.x0, dy = e.clientY - swipe.y0
  if (!swipe.lock) {
    if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return }
    if (Math.abs(dx) < 8) return
    swipe.lock = true
    swipe.el.setPointerCapture(e.pointerId)
  }
  swipe.dx = Math.max(-20, dx)
  gsap.set(swipe.el, { x: swipe.dx, opacity: 1 - Math.max(0, swipe.dx) / 260 })
}
function swipeEnd(n: Notice) {
  const s = swipe
  swipe = null
  if (!s) return resume(n)
  if (s.dx > 90) return dismiss(n.id)
  gsap.to(s.el, { x: 0, opacity: 1, duration: 0.3, ease: 'power3.out' })
  resume(n)
}

const pause = (n: Notice) => timers.get(n.id)?.pause()
const resume = (n: Notice) => timers.get(n.id)?.resume()

function runAction(n: Notice) {
  n.action?.handler()
  dismiss(n.id)
}

// --- confirm panel ---------------------------------------------------------
const confirmOpen = computed(() => !!confirmReq.value)
const lastConfirm = shallowRef(confirmReq.value)
watch(confirmReq, (v) => { if (v) lastConfirm.value = v })
const iconType = computed<NoticeType>(() => (lastConfirm.value?.tone === 'danger' || lastConfirm.value?.tone === 'warning' ? 'warning' : 'info'))
const answer = (ok: boolean) => confirmReq.value?.resolve(ok)
</script>

<template>
  <div class="pointer-events-none fixed right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[160] w-[min(390px,calc(100vw-1.5rem))] transition-[right] duration-500 ease-[var(--ease-spring)] sm:right-5 sm:top-5"
    :style="offset ? { right: `${offset}px` } : undefined" aria-live="polite">
    <TransitionGroup :css="false" @enter="onEnter" @leave="onLeave">
      <div v-for="n in notices" :key="n.id" :data-id="n.id" :role="n.type === 'error' ? 'alert' : 'status'"
        class="pointer-events-auto relative mb-3 overflow-hidden rounded-3xl border border-line bg-surface p-4 shadow-panel"
        style="touch-action: pan-y"
        @mouseenter="pause(n)" @mouseleave="resume(n)" @focusin="pause(n)" @focusout="resume(n)"
        @pointerdown="swipeStart($event, n)" @pointermove="swipeMove" @pointerup="swipeEnd(n)" @pointercancel="swipeEnd(n)">
        <span data-glow class="pointer-events-none absolute inset-0 bg-gradient-to-r to-transparent opacity-60" :class="GLOW[n.type]" />
        <div class="relative flex items-start gap-3">
          <ResultIcon :type="n.type" :size="42" :delay="0.3" />
          <div class="min-w-0 flex-1 pt-0.5">
            <p class="font-display text-[0.9375rem] font-semibold leading-snug">{{ n.title }}</p>
            <p v-if="n.message" class="mt-0.5 text-sm leading-relaxed text-muted">{{ n.message }}</p>
            <button v-if="n.action" type="button" class="btn-secondary btn-sm mt-2.5" @click="runAction(n)">{{ n.action.label }}</button>
          </div>
          <button v-tip="t('common.close')" type="button" class="relative -mr-1 -mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg" :aria-label="t('common.close')" @click="dismiss(n.id)">
            <!-- Countdown: the ring drains clockwise from the top until the notice closes itself. -->
            <svg v-if="n.timeout > 0" class="pointer-events-none absolute inset-0 size-8 -rotate-90" viewBox="0 0 32 32" aria-hidden="true">
              <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" stroke-width="2" class="text-line" />
              <circle data-progress cx="16" cy="16" r="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" pathLength="100" stroke-dasharray="100" stroke-dashoffset="0" :class="RING[n.type]" />
            </svg>
            <X class="relative size-4" />
          </button>
        </div>
      </div>
    </TransitionGroup>
  </div>

  <SidePanel :open="confirmOpen" size="sm" :title="lastConfirm?.title" @close="answer(false)">
    <div class="flex flex-col items-center pt-4 text-center">
      <ResultIcon v-if="confirmOpen" :key="lastConfirm?.id" :type="iconType" :size="84" :delay="0.35" />
      <p v-if="lastConfirm?.message" class="mt-5 max-w-sm text-[0.9375rem] leading-relaxed text-muted">{{ lastConfirm.message }}</p>
    </div>
    <dl v-if="lastConfirm?.details?.length" class="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface-2">
      <div v-for="d in lastConfirm.details" :key="d.label" class="flex items-center justify-between gap-4 px-4 py-3 text-sm">
        <dt class="text-muted">{{ d.label }}</dt>
        <dd class="font-semibold" :class="d.emphasis ? 'text-brand-600 dark:text-brand-300 text-base' : ''">{{ d.value }}</dd>
      </div>
    </dl>
    <template #footer>
      <button type="button" class="btn-secondary" @click="answer(false)">{{ lastConfirm?.cancelLabel ?? t('common.cancel') }}</button>
      <button type="button" :class="lastConfirm?.tone === 'danger' ? 'btn-danger' : 'btn-primary'" @click="answer(true)">
        {{ lastConfirm?.confirmLabel ?? t('common.confirm') }}
      </button>
    </template>
  </SidePanel>
</template>

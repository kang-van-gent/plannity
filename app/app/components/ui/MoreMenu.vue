<script setup lang="ts">
import { MoreHorizontal } from '@lucide/vue'
import type { Component } from 'vue'

/**
 * "More actions" button for secondary actions that don't fit a phone's header row (mobile spec §2:
 * one primary action visible, the rest one tap away). Phones: a bottom action sheet over a
 * backdrop; sm+: a small dropdown under the button. Esc, the backdrop or picking an item closes it.
 */
export type MoreMenuItem = { key: string; label: string; icon?: Component; to?: string; danger?: boolean; disabled?: boolean }
const props = defineProps<{ items: MoreMenuItem[]; label?: string; title?: string }>()
const emit = defineEmits<{ select: [key: string] }>()
const { t } = useLocale()
const open = ref(false)
const root = ref<HTMLElement | null>(null)
const list = ref<HTMLElement | null>(null)
const shown = computed(() => props.items.filter(Boolean))

function close() { open.value = false }
function pick(i: MoreMenuItem) {
  if (i.disabled) return
  close()
  if (i.to) navigateTo(i.to)
  else emit('select', i.key)
}
function onKey(e: KeyboardEvent) { if (e.key === 'Escape') close() }
function onDoc(e: PointerEvent) { if (open.value && root.value && !root.value.contains(e.target as Node) && !list.value?.contains(e.target as Node)) close() }
watch(open, (o) => {
  if (!import.meta.client) return
  if (o) {
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDoc)
    window.addEventListener('scroll', close, { passive: true })
    nextTick(() => list.value?.querySelector<HTMLElement>('button:not([disabled])')?.focus())
  } else {
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('pointerdown', onDoc)
    window.removeEventListener('scroll', close)
  }
})
onBeforeUnmount(() => { if (import.meta.client) { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDoc); window.removeEventListener('scroll', close) } })
</script>

<template>
  <div ref="root" class="relative">
    <button type="button" class="btn-secondary h-full min-h-10 px-3" :aria-label="label ?? t('common.more')" :aria-expanded="open" aria-haspopup="menu" @click="open = !open">
      <MoreHorizontal class="size-5" />
    </button>
    <Teleport to="body">
      <Transition enter-active-class="transition duration-200" enter-from-class="opacity-0" leave-active-class="transition duration-150" leave-to-class="opacity-0">
        <div v-if="open" class="fixed inset-0 z-[70] bg-ink/30 backdrop-blur-[2px] sm:hidden" aria-hidden="true" />
      </Transition>
      <Transition enter-active-class="transition duration-200 ease-out" enter-from-class="max-sm:translate-y-full sm:opacity-0 sm:-translate-y-1" leave-active-class="transition duration-150 ease-in" leave-to-class="max-sm:translate-y-full sm:opacity-0">
        <div v-if="open" ref="list" role="menu" :aria-label="title ?? label ?? t('common.more')"
          class="fixed z-[71] border border-line bg-surface shadow-panel max-sm:inset-x-0 max-sm:bottom-0 max-sm:rounded-t-[1.75rem] max-sm:px-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:pt-2 sm:w-64 sm:rounded-2xl sm:p-1.5"
          :style="root && open ? dropdownStyle(root) : undefined">
          <div class="mx-auto mb-2 h-1 w-10 rounded-full bg-line sm:hidden" aria-hidden="true" />
          <p v-if="title" class="px-3 pb-2 text-xs font-bold uppercase tracking-wider text-muted sm:hidden">{{ title }}</p>
          <button v-for="i in shown" :key="i.key" type="button" role="menuitem" :disabled="i.disabled"
            class="flex w-full items-center gap-3 rounded-xl px-3 text-left text-[0.9375rem] font-semibold transition hover:bg-surface-2 disabled:opacity-50 max-sm:min-h-12 sm:py-2 sm:text-sm"
            :class="i.danger ? 'text-danger' : ''" @click="pick(i)">
            <component :is="i.icon" v-if="i.icon" class="size-5 shrink-0 sm:size-4" :class="i.danger ? '' : 'text-muted'" />{{ i.label }}
          </button>
          <button type="button" class="btn-secondary mt-2 w-full sm:hidden" @click="close">{{ t('common.cancel') }}</button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script lang="ts">
// sm+: place the dropdown under the button, right-aligned, kept on screen. Phones use the sheet classes.
function dropdownStyle(el: HTMLElement): Record<string, string> | undefined {
  if (typeof window === 'undefined' || window.matchMedia('(max-width: 639.98px)').matches) return undefined
  const r = el.getBoundingClientRect()
  return { top: `${Math.round(r.bottom + 6)}px`, left: `${Math.round(Math.max(8, Math.min(r.right - 256, window.innerWidth - 264)))}px` }
}
</script>

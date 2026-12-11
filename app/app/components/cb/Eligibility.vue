<script setup lang="ts">
import { CheckCircle2, ChevronRight, CircleDashed } from '@lucide/vue'
import type { Eligibility, EligibilityKey } from '~/types/campboard'

// Server-decided eligibility for one listing. Each missing item links straight to where it's fixed
// (mobile spec §1 "ตั้งใจสมัครแคมเปญ"), carrying `return` so the person comes back to this listing.
const props = defineProps<{ value: Eligibility; returnTo?: string }>()
const { t } = useLocale()
const label = (k: string, detail?: string) => (k === 'socials' && detail ? `${t('cb.eligibility.socials')} · ${t('cb.eligibility.socialsMissing', { list: detail.split(',').map((p) => CB_PLATFORM_META[p as keyof typeof CB_PLATFORM_META]?.label ?? p).join(', ') })}` : t(`cb.eligibility.${k}`))
const SECTION: Partial<Record<EligibilityKey, string>> = { profile: 'info', age: 'info', identity: 'apply', terms: 'apply', socials: 'socials' }
function fixLink(k: EligibilityKey) {
  if (k === 'email') return '/app/settings'
  const section = SECTION[k]
  return section ? { path: '/app/creator/profile', query: { section, ...(props.returnTo ? { return: props.returnTo } : {}) } } : null
}
</script>

<template>
  <ul class="space-y-1">
    <li v-for="c in value.checks" :key="c.key">
      <NuxtLink v-if="!c.ok && fixLink(c.key)" :to="fixLink(c.key)!" class="-mx-2 flex min-h-11 items-center gap-2 rounded-xl px-2 py-1.5 text-sm font-semibold transition hover:bg-surface-2">
        <CircleDashed class="size-4 shrink-0 text-danger" /><span class="flex-1">{{ label(c.key, c.detail) }}</span>
        <span class="shrink-0 text-xs text-brand-600 dark:text-brand-300">{{ t('cb.eligibility.fixOne') }}</span><ChevronRight class="size-4 shrink-0 text-brand-500" />
      </NuxtLink>
      <p v-else class="flex min-h-9 items-start gap-2 py-1 text-sm" :class="c.ok ? 'text-muted' : 'font-semibold'">
        <CheckCircle2 v-if="c.ok" class="mt-0.5 size-4 shrink-0 text-success" /><CircleDashed v-else class="mt-0.5 size-4 shrink-0 text-danger" />
        <span>{{ label(c.key, c.ok ? undefined : c.detail) }}</span>
      </p>
    </li>
  </ul>
</template>

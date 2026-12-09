<script setup lang="ts">
import { CheckCircle2, CircleDashed } from '@lucide/vue'
import type { Eligibility } from '~/types/campboard'

defineProps<{ value: Eligibility }>()
const { t } = useLocale()
const label = (k: string, detail?: string) => (k === 'socials' && detail ? `${t('cb.eligibility.socials')} · ${t('cb.eligibility.socialsMissing', { list: detail.split(',').map((p) => CB_PLATFORM_META[p as keyof typeof CB_PLATFORM_META]?.label ?? p).join(', ') })}` : t(`cb.eligibility.${k}`))
</script>

<template>
  <ul class="space-y-1.5 text-sm">
    <li v-for="c in value.checks" :key="c.key" class="flex items-start gap-2" :class="c.ok ? 'text-muted' : 'font-semibold'">
      <CheckCircle2 v-if="c.ok" class="mt-0.5 size-4 shrink-0 text-success" /><CircleDashed v-else class="mt-0.5 size-4 shrink-0 text-danger" />
      <span>{{ label(c.key, c.ok ? undefined : c.detail) }}</span>
    </li>
  </ul>
</template>

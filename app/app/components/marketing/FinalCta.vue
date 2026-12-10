<script setup lang="ts">
import { ArrowRight } from '@lucide/vue'

// Closing call to action in the original landing style: a huge headline that fills in word by word
// as you scroll ([data-final] / [data-word], useScrollScenes), then the audience buttons.
// Live: start a campaign / join as a creator. Early access: both sign up through the real flow.
const props = withDefaults(defineProps<{ title?: string; location?: string }>(), { title: undefined, location: 'final' })
const { t } = useLocale()
const mk = useMarketing()
// Chunks that fill in one by one: '|' marks them explicitly (Thai), otherwise split on spaces.
const raw = computed(() => props.title ?? t('mk.home.final.title'))
const explicit = computed(() => raw.value.includes('|'))
const words = computed(() => (explicit.value ? raw.value.split('|') : raw.value.split(' ')))
</script>

<template>
  <section data-final data-parallax-root class="relative mx-auto max-w-6xl px-5 py-20 text-center sm:px-8 sm:py-28">
    <MarketingPetals name="final" :count="2" />
    <h2 :aria-label="words.join(explicit ? '' : ' ')" class="text-balance font-display text-4xl font-bold leading-tight sm:text-6xl lg:text-7xl">
      <span v-for="(w, i) in words" :key="i" data-word class="inline-block whitespace-pre-wrap" :class="[!explicit && 'pr-[0.25em]', i >= Math.ceil(words.length / 2) ? 'text-brand-500' : '']">{{ w }}</span>
    </h2>
    <div v-anim class="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
      <NuxtLink :to="mk.cta.value.brand" class="btn-primary btn-lg group w-full sm:w-auto" @click="mk.track('audience_cta_clicked', { audience: 'brand', location: props.location })">
        {{ mk.live.value ? t('mk.cta.startCampaign') : t('mk.cta.earlyBrand') }}<ArrowRight class="size-5 transition group-hover:translate-x-1" />
      </NuxtLink>
      <NuxtLink :to="mk.cta.value.creator" class="btn-secondary btn-lg w-full sm:w-auto" @click="mk.track('audience_cta_clicked', { audience: 'creator', location: props.location })">
        {{ mk.live.value ? t('mk.cta.becomeCreator') : t('mk.cta.earlyCreator') }}
      </NuxtLink>
    </div>
    <p v-if="mk.live.value" v-anim="1" class="mt-5 text-sm text-muted">{{ t('mk.home.final.micro') }}</p>
  </section>
</template>

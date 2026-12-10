<script setup lang="ts">
import type { ActivityEntityType } from '~/types'

// Brand activity log: who did what, when — brand details, content, team.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t } = useLocale()
const route = useRoute()
const id = computed(() => String(route.params.id))
const brandQ = useBrandPage() // loaded by the parent page ([id].vue)
useSeoMeta({ title: () => `${t('activity.title')} · ${brandQ.data.value?.name ?? ''}` })

const filters: (ActivityEntityType | 'all')[] = ['all', 'brand', 'content', 'member', 'media']
const filter = ref<ActivityEntityType | 'all'>('all')
</script>

<template>
  <div class="w-full">
    <UiErrorState v-if="brandQ.error.value" :error="brandQ.error.value" @retry="brandQ.refresh()" />
    <UiSkeletonList v-else-if="!brandQ.data.value || !brandQ.ready.value" :rows="3" />
    <template v-else>

      <section v-anim class="card card-pad">
        <div class="segmented mb-4 w-full sm:w-auto" role="group" :aria-label="t('activity.title')">
          <button v-for="f in filters" :key="f" type="button" :aria-pressed="filter === f" @click="filter = f">{{ t(`activity.filters.${f}`) }}</button>
        </div>
        <ActivityFeed :brand-id="brandQ.data.value.id" :entity-type="filter === 'all' ? undefined : filter" />
      </section>
    </template>
  </div>
</template>

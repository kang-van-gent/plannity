<script setup lang="ts">
// Plain text only (04-realtime-chat.md §3, §6): no HTML, no previews, no fetching. https:// links
// become ordinary links that open in a new tab without a referrer; everything else is text.
const props = defineProps<{ text: string }>()
const URL_RE = /https:\/\/[^\s<>"'`]+/g
const parts = computed(() => {
  const out: { text: string; href?: string }[] = []
  let last = 0
  for (const m of props.text.matchAll(URL_RE)) {
    // Trailing punctuation belongs to the sentence, not the link.
    const raw = m[0].replace(/[.,;:!?)\]}]+$/, '')
    const at = m.index ?? 0
    if (at > last) out.push({ text: props.text.slice(last, at) })
    let href: string | undefined
    try { const u = new URL(raw); if (u.protocol === 'https:' && !u.username && !u.password) href = u.href } catch { href = undefined }
    out.push(href ? { text: raw, href } : { text: raw })
    last = at + raw.length
  }
  if (last < props.text.length) out.push({ text: props.text.slice(last) })
  return out
})
</script>

<template>
  <span class="whitespace-pre-wrap break-words [overflow-wrap:anywhere]"><template v-for="(p, i) in parts" :key="i"><a v-if="p.href" :href="p.href" target="_blank" rel="noopener noreferrer nofollow ugc" class="underline decoration-current/40 underline-offset-2 hover:decoration-current">{{ p.text }}</a><template v-else>{{ p.text }}</template></template></span>
</template>

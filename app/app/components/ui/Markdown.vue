<script setup lang="ts">
import { h, type VNode } from 'vue'
import { NuxtLink } from '#components'

// A small, safe Markdown subset for staff-written notices: headings (#, ##, ###), paragraphs,
// "-" and "1." lists, **bold**, *italic*, `code` and [links](url). Built from vnodes only (no v-html),
// so any HTML in the source shows as text. Links: in-app /app/... paths or https:// only; anything else
// renders as plain text. The server already strips HTML and refuses unsafe links; this is the second gate.
const props = defineProps<{ source?: string | null }>()

const INTERNAL = /^\/app(?:\/[A-Za-z0-9_\-./]*)?(?:\?[A-Za-z0-9_\-=&%.]*)?$/
function safeHref(u: string): { href: string; internal: boolean } | null {
  if (INTERNAL.test(u) && !u.includes('//') && !u.includes('..')) return { href: u, internal: true }
  try {
    const url = new URL(u)
    if (url.protocol === 'https:' && !url.username && !url.password) return { href: url.toString(), internal: false }
  } catch { /* not a URL */ }
  return null
}

const TOKEN = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g
function inline(text: string): (VNode | string)[] {
  const out: (VNode | string)[] = []
  let last = 0
  for (const m of text.matchAll(TOKEN)) {
    const s = m[0]
    if (m.index! > last) out.push(text.slice(last, m.index))
    last = m.index! + s.length
    if (s.startsWith('**')) out.push(h('strong', { class: 'font-semibold' }, s.slice(2, -2)))
    else if (s.startsWith('`')) out.push(h('code', { class: 'rounded bg-surface-2 px-1 py-0.5 text-[0.85em]' }, s.slice(1, -1)))
    else if (s.startsWith('[')) {
      const [, label, url] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(s) ?? []
      const link = url ? safeHref(url) : null
      const cls = 'font-semibold text-brand-600 underline underline-offset-2 dark:text-brand-300'
      if (!link) out.push(label ?? s)
      else if (link.internal) out.push(h(NuxtLink, { to: link.href, class: cls }, () => label))
      else out.push(h('a', { href: link.href, target: '_blank', rel: 'noopener noreferrer nofollow', class: cls }, label))
    } else out.push(h('em', s.slice(1, -1)))
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function render(src: string): VNode[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const blocks: VNode[] = []
  let para: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flushPara = () => { if (para.length) blocks.push(h('p', inline(para.join(' ')))); para = [] }
  const flushList = () => {
    if (list) blocks.push(h(list.ordered ? 'ol' : 'ul', { class: list.ordered ? 'list-decimal pl-5 space-y-1' : 'list-disc pl-5 space-y-1' }, list.items.map((i) => h('li', inline(i)))))
    list = null
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    const head = /^(#{1,3})\s+(.+)$/.exec(line)
    const bullet = /^\s*[-*]\s+(.+)$/.exec(line)
    const num = /^\s*\d+[.)]\s+(.+)$/.exec(line)
    if (!line.trim()) { flushPara(); flushList(); continue }
    if (head) {
      flushPara(); flushList()
      const lvl = head[1]!.length
      blocks.push(h(lvl === 1 ? 'h3' : 'h4', { class: lvl === 1 ? 'font-display text-lg font-bold' : 'font-semibold' }, inline(head[2]!)))
      continue
    }
    if (bullet || num) {
      flushPara()
      const ordered = Boolean(num)
      if (list && list.ordered !== ordered) flushList()
      list ??= { ordered, items: [] }
      list.items.push((bullet ?? num)![1]!)
      continue
    }
    flushList()
    para.push(line.trim())
  }
  flushPara(); flushList()
  return blocks
}

const Body = () => h('div', { class: 'space-y-3 break-words text-sm leading-relaxed' }, render(String(props.source ?? '').slice(0, 10000)))
</script>

<template>
  <Body />
</template>

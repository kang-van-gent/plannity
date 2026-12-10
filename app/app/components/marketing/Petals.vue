<script setup lang="ts">
// Floating parallax petals behind a section. Layout is seeded by the page path plus `name`, so every
// page (and every section on it) gets its own arrangement, identical on server and client.
// The layer spans the full viewport width (not the content column) and petals are kept inside it,
// so they are never sliced by a container edge; it only clips sideways to avoid horizontal scroll.
const props = withDefaults(defineProps<{ name: string; count?: number; big?: boolean }>(), { count: 3, big: false })
const route = useRoute()

const COLORS = ['#FF6FAE', '#FFB23F', '#62C5F4', '#A7E66B', '#6C4CF5']
const petals = computed(() => {
  const r = seededRandom(`petals:${route.path}:${props.name}`)
  const range = (a: number, b: number) => a + r() * (b - a)
  const shift = Math.floor(r() * COLORS.length)
  const leftFirst = r() < 0.5
  return Array.from({ length: props.count }, (_, i) => {
    const side = (i % 2 === 0) === leftFirst ? 'left' : 'right'
    const large = i < 2
    const size = large ? range(props.big ? 13 : 9, props.big ? 19 : 13) : range(5, 9) // rem
    return {
      style: {
        [side]: `${range(0, i < 2 ? 8 : 26).toFixed(1)}%`,
        top: `${range(i < 2 ? 2 : 35, i < 2 ? 45 : 78).toFixed(1)}%`,
        width: `${size.toFixed(1)}rem`, height: `${size.toFixed(1)}rem`,
        color: COLORS[(i + shift) % COLORS.length], opacity: (large ? range(0.4, 0.6) : range(0.3, 0.5)).toFixed(2),
        rotate: `${Math.round(range(0, 360))}deg`,
      },
      parallax: { y: -Math.round(range(70, 220)), rotate: Math.round(range(20, 45)) * (r() < 0.5 ? -1 : 1) },
    }
  })
})
</script>

<template>
  <div class="pointer-events-none absolute inset-y-0 left-1/2 -z-10 w-screen -translate-x-1/2 overflow-x-clip" aria-hidden="true">
    <div v-for="(p, i) in petals" :key="i" class="absolute" :style="p.style">
      <Doodle v-parallax="p.parallax" variant="petal" class="size-full" />
    </div>
  </div>
</template>

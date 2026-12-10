import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

/**
 * The landing page's scroll-driven scenes, reusable on every marketing page. Pages opt in with
 * data attributes; each scene handles every instance it finds under `root`:
 *
 *   [data-underline] path              hero underline draws itself (after the page curtain)
 *   [data-preview-wrap] > [data-preview]   product preview tilts flat and grows into place (scrub)
 *   [data-marquee-wrap] [data-marquee="a|b"]  two marquee rows drift in opposite directions
 *   [data-pains] [data-pain]           cards settle from tilted stickers into a tidy grid
 *   [data-how-pin] [data-how-track]    desktop: pinned horizontal track (+ [data-how-progress] bar);
 *                  [data-how-line]     phones: vertical progress line fills instead
 *   [data-deliver] [data-deliver-item="key"]  items light up one by one, flashing the matching
 *                  [data-field="key"]  field in the sample next to them
 *   [data-reveal] [data-reveal-word]   big statement: phrases light up as you scroll, then lift away
 *   [data-final] [data-word]           closing headline fills in word by word
 *
 * Every scene is scrubbed both ways: it plays in as its section enters and out as it leaves, and
 * reverses when scrolling back — except the closing headline, which is the last thing on the page. Skipped under prefers-reduced-motion, reverted on unmount.
 */
export function useScrollScenes(root: Ref<HTMLElement | null>) {
  const curtain = useCurtain()
  let ctx: gsap.Context | null = null
  let mm: gsap.MatchMedia | null = null

  onMounted(() => {
    const el = root.value
    if (!el) return

    ctx = gsap.context(() => {
      if (prefersReducedMotion()) return
      // Page-load build for hero mock-ups ([data-load-stage]): the frame rises and tilts flat, then its
      // cards, rows, progress bars, badges and floating cards appear in sequence. Plays once after the
      // curtain; the scrubbed scroll scenes (preview tilt, parallax) run on other elements.
      el.querySelectorAll<HTMLElement>('[data-load-stage]').forEach((stage) => {
        const tl = gsap.timeline({ paused: true, delay: 0.3, defaults: { ease: 'power3.out', clearProps: 'transform' } })
        const step = (kind: string, from: gsap.TweenVars, to: gsap.TweenVars, at: string | number) => {
          const els = stage.querySelectorAll(`[data-load="${kind}"]`)
          if (els.length) tl.fromTo(els, { opacity: 0, ...from }, { opacity: 1, ...to }, at)
        }
        step('frame', { y: 90, rotateX: 24, scale: 0.94 }, { y: 0, rotateX: 0, scale: 1, duration: 1.1 }, 0)
        step('card', { y: 30, scale: 0.96 }, { y: 0, scale: 1, duration: 0.6, stagger: 0.12 }, 0.45)
        step('row', { x: 24 }, { x: 0, duration: 0.45, stagger: 0.08 }, 0.8)
        step('bar', { scaleX: 0 }, { scaleX: 1, duration: 0.5, stagger: 0.12 }, 1)
        step('float', { scale: 0.6, rotate: -12, y: 20 }, { scale: 1, rotate: 0, y: 0, duration: 0.7, ease: 'back.out(1.8)', stagger: 0.15 }, 1.05)
        step('pop', { scale: 0.5 }, { scale: 1, duration: 0.4, ease: 'back.out(2.5)', stagger: 0.07 }, 1.3)
        afterCurtain(curtain, () => tl.play())
      })
      el.querySelectorAll<SVGPathElement>('[data-underline] path').forEach((path) => {
        const len = path.getTotalLength()
        gsap.set(path, { strokeDasharray: len, strokeDashoffset: len })
        afterCurtain(curtain, () => gsap.to(path, { strokeDashoffset: 0, duration: 1.1, delay: 0.6, ease: 'power2.inOut' }))
        // Out: un-draws as its section scrolls away (scrub, reverses on the way back).
        const section = path.closest('section') ?? path
        gsap.fromTo(path, { strokeDashoffset: 0 }, { strokeDashoffset: len, ease: 'none', immediateRender: false, scrollTrigger: { trigger: section, start: 'bottom 45%', end: 'bottom 5%', scrub: true } })
      })
    }, el)

    mm = gsap.matchMedia()
    mm.add({ motion: '(prefers-reduced-motion: no-preference)', desktop: '(min-width: 1024px)' }, (c) => {
      const { motion, desktop } = c.conditions as { motion: boolean; desktop: boolean }
      if (!motion) return
      const all = (sel: string, scope: ParentNode = el) => Array.from(scope.querySelectorAll<HTMLElement>(sel))

      for (const wrap of all('[data-preview-wrap]')) {
        gsap.fromTo(all('[data-preview]', wrap), { rotateX: 18, scale: 0.88, y: 40 }, {
          rotateX: 0, scale: 1, y: 0, ease: 'none',
          scrollTrigger: { trigger: wrap, start: 'top 85%', end: 'top 15%', scrub: true },
        })
        // Out: tips back and shrinks as it leaves the top.
        gsap.fromTo(all('[data-preview]', wrap), { rotateX: 0, scale: 1, y: 0, opacity: 1 }, {
          rotateX: -14, scale: 0.92, y: -30, opacity: 0.35, ease: 'none', immediateRender: false,
          scrollTrigger: { trigger: wrap, start: 'bottom 35%', end: 'bottom top', scrub: true },
        })
      }

      for (const wrap of all('[data-marquee-wrap]')) {
        const st = { trigger: wrap, start: 'top bottom', end: 'bottom top', scrub: true }
        gsap.to(all('[data-marquee="a"]', wrap), { xPercent: -30, ease: 'none', scrollTrigger: st })
        gsap.fromTo(all('[data-marquee="b"]', wrap), { xPercent: -30 }, { xPercent: 0, ease: 'none', scrollTrigger: { ...st } })
      }

      for (const group of all('[data-pains]')) {
        all('[data-pain]', group).forEach((card, i) => {
          gsap.fromTo(card, { rotate: i % 2 ? 7 : -7, y: 90 + i * 25 }, {
            rotate: 0, y: 0, ease: 'none',
            scrollTrigger: { trigger: group, start: 'top 95%', end: 'top 35%', scrub: true },
          })
          // Out: peel off the other way as the group leaves.
          gsap.fromTo(card, { rotate: 0, y: 0, opacity: 1 }, {
            rotate: i % 2 ? -5 : 5, y: -60 - i * 15, opacity: 0.2, ease: 'none', immediateRender: false,
            scrollTrigger: { trigger: group, start: 'bottom 40%', end: 'bottom top', scrub: true },
          })
        })
      }

      for (const pin of all('[data-how-pin]')) {
        const track = all('[data-how-track]', pin)[0]
        if (!track) continue
        if (desktop) {
          const distance = () => Math.max(0, track.scrollWidth - window.innerWidth)
          // Pin once the track is centred below the 72px header, so the heading is still in view.
          const st = { trigger: pin, start: 'center center+=36', end: () => `+=${distance()}`, scrub: true, pin: true, anticipatePin: 1, invalidateOnRefresh: true }
          gsap.to(track, { x: () => -distance(), ease: 'none', scrollTrigger: st })
          gsap.fromTo(all('[data-how-progress]', pin), { scaleX: 0 }, { scaleX: 1, ease: 'none', scrollTrigger: { ...st, pin: false } })
        } else {
          gsap.fromTo(all('[data-how-line]', pin), { scaleY: 0 }, { scaleY: 1, ease: 'none', transformOrigin: 'top', scrollTrigger: { trigger: track, start: 'top 70%', end: 'bottom 60%', scrub: true } })
        }
      }

      for (const block of all('[data-deliver]')) {
        const tl = gsap.timeline({ scrollTrigger: { trigger: block, start: 'top 65%', end: 'bottom 70%', scrub: true } })
        all('[data-deliver-item]', block).forEach((item, i) => {
          tl.fromTo(item, { opacity: 0.28, x: 18 }, { opacity: 1, x: 0, duration: 1 }, i)
          const fields = all(`[data-field="${item.dataset.deliverItem}"]`, block)
          if (fields.length) tl.fromTo(fields, { backgroundColor: 'rgba(108,76,245,0)' }, { backgroundColor: 'rgba(108,76,245,0.16)', duration: 0.5, yoyo: true, repeat: 1 }, i)
        })
        // Out: the lit items dim and slide back as the block leaves.
        gsap.fromTo(all('[data-deliver-item]', block), { opacity: 1, x: 0 }, {
          opacity: 0.28, x: -18, stagger: 0.1, ease: 'none', immediateRender: false,
          scrollTrigger: { trigger: block, start: 'bottom 45%', end: 'bottom top', scrub: true },
        })
      }

      for (const r of all('[data-reveal]')) {
        const words = all('[data-reveal-word]', r)
        // In: phrases go from ghosted to solid one by one while the statement crosses the screen.
        gsap.fromTo(words, { opacity: 0.12, y: 18 }, {
          opacity: 1, y: 0, stagger: 0.3, ease: 'none',
          scrollTrigger: { trigger: r, start: 'top 85%', end: 'center 50%', scrub: true },
        })
        // Out: the whole statement lifts and fades as it leaves the top.
        gsap.fromTo(r, { opacity: 1, y: 0 }, {
          opacity: 0.15, y: -60, ease: 'none', immediateRender: false,
          scrollTrigger: { trigger: r, start: 'bottom 40%', end: 'bottom top', scrub: true },
        })
      }

      for (const final of all('[data-final]')) {
        // Fill-in is tied to the headline itself and ends well before the page bottom, so it always
        // completes. No "out" phase: this is the last section, and an exit range there collapses to the
        // page end (start == end) and would leave the words stuck faded.
        const heading = all('[data-word]', final)[0]?.parentElement ?? final
        gsap.fromTo(all('[data-word]', final), { opacity: 0.12, y: 20 }, {
          opacity: 1, y: 0, stagger: 0.25, ease: 'none',
          scrollTrigger: { trigger: heading, start: 'clamp(top 90%)', end: 'clamp(center 60%)', scrub: true },
        })
      }
    })
    // v-anim triggers were created before these (child directives mount first); sort by position so
    // the ones below a pinned track account for its pin spacing, then measure.
    requestAnimationFrame(() => { ScrollTrigger.sort(); ScrollTrigger.refresh() })
  })

  onBeforeUnmount(() => {
    mm?.revert()
    ctx?.revert()
  })
}

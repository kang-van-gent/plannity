// Deterministic randomness for decoration layouts: the same seed gives the same sequence on the
// server and in the browser (no hydration mismatch), and different seeds (e.g. page paths) give
// each page its own arrangement.
export function seededRandom(seed: string | number): () => number {
  let s = typeof seed === 'number' ? seed | 0 : hashSeed(seed)
  return () => {
    s = (s + 0x6D2B79F5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashSeed(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h | 0
}

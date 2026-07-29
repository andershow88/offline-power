// pdf.js (used by unpdf) expects Math.sumPrecise, which current Node versions
// don't ship yet — provide a Neumaier-compensated implementation to keep the
// log free of its fallback warning.
const m = Math as unknown as { sumPrecise?: (values: Iterable<number>) => number }

if (typeof m.sumPrecise !== 'function') {
  m.sumPrecise = (values: Iterable<number>): number => {
    let sum = 0
    let c = 0
    for (const v of values) {
      const t = sum + v
      c += Math.abs(sum) >= Math.abs(v) ? sum - t + v : v - t + sum
      sum = t
    }
    return sum + c
  }
}

export {}

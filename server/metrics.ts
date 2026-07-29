/**
 * System-memory measurement and status logic for the dashboard.
 *
 * Why not os.freemem(): on macOS it counts only truly idle pages, while the OS
 * deliberately keeps RAM filled with instantly-reclaimable cache — so "free"
 * reads ~1–2 GB when 7+ GB are actually available. Statuses computed on that
 * number cry Critical on a perfectly healthy machine. On Darwin we therefore
 * parse `vm_stat` (free + inactive + purgeable + speculative pages ≈ available);
 * elsewhere os.freemem() already means "available".
 *
 * Only runs when the dashboard requests stats — zero background cost.
 */
import { execFileSync } from 'node:child_process'
import os from 'node:os'

export type MemStatus = 'healthy' | 'attention' | 'critical'

export interface MemoryReport {
  total: number
  available: number
  used: number
  usedPct: number
  status: MemStatus
  /** which rule produced the status, shown to the user */
  threshold: string
  explanation: string
  recommendation: string
}

/** Parse `vm_stat` output into available bytes. Exported pure for tests. */
export function parseVmStat(text: string, pageSize: number): number | null {
  const page = (label: string): number => {
    const m = text.match(new RegExp(`${label}:\\s+(\\d+)`))
    return m ? Number(m[1]) : 0
  }
  const free = page('Pages free')
  const inactive = page('Pages inactive')
  const speculative = page('Pages speculative')
  const purgeable = page('Pages purgeable')
  const total = free + inactive + speculative + purgeable
  return total > 0 ? total * pageSize : null
}

function availableBytes(): number {
  if (process.platform === 'darwin') {
    try {
      const out = execFileSync('/usr/bin/vm_stat', { encoding: 'utf8', timeout: 3000 })
      const pageSize = Number(out.match(/page size of (\d+) bytes/)?.[1] ?? 16384)
      const avail = parseVmStat(out, pageSize)
      if (avail !== null) return avail
    } catch {
      /* fall through to freemem */
    }
  }
  return os.freemem()
}

/** Status rules on AVAILABLE memory. Exported pure for tests. */
export function memoryStatus(total: number, available: number): Pick<MemoryReport, 'status' | 'threshold' | 'explanation' | 'recommendation'> {
  const gb = (n: number) => (n / 1e9).toFixed(1)
  const pct = total > 0 ? available / total : 1
  // critical is absolute-only: what matters operationally is how many GB the
  // models and OS have to work with, not the share of a big machine's total
  if (available < 1.5e9) {
    return {
      status: 'critical',
      threshold: `available < 1.5 GB (now ${gb(available)} GB, ${(pct * 100).toFixed(0)} %)`,
      explanation: 'Very little memory is left for the system — answers can slow down drastically or fail.',
      recommendation: 'Close other applications, or switch to the smaller 4B model in the top-right dropdown.',
    }
  }
  if (available < 4e9 || pct < 0.15) {
    return {
      status: 'attention',
      threshold: `available < 4 GB or < 15 % (now ${gb(available)} GB, ${(pct * 100).toFixed(0)} %)`,
      explanation: 'Memory is getting tight — everything still works, but heavy multitasking may slow answers.',
      recommendation: 'Nothing urgent. Consider closing unused applications before long sessions.',
    }
  }
  return {
    status: 'healthy',
    threshold: `available ≥ 4 GB and ≥ 15 % (now ${gb(available)} GB, ${(pct * 100).toFixed(0)} %)`,
    explanation: 'Plenty of memory is available for the models and the system.',
    recommendation: 'No action needed.',
  }
}

export function memoryReport(): MemoryReport {
  const total = os.totalmem()
  const available = availableBytes()
  const used = Math.max(0, total - available)
  return {
    total,
    available,
    used,
    usedPct: total > 0 ? Math.round((used / total) * 100) : 0,
    ...memoryStatus(total, available),
  }
}

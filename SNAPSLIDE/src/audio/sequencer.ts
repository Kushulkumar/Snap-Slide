export interface TimingConfig { gapMs: number; cooldownMs: number; maxSnaps: number; latencyMs?: number }

/** Counts snaps inside a timing window and emits one count only after the window closes. */
export class SnapSequencer {
  private count = 0
  private last = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private blockedUntil = 0
  private cfg: () => TimingConfig
  private emit: (count: number) => void
  private now: () => number
  constructor(cfg: () => TimingConfig, emit: (count: number) => void, now = () => performance.now()) {
    this.cfg = cfg
    this.emit = emit
    this.now = now
  }
  snap(at = this.now()) {
    const { gapMs, maxSnaps, latencyMs = 0 } = this.cfg()
    if (at < this.blockedUntil) return
    if (this.count && at - this.last < 90) return // echo of the same snap
    if (this.count && at - this.last > gapMs) {
      this.flush() // the previous group had already ended
      if (at < this.blockedUntil) return
    }
    this.count++
    this.last = at
    clearTimeout(this.timer)
    if (this.count >= maxSnaps) return this.flush()
    // `at` is the onset, but a detection only arrives `latencyMs` later. A following snap may start as late as
    // gapMs after this one and still needs that long to be analysed, so wait for both.
    this.timer = setTimeout(() => this.flush(), Math.max(0, gapMs + latencyMs - (this.now() - at)))
  }
  private flush() {
    clearTimeout(this.timer)
    const n = this.count
    if (!n) return
    this.count = 0
    this.blockedUntil = this.now() + this.cfg().cooldownMs
    this.emit(n)
  }
  reset() {
    clearTimeout(this.timer)
    this.count = 0
    this.blockedUntil = 0
  }
}

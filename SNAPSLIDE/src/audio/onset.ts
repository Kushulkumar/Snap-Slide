/** Streaming onset detector. Feed arbitrary chunks; get sample positions of sharp attacks. */
export class OnsetDetector {
  private hop: number
  private buf: number[] = []
  private prev = 0
  private history: number[] = []
  private pos = 0
  private last = -Infinity
  noiseFloor: number
  private rate: number
  minLevel: number
  constructor(rate: number, noiseFloor = 0.002, minLevel = 0.008) {
    this.rate = rate
    this.noiseFloor = noiseFloor
    this.minLevel = minLevel
    this.hop = Math.round(rate * 0.005)
  }
  push(chunk: Float32Array): number[] {
    const onsets: number[] = []
    for (const s of chunk) {
      // first difference = gentle high-pass, suppresses rumble and hum
      this.buf.push(s - this.prev)
      this.prev = s
      if (this.buf.length < this.hop) continue
      let e = 0
      for (const v of this.buf) e += v * v
      const level = Math.sqrt(e / this.hop)
      this.buf = []
      const recent = this.history.length ? this.history.reduce((a, b) => a + b, 0) / this.history.length : this.noiseFloor
      const loud = level > this.minLevel && level > this.noiseFloor * 5
      const sharp = level > recent * 3.5
      if (loud && sharp && this.pos - this.last > this.rate * 0.1) {
        onsets.push(this.pos)
        this.last = this.pos
      }
      // follow quiet quickly, loud slowly
      this.noiseFloor += (level - this.noiseFloor) * (level < this.noiseFloor ? 0.05 : 0.002)
      this.history.push(level)
      if (this.history.length > 8) this.history.shift()
      this.pos += this.hop
    }
    return onsets
  }
}

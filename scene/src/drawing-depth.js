// Keep recognition available even when the depth camera has no returns.
// This is a scene distance, never a synthetic sensor reading.
export const FALLBACK_DISTANCE_M = 10;

// Both segments meet at 12 m. This curve is only for placement, never drag.
export function mapDepthMmToSceneDist(mm) {
  const z = Math.min(1250, Math.max(340, mm));
  return z <= 680 ? 3.2 + (z-340)/340*8.8 : 12 + (z-680)/570*20;
}

export class DrawingDepth {
  constructor() { this.reset(); }

  reset() {
    this.mm = this.tip = this.candidate = null;
    this.lastAt = this.confirmedAt = this.tipAt = -Infinity;
    this.tipOffset = 0;
    this.source = '等待手部';
    this.ready = false;
  }

  get distanceM() {
    return this.mm == null ? FALLBACK_DISTANCE_M : mapDepthMmToSceneDist(this.mm);
  }

  get canLock() {
    return this.mm != null && this.candidate == null;
  }

  update(now, entry) {
    if (now-this.lastAt > 250) this.reset();
    if (now-this.confirmedAt > 250) this.mm = null;
    this.ready = false;
    const palm = entry?.palmMm;
    this.tip = entry?.tipMm ?? null;
    const measured = Number.isFinite(this.tip);
    if (!Number.isFinite(palm) && !measured) {
      this.source = this.mm == null ? '无测深 · 暂用 10 m' : '短时保持';
      return;
    }
    // Bridge short fingertip holes with the last measured finger-to-palm
    // offset so changing source alone does not shift the drawing plane.
    const weight = Math.max(0, Math.min(1, (800-(now-this.tipAt))/400));
    const sample = measured ? this.tip : palm + weight*this.tipOffset;
    this.lastAt = now;
    // Confirm a new plane before locking a sketch to it. Never blend a
    // recovered hand with an old placement or lock to an isolated spike.
    if (this.mm == null || Math.abs(sample-this.mm) > 60) {
      if (this.candidate == null || Math.abs(sample-this.candidate) > 60) {
        this.candidate = sample;
        this.source = '深度确认中';
        return;
      }
      this.mm = sample;
    } else {
      this.mm += .45*(sample-this.mm);
    }
    this.candidate = null;
    if (measured && Number.isFinite(palm)) {
      this.tipOffset = this.tip-palm;
      this.tipAt = now;
    }
    this.confirmedAt = now;
    this.source = entry.source;
    this.ready = true;
  }
}

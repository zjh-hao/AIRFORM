// Adapted from Luminous Lake by Bles Software (MIT), https://github.com/stas4000/luminous-lake
// See assets/licenses/lake/LICENSE.txt.
// Adaptive quality scaler — pure module.
// Tiers: high -> medium -> low. Steps down when rolling FPS stays low,
// steps back up when there is headroom. Hysteresis avoids oscillation.

// AIRFORM: tiers only trade resolution (canvas and the lake's mirror image).
// Shadows and ripple maps no longer switch, so a tier change is not a flicker.
export const TIERS = [
  { name: 'high', pixelRatioCap: 2, fireflyMax: 180, rainMax: 14000, mirrorScale: 0.5 },
  { name: 'medium', pixelRatioCap: 1.5, fireflyMax: 120, rainMax: 9000, mirrorScale: 0.42 },
  { name: 'low', pixelRatioCap: 1, fireflyMax: 70, rainMax: 5000, mirrorScale: 0.34 },
];

export class QualityScaler {
  // AIRFORM: a wide dead band and long holds. A frame rate hovering near the
  // threshold used to bounce between tiers every few seconds; and once a step
  // up has had to be undone, the scaler stays down for good.
  constructor({ startTier = 0, downFps = 40, upFps = 57, downHold = 4, upHold = 15 } = {}) {
    this.tierIndex = startTier;
    this.downFps = downFps;
    this.upFps = upFps;
    this.downHold = downHold;
    this.upHold = upHold;
    this._below = 0;
    this._above = 0;
    this._cooldown = 0;
    this._sinceUp = Infinity;
    this.locked = false;
  }

  get tier() {
    return TIERS[this.tierIndex];
  }

  get tierName() {
    return this.tier.name;
  }

  // Feed the rolling average FPS each frame (or tick). dt in seconds.
  update(dt, avgFps) {
    this._cooldown = Math.max(0, this._cooldown - dt);
    this._sinceUp += dt;

    if (avgFps < this.downFps) {
      this._below += dt;
      this._above = 0;
    } else if (avgFps > this.upFps) {
      this._above += dt;
      this._below = 0;
    } else {
      this._below = 0;
      this._above = 0;
    }

    if (this._cooldown > 0) return null;

    if (this._below >= this.downHold && this.tierIndex < TIERS.length - 1) {
      this.tierIndex += 1;
      this._below = 0;
      this._cooldown = 6;
      if (this._sinceUp < 40) this.locked = true;
      return 'down';
    }
    if (this._above >= this.upHold && this.tierIndex > 0 && !this.locked) {
      this.tierIndex -= 1;
      this._above = 0;
      this._cooldown = 6;
      this._sinceUp = 0;
      return 'up';
    }
    return null;
  }
}

// Rolling FPS meter (exponential moving average over frame times).
export class FpsMeter {
  constructor(windowSeconds = 1) {
    this.window = windowSeconds;
    this.avg = 60;
  }

  sample(dt) {
    if (dt <= 0) return this.avg;
    const fps = 1 / dt;
    const k = 1 - Math.exp(-dt / this.window);
    this.avg += (fps - this.avg) * k;
    return this.avg;
  }
}

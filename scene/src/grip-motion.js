// Motion is relative to a settled palm, in normalized image coordinates and mm.
// Hold back the last few samples so an opening hand cannot deposit a final jump.
const CONFIRM_MS = 180, RELEASE_GUARD_MS = 40, LOST_MS = 320;
const OPEN_CONFIRM_MS = 120;
const SETTLE_XY = .014, SETTLE_Z_MM = 14;
const DRAG_XY = .008;

function median3(a,b,c) {
  return Math.max(Math.min(a,c), Math.min(b,Math.max(a,c)));
}

export class GripMotion {
  constructor() {
    this.focalRatio = 1;
    this.reset();
  }

  calibrate({intrinsics, width}) {
    const ratio = intrinsics?.[0] / width;
    this.focalRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  }

  reset() {
    this.pending = this.held = this.origin = null;
    this.queue = [];
    this.last = -Infinity;
    this.offset = {x:0,y:0,z:0};
    this.filtered = null;
    this.openSince = null;
    this.pausedAt = null;
    this.lastMotionPalm = null;
    this.mmPerWidth = null;
    this.previousZ = null;
    this.recoveryZ = [];
  }

  update(now, target, closed, open, palm, holding = closed) {
    if (now-this.last > LOST_MS) this.reset();
    const dt = Math.min(100,now-this.last);
    // Only a missing palm counts as tracking loss. Finger pose may fluctuate
    // indefinitely while the same right palm is still reliably tracked.
    if (palm) this.last = now;
    if (!palm || open || !(this.held ? holding : closed)) {
      if (this.held && palm && open) {
        this.openSince ??= now;
        if (now-this.openSince >= OPEN_CONFIRM_MS) this.reset();
      } else this.openSince = null;
      this.pending = null;
      this.pausedAt ??= now;
      this.queue.length = 0;
      if (!palm || !this.held) this.origin = this.filtered = null;
      return null;
    }
    this.openSince = null;
    if (this.pausedAt!==null && this.lastMotionPalm && this.origin) {
      // Resume through small classification flickers. If the hand relocated
      // during the pause, anchor there without replaying that displacement.
      const prev = this.lastMotionPalm;
      const far = Math.hypot(palm.x-prev.x,palm.y-prev.y) > SETTLE_XY ||
        (palm.z!=null && prev.z!=null && Math.abs(palm.z-prev.z)>SETTLE_Z_MM);
      if (far || now-this.pausedAt>=OPEN_CONFIRM_MS) this.origin = null;
    }
    this.pausedAt = null;
    this.lastMotionPalm = palm;
    const resuming = this.held && !this.origin;
    if (!this.held) {
      // Keep the aimed target through finger curl; the fingertip retracts.
      if (!this.pending) {
        if (!target) return null;
        this.pending = target;
        this.origin = palm;
        this.since = now;
        this.zSum = this.zCount = 0;
      }
      if (Math.hypot(palm.x-this.origin.x,palm.y-this.origin.y) > SETTLE_XY ||
          (palm.z!=null && this.origin.z!=null && Math.abs(palm.z-this.origin.z)>SETTLE_Z_MM)) {
        this.origin = palm;
        this.since = now;
        this.zSum = this.zCount = 0;
      }
      if (palm.z == null) this.zSum = this.zCount = 0;
      else { this.zSum += palm.z; this.zCount++; }
      if (now-this.since < CONFIRM_MS) return null;
      // Use the settled depth, not a noisy last frame, as the grab origin.
      palm = {...palm, z:this.zCount >= 3 ? this.zSum/this.zCount : null};
      this.held = this.pending;
      this.pending = null;
      this.origin = null;
    }
    if (resuming || palm.z == null) this.recoveryZ.length = 0;
    if (palm.z != null && (resuming || this.origin?.z === null)) {
      // The first measurement after a hole may itself be background.
      this.recoveryZ.push(palm.z);
      palm = {...palm, z:this.recoveryZ.length < 3 ? null : median3(...this.recoveryZ)};
    }
    // At grab depth Z, a horizontal shift dx projects to fx*dx/(width*Z).
    // Freeze this scale for the grip, including pauses and depth dropouts.
    if (this.mmPerWidth == null && palm.z > 0) this.mmPerWidth = palm.z / this.focalRatio;
    if (!this.origin) {
      this.origin = {...palm};
      this.filtered = {...palm};
      this.previousZ = palm.z;
      this.base = {...this.offset};
      return null;
    }
    if (palm.z == null || this.origin.z == null) {
      // Never compare a delayed sample with a different depth origin.
      // Leave the horizontal and vertical motion in the queue intact.
      for (const entry of this.queue) entry.sample.z = null;
      this.previousZ = this.origin.z = this.filtered.z = palm.z;
      this.base.z = this.offset.z;
    }
    this.queue.push({t:now, sample:{...palm}, alpha:1-Math.exp(-dt/35)});
    if (now-this.queue[0].t < RELEASE_GUARD_MS) return null;
    // The release guard already gives us the next frame. A centred median
    // removes isolated Z spikes without delaying a steady push relative to X.
    while (now-this.queue[0].t >= RELEASE_GUARD_MS) {
      const {sample,alpha} = this.queue.shift();
      const next = this.queue[0].sample.z;
      if (sample.z != null) {
        const raw = sample.z;
        if (this.previousZ != null && next != null) {
          sample.z = median3(this.previousZ,raw,next);
        }
        this.previousZ = raw;
      }
      for (const axis of ['x','y','z']) {
        if (sample[axis] != null) this.filtered[axis] += alpha*(sample[axis]-this.filtered[axis]);
      }
    }
    const ready = this.filtered;
    let moved = false;
    for (const axis of ['x','y','z']) {
      if (ready[axis]==null || this.origin[axis]==null) continue;
      const delta = this.base[axis]+ready[axis]-this.origin[axis]-this.offset[axis];
      const slack = axis==='z' ? DRAG_XY*this.mmPerWidth : DRAG_XY;
      if (Math.abs(delta)>slack) {
        this.offset[axis] += delta-Math.sign(delta)*slack;
        moved = true;
      }
    }
    return moved ? {...this.offset} : null;
  }
}

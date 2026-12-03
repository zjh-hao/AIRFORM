// Motion is relative to a settled palm, in normalized image coordinates and mm.
// Hold back the last few samples so an opening hand cannot deposit a final jump.
const CONFIRM_MS = 180, RELEASE_GUARD_MS = 40, LOST_MS = 320;
const OPEN_CONFIRM_MS = 120;
const SETTLE_XY = .014, SETTLE_Z_MM = 14;
const DRAG_XY = .008, DRAG_Z_MM = 8;

export function palmSample(hand, depth) {
  const joints = [0,5,9,13,17].map(i => hand?.[i]);
  if (!joints.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))) return null;
  return {x:1-joints.reduce((n,p)=>n+p.x,0)/5, y:joints.reduce((n,p)=>n+p.y,0)/5,
    z:Number.isFinite(depth?.palmMm) ? depth.palmMm : null};
}

export class GripMotion {
  constructor() { this.reset(); }
  reset() {
    this.pending = this.held = this.origin = null;
    this.queue = [];
    this.last = -Infinity;
    this.offset = {x:0,y:0,z:0};
    this.filtered = null;
    this.openSince = null;
    this.pausedAt = null;
    this.lastMotionPalm = null;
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
    if (!this.held) {
      // Keep the aimed target through finger curl; the fingertip retracts.
      if (!this.pending) {
        if (!target) return null;
        this.pending = target;
        this.origin = palm;
        this.since = now;
      }
      if (Math.hypot(palm.x-this.origin.x,palm.y-this.origin.y) > SETTLE_XY ||
          (palm.z!=null && this.origin.z!=null && Math.abs(palm.z-this.origin.z)>SETTLE_Z_MM)) {
        this.origin = palm;
        this.since = now;
      }
      if (now-this.since < CONFIRM_MS) return null;
      this.held = this.pending;
      this.pending = null;
      this.origin = null;
    }
    if (!this.origin) {
      this.origin = {...palm};
      this.filtered = {...palm};
      this.base = {...this.offset};
      return null;
    }
    const alpha = 1-Math.exp(-dt/35);
    for (const axis of ['x','y','z']) {
      if (palm[axis] == null || this.filtered[axis] == null) {
        this.origin[axis] = this.filtered[axis] = palm[axis];
        this.base[axis] = this.offset[axis];
      } else this.filtered[axis] += alpha*(palm[axis]-this.filtered[axis]);
    }
    this.queue.push({t:now, sample:{...this.filtered}});
    let ready = null;
    while (this.queue.length && now-this.queue[0].t >= RELEASE_GUARD_MS) ready = this.queue.shift().sample;
    if (!ready) return null;
    let moved = false;
    for (const axis of ['x','y','z']) {
      if (ready[axis]==null || this.origin[axis]==null) continue;
      const delta = this.base[axis]+ready[axis]-this.origin[axis]-this.offset[axis];
      const slack = axis==='z' ? DRAG_Z_MM : DRAG_XY;
      if (Math.abs(delta)>slack) {
        this.offset[axis] += delta-Math.sign(delta)*slack;
        moved = true;
      }
    }
    return moved ? {...this.offset} : null;
  }
}

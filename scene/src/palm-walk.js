import { getFingerMetrics } from './hand-metrics.js';

// Wrist-to-knuckle direction on the mirrored Astra preview (640 x 480).
function facingOf(hand) {
  const wrist = hand[0];
  const knuckles = [5, 9, 13, 17].map(i => hand[i]);
  const dx = (wrist.x - knuckles.reduce((sum, p) => sum + p.x, 0) / 4) * 4 / 3;
  const dy = knuckles.reduce((sum, p) => sum + p.y, 0) / 4 - wrist.y;
  const palmWidth = Math.hypot((hand[5].x - hand[17].x) * 4 / 3, hand[5].y - hand[17].y);
  let facing = '';
  if (Math.hypot(dx, dy) > Math.max(.012, palmWidth * .45)) {
    if (Math.abs(dx) > Math.abs(dy) * 1.25) facing = dx > 0 ? 'D' : 'A';
    if (Math.abs(dy) > Math.abs(dx) * 1.25) facing = dy < 0 ? 'W' : 'S';
  }
  return facing;
}

// Lateral thumb reach beyond the index knuckle, measured in palm widths.
// This local hand axis rotates with the palm for all four walking directions.
function thumbReach(hand, world) {
  const spatial = world?.length === 21 && [4,5,17].every(i => Number.isFinite(world[i]?.z));
  const points = spatial ? world : hand;
  const [tip,index,pinky] = [4,5,17].map(i => points[i]);
  const aspect = spatial ? 1 : 4/3;
  const x = (index.x-pinky.x)*aspect, y = index.y-pinky.y, z = spatial ? index.z-pinky.z : 0;
  const widthSq = x*x+y*y+z*z;
  if (widthSq < 1e-8) return null;
  const reach = ((tip.x-index.x)*aspect*x+(tip.y-index.y)*y+(spatial ? (tip.z-index.z)*z : 0))/widthSq;
  return Number.isFinite(reach) ? reach : null;
}

export class PalmWalk {
  constructor() { this.reset(); }

  reset() {
    this.candidate = '';
    this.since = 0;
    this.armed = false;
    this.lastSeen = -Infinity;
    this.direction = '';
    this.sprint = false;
    this.stablePose = this.nextPose = null;
    this.poseSince = 0;
    this.lastPoseAt = -Infinity;
  }

  observe(hand, now, world) {
    if (!hand || now-this.lastSeen > 250) this.reset();
    if (!hand) return false;
    if (hand.length !== 21 || !hand.every(p=>Number.isFinite(p?.x) && Number.isFinite(p?.y))) {
      this.reset();
      return false;
    }
    this.lastSeen = now;
    const m = getFingerMetrics(hand,world);
    const thumb = thumbReach(hand,world);
    let pose = null;
    if (m.backCurled === 3 && m.indexCurled) pose = 'fist';
    if (m.backCurled === 3 && m.indexExtended && thumb !== null && thumb < .32) pose = 'point';
    if (m.backExtended === 3 && m.indexExtended) pose = 'palm';
    if (m.backExtended === 3 && m.indexCurled) pose = 'index-in';

    // Only a fully open walking posture can arm movement. Once armed, the
    // middle, ring and little fingers maintain it as the index finger bends.
    if (pose === 'palm' || (this.armed && m.backExtended === 3)) {
      const facing = facingOf(hand);
      if (this.candidate !== facing) { this.candidate = facing; this.since = now; }
      if (facing && now-this.since >= 500) this.armed = true;
      this.direction = this.armed ? facing : '';
      if (!this.direction || thumb === null || thumb >= .32) this.sprint = false;
      else if (pose === 'palm' && thumb <= .12) this.sprint = true;
    } else {
      this.candidate = this.direction = '';
      this.armed = this.sprint = false;
    }

    // Debounce both the starting posture and its opposite. Remaining in the
    // trigger pose cannot generate another edge, even after landing.
    if (now-this.lastPoseAt > 220) this.stablePose = null;
    if (pose) this.lastPoseAt = now;
    if (this.nextPose !== pose) { this.nextPose = pose; this.poseSince = now; }
    if (!pose || pose === this.stablePose || now-this.poseSince < 90) return false;
    const before = this.stablePose;
    this.stablePose = pose;
    return (before === 'fist' && pose === 'point') ||
      (before === 'palm' && pose === 'index-in' && Boolean(this.direction));
  }

  current(now) {
    if (now - this.lastSeen > 250) this.reset();
    return this.direction;
  }
}

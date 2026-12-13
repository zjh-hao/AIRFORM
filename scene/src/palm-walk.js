// Classifications arrive with the tracking packet. Debounce only delivered
// samples, using the same clock as visibility, input toggles and rendering.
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

  observe(sample, now) {
    if (!sample || now-this.lastSeen > 250) this.reset();
    if (!sample) return false;
    this.lastSeen = now;
    const { pose, backOpen, facing, sprint } = sample;
    if (pose === 'palm' || (this.armed && backOpen)) {
      if (this.candidate !== facing) { this.candidate = facing; this.since = now; }
      if (facing && now-this.since >= 500) this.armed = true;
      this.direction = this.armed ? facing : '';
      if (!this.direction) this.sprint = false;
      else if (sprint != null) this.sprint = sprint;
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

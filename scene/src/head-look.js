// Angles arrive in degrees in unmirrored camera space. Both the face normal
// and the player's yaw point left for positive yaw, and up for positive pitch.
const RAD = Math.PI / 180;
const MAX_AGE_MS = 350;
const DEAD_ZONE = { yaw: 12, pitch: 10 };

function turnSpeed(angle, deadZone, maximum) {
  const magnitude = Math.max(0, Math.abs(angle) - deadZone);
  return Math.sign(angle) * Math.min(maximum, magnitude * 2.8) * RAD;
}

export class HeadLook {
  constructor() {
    this.reset();
  }

  reset() {
    this.neutral = null;
    this.filtered = null;
    this.calibration = [];
    this.lastSample = null;
    this.lastSeen = -Infinity;
    this.status = 'calibrating';
  }

  observe(pose, now) {
    if (pose?.status !== 'tracked' || ![pose.yaw, pose.pitch, pose.sampleMs].every(Number.isFinite)) {
      this.filtered = null;
      this.calibration = [];
      this.status = pose?.status ?? 'unavailable';
      return;
    }
    if (this.lastSample === pose.sampleMs) return;
    const elapsed = now - this.lastSeen;
    if (elapsed > MAX_AGE_MS) {
      this.filtered = null;
      this.calibration = [];
    }
    this.lastSample = pose.sampleMs;
    this.lastSeen = now;
    if (!this.neutral) {
      const first = this.calibration[0];
      if (first && Math.hypot(first.yaw - pose.yaw, first.pitch - pose.pitch) > 4) this.calibration = [];
      this.calibration.push(pose);
      this.status = 'calibrating';
      if (this.calibration.length < 6) return;
      const mean = axis => this.calibration.reduce((sum, p) => sum + p[axis], 0) / this.calibration.length;
      this.neutral = { yaw: mean('yaw'), pitch: mean('pitch') };
      this.calibration = [];
    }
    const alpha = 1 - Math.exp(-elapsed / 85);
    const previous = this.filtered ?? pose;
    this.filtered = {
      yaw: previous.yaw + alpha * (pose.yaw - previous.yaw),
      pitch: previous.pitch + alpha * (pose.pitch - previous.pitch),
    };
    // Returning to neutral stops the corresponding axis on this sample.
    for (const axis of ['yaw', 'pitch']) {
      if (Math.abs(pose[axis] - this.neutral[axis]) <= DEAD_ZONE[axis]) this.filtered[axis] = this.neutral[axis];
    }
    this.status = 'tracked';
  }

  step(player, dt, now) {
    if (!this.filtered || !this.neutral || now - this.lastSeen > MAX_AGE_MS) return;
    const seconds = Math.min(dt, 0.05);
    player.yaw += turnSpeed(this.filtered.yaw - this.neutral.yaw, DEAD_ZONE.yaw, 70) * seconds;
    player.pitch += turnSpeed(this.filtered.pitch - this.neutral.pitch, DEAD_ZONE.pitch, 55) * seconds;
  }
}

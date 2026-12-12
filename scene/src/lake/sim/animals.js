// Adapted from Luminous Lake by Bles Software (MIT), https://github.com/stas4000/luminous-lake
// See assets/licenses/lake/LICENSE.txt.
// Autonomous animal simulations — pure module (no three imports).
// Every sim is deterministic given its Rng, delta-time driven, and exposes
// plain-data pose state that a view layer can map onto meshes.

import { clamp01, lerp } from './controls.js';
import { waveHeight } from './waves.js';

function turnToward(heading, target, maxTurn) {
  let d = target - heading;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const step = Math.max(-maxTurn, Math.min(maxTurn, d));
  return heading + step;
}

// AIRFORM: walkers only step onto ground canStand accepts (dry bank, clear of
// trunks and buildings). When the way ahead is blocked they veer to the
// nearest open bearing; if every bearing is blocked they face inland (away
// from the lake centre) and the caller picks a new waypoint. A straight line
// to a waypoint can therefore no longer cut across the lakebed.
const DETOURS = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0];
function stepOnLand(sim, dt) {
  if (!sim.canStand) {
    sim.x += Math.cos(sim.heading) * sim.speed * dt;
    sim.z += Math.sin(sim.heading) * sim.speed * dt;
    return true;
  }
  const probe = 0.9 + sim.speed * 0.35; // look a little ahead so muzzles and hooves stay dry too
  for (const turn of DETOURS) {
    const h = sim.heading + turn;
    const cx = Math.cos(h), sz = Math.sin(h);
    if (!sim.canStand(sim.x + cx * probe, sim.z + sz * probe) || !sim.canStand(sim.x + cx * probe * 0.5, sim.z + sz * probe * 0.5)) continue;
    if (turn) {
      sim.heading = turnToward(sim.heading, h, Math.max(dt * 5, Math.abs(turn) * 0.35));
      sim.speed *= 0.97;
    }
    const nx = sim.x + Math.cos(sim.heading) * sim.speed * dt;
    const nz = sim.z + Math.sin(sim.heading) * sim.speed * dt;
    if (sim.canStand(nx, nz)) { sim.x = nx; sim.z = nz; }
    return true;
  }
  sim.heading = turnToward(sim.heading, Math.atan2(sim.z, sim.x), Math.PI * 0.6);
  sim.speed *= 0.4;
  return false;
}

// ---------------------------------------------------------------- deer ----
// States: walk -> graze -> idle -> alert. Alert interrupts when disturbed.
export class DeerSim {
  constructor(rng, spot) {
    this.rng = rng;
    this.x = spot.x;
    this.z = spot.z;
    this.heading = rng.float(0, Math.PI * 2);
    this.state = 'idle';
    this.stateTime = rng.float(0.5, 2);
    this.speed = 0;
    this.legPhase = rng.float(0, Math.PI * 2);
    this.headDown = 0; // 0 up, 1 grazing
    this.alertness = 0;
    this.waypoint = { x: spot.x, z: spot.z };
    this.pickWaypoint = null; // injected: (sim) => ({x, z})
    this.canStand = null; // injected: (x, z) => boolean, dry bank only
  }

  _enter(state, minT, maxT) {
    this.state = state;
    this.stateTime = this.rng.float(minT, maxT);
  }

  disturb() {
    if (this.state !== 'alert') this._enter('alert', 1.2, 2.4);
  }

  update(dt) {
    this.stateTime -= dt;
    const grazing = this.state === 'graze';
    this.headDown += ((grazing ? 1 : 0) - this.headDown) * Math.min(1, dt * 3);
    this.alertness += ((this.state === 'alert' ? 1 : 0) - this.alertness) * Math.min(1, dt * 5);

    switch (this.state) {
      case 'walk': {
        const dx = this.waypoint.x - this.x;
        const dz = this.waypoint.z - this.z;
        const dist = Math.hypot(dx, dz);
        const targetHeading = Math.atan2(dz, dx);
        this.heading = turnToward(this.heading, targetHeading, dt * 2.2);
        this.speed = lerp(this.speed, 1.35, Math.min(1, dt * 2));
        if (!stepOnLand(this, dt)) this._newWaypoint();
        this.legPhase += this.speed * dt * 3.4;
        if (dist < 1.2 || this.stateTime <= 0) {
          this.speed = 0;
          this._enter(this.rng.chance(0.62) ? 'graze' : 'idle', 3, 8);
        }
        break;
      }
      case 'graze':
        if (this.stateTime <= 0) this._enter(this.rng.chance(0.25) ? 'idle' : 'walk', 4, 9);
        if (this.state === 'walk') this._newWaypoint();
        break;
      case 'idle':
        if (this.stateTime <= 0) {
          this._enter(this.rng.chance(0.7) ? 'walk' : 'graze', 3, 7);
          if (this.state === 'walk') this._newWaypoint();
        }
        break;
      case 'alert':
        this.speed = 0;
        if (this.stateTime <= 0) this._enter('idle', 1, 3);
        break;
      default:
        this._enter('idle', 1, 2);
    }
  }

  _newWaypoint() {
    if (this.pickWaypoint) this.waypoint = this.pickWaypoint(this);
  }
}

// ----------------------------------------------------------------- fox ----
// States: rest -> trot -> dash. Dashes hop between cover points quickly.
export class FoxSim {
  constructor(rng, spot) {
    this.rng = rng;
    this.x = spot.x;
    this.z = spot.z;
    this.heading = rng.float(0, Math.PI * 2);
    this.state = 'rest';
    this.stateTime = rng.float(1, 4);
    this.speed = 0;
    this.legPhase = 0;
    this.tailWag = rng.float(0, Math.PI * 2);
    this.waypoint = { x: spot.x, z: spot.z };
    this.pickWaypoint = null;
    this.canStand = null;
  }

  _enter(state, minT, maxT) {
    this.state = state;
    this.stateTime = this.rng.float(minT, maxT);
  }

  update(dt) {
    this.stateTime -= dt;
    this.tailWag += dt * (this.state === 'dash' ? 9 : 3);
    if (this.state === 'rest') {
      this.speed = 0;
      if (this.stateTime <= 0) {
        if (this.pickWaypoint) this.waypoint = this.pickWaypoint(this);
        this._enter(this.rng.chance(0.45) ? 'dash' : 'trot', 6, 14);
      }
      return;
    }
    const dx = this.waypoint.x - this.x;
    const dz = this.waypoint.z - this.z;
    const dist = Math.hypot(dx, dz);
    const dash = this.state === 'dash';
    this.heading = turnToward(this.heading, Math.atan2(dz, dx), dt * (dash ? 4.5 : 2.8));
    this.speed = lerp(this.speed, dash ? 5.2 : 2.1, Math.min(1, dt * 3));
    if (!stepOnLand(this, dt) && this.pickWaypoint) this.waypoint = this.pickWaypoint(this);
    this.legPhase += this.speed * dt * 4.2;
    if (dist < 1 || this.stateTime <= 0) {
      this.speed = 0;
      this._enter('rest', 2.5, 7);
    }
  }
}

// ---------------------------------------------------------------- birds ---
// AIRFORM: a handful of birds flying like birds. Gulls cruise the lake on
// smooth, banked turns toward wandering waypoints: bouts of wingbeats while
// they climb, long glides while they sink, and now and then a shallow glide
// down to skim the water before beating back up. A single raptor soars high
// above in slow, wide thermal circles, wings held in a shallow V. Turn rate,
// climb rate and bank all ease in, so nothing snaps or yo-yos.
const G = 9.81;
const wrapAngle = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Distance from point (px, pz) to the segment a-b. */
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp01(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

export class BirdSim {
  /**
   * @param {object} opts
   *  kind: 'gull' | 'raptor'
   *  lakeR: radius the gulls keep within (they only cross the bank high up)
   *  keepOut: [{x, z, r, minY, steer}] — fly at least minY above these discs (islet, pier);
   *           with steer, a bird too low to clear one also turns away from it
   */
  constructor(rng, index, { kind = 'gull', lakeR = 40, keepOut = [] } = {}) {
    this.rng = rng;
    this.kind = kind;
    this.lakeR = lakeR;
    this.keepOut = keepOut;
    const a = rng.float(0, Math.PI * 2), r = rng.float(10, lakeR * 0.8);
    this.x = Math.cos(a) * r;
    this.z = Math.sin(a) * r;
    this.heading = rng.float(-Math.PI, Math.PI);
    this.turn = 0; // rad/s, eased
    this.vy = 0;
    this.bank = 0;
    this.pitch = 0;
    // Wing state for the view: shoulder / wrist angles (radians, + = up) and fold.
    this.wing = 0.08;
    this.wrist = -0.04;
    this.fold = 0;
    this.flapPhase = rng.float(0, Math.PI * 2);
    this.flapAmt = 0;
    this.beatsLeft = 0;
    this.glideLeft = rng.float(0.5, 3);
    if (kind === 'raptor') {
      this.speed = 6.2;
      this.y = rng.float(48, 58);
      this.cx = rng.float(-20, 20);
      this.cz = rng.float(-40, -10);
      this.circleR = rng.float(26, 34);
      this.dir = rng.sign();
      this.climb = 0.35;
      this.flapHz = 2.2;
      this.soarFlapIn = rng.float(6, 20);
      this.heading = Math.atan2(this.z - this.cz, this.x - this.cx) + this.dir * Math.PI / 2;
    } else {
      this.speed = rng.float(7.2, 8.6);
      this.cruise = this.speed;
      this.y = rng.float(11, 22);
      this.flapHz = rng.float(2.7, 3.3);
      this.skimming = false;
      this.skimRun = 0;
      this._pickTarget();
    }
  }

  /** Lowest safe height at (x, z): high over the forest, clear of the islet pines and the pier. */
  floorAt(x, z) {
    let f = 2 + smoothstep(this.lakeR + 8, this.lakeR + 20, Math.hypot(x, z)) * 28;
    for (const k of this.keepOut) {
      const d = Math.hypot(x - k.x, z - k.z);
      f = Math.max(f, k.minY * (1 - smoothstep(k.r, k.r + 10, d)));
    }
    return f;
  }

  /** Open water straight ahead for `dist` metres: low flight stays clear of the bank and the islet. */
  _clearAhead(dist) {
    const ex = this.x + Math.cos(this.heading) * dist, ez = this.z + Math.sin(this.heading) * dist;
    return Math.hypot(ex, ez) < this.lakeR + 8 && this.floorAt(ex, ez) < 2.5
      && !this.keepOut.some((k) => k.steer && segDist(k.x, k.z, this.x, this.z, ex, ez) < k.r + 10);
  }

  _pickTarget() {
    const rng = this.rng;
    const skim = !this.skimming && rng.chance(0.2);
    for (let i = 0; i < 30; i++) {
      // Mostly ahead: birds rarely reverse course on a whim.
      const a = this.heading + rng.float(-1.0, 1.0) * (i < 20 ? 1 : 2.8);
      const d = rng.float(skim ? 40 : 30, skim ? 70 : 75);
      const x = this.x + Math.cos(a) * d, z = this.z + Math.sin(a) * d;
      if (Math.hypot(x, z) > this.lakeR * (skim ? 0.85 : 1)) continue;
      const floor = this.floorAt(x, z);
      if (skim && floor > 2.5) continue;
      const y = skim ? rng.float(1.1, 1.7) : Math.max(floor + 3, rng.float(7, 22));
      if (this.keepOut.some((k) => k.steer && Math.min(y, this.y) < k.minY && segDist(k.x, k.z, this.x, this.z, x, z) < k.r + 12)) continue;
      this.target = { x, z, y };
      this.skimming = skim;
      this.targetTime = rng.float(10, 18);
      this.skimRun = 0;
      return;
    }
    // Nothing fits ahead: head back over the middle of the lake.
    this.target = { x: rng.float(-12, 12), z: rng.float(-12, 12), y: rng.float(12, 20) };
    this.skimming = false;
    this.targetTime = 14;
    this.skimRun = 0;
  }

  /** Wingbeats while beatsLeft > 0, easing back to the glide pose between bouts. */
  _wings(dt, glideWing, glideWrist) {
    const TAU = Math.PI * 2;
    if (this.beatsLeft > 0) {
      const before = this.flapPhase;
      this.flapPhase += dt * this.flapHz * TAU;
      if (Math.floor(this.flapPhase / TAU) > Math.floor(before / TAU)) this.beatsLeft--;
      this.flapAmt = Math.min(1, this.flapAmt + dt * 5);
    } else {
      this.flapAmt = Math.max(0, this.flapAmt - dt * 3);
    }
    const s = Math.sin(this.flapPhase), c = Math.cos(this.flapPhase);
    this.wing = lerp(glideWing, 0.12 + s * 0.62, this.flapAmt);
    this.wrist = lerp(glideWrist, s * 0.5 - c * 0.18, this.flapAmt); // the hand lags the arm
    this.fold = this.flapAmt * Math.max(0, c) * 0.4; // hands tuck in on the upstroke
  }

  update(dt) {
    if (dt <= 0) return;
    if (this.kind === 'raptor') return this._soar(dt);
    this.targetTime -= dt;
    // Skim: once down near the water, run low and straight for a few seconds, then climb away.
    if (this.skimming) {
      if (this.y < 2.4 && this.skimRun === 0) this.skimRun = this._clearAhead(26) ? this.rng.float(2, 3.5) : -1;
      if (this.skimRun !== 0) {
        this.skimRun -= dt;
        this.target.x = this.x + Math.cos(this.heading) * 20;
        this.target.z = this.z + Math.sin(this.heading) * 20;
        if (this.skimRun <= 0 || !this._clearAhead(18)) {
          this.skimming = false;
          this._pickTarget();
          this.skimming = false;
          this.target.y = Math.max(this.target.y, 13);
        }
      }
    }
    let dx = this.target.x - this.x, dz = this.target.z - this.z;
    const dist = Math.hypot(dx, dz);
    if (this.skimRun === 0 && (dist < (this.skimming ? 6 : 12) || this.targetTime <= 0)) {
      const ex = this.target.x + Math.cos(this.heading) * 25, ez = this.target.z + Math.sin(this.heading) * 25;
      if (this.skimming && this.y > 2.4 && this.targetTime > 0 && this._clearAhead(30)) {
        this.target.x = ex; this.target.z = ez; // still too high: keep gliding down along the line
      } else {
        this.skimming = false;
        this._pickTarget();
        if (!this.skimming) this.target.y = Math.max(this.target.y, this.y < 6 ? 13 : 0);
      }
      dx = this.target.x - this.x; dz = this.target.z - this.z;
    }
    // Desired direction: toward the target, bent away from keep-out discs while too low to clear them.
    let vx = dx / (Math.hypot(dx, dz) || 1), vz = dz / (Math.hypot(dx, dz) || 1);
    let avoiding = false;
    for (const k of this.keepOut) {
      if (!k.steer || this.y > k.minY - 1) continue;
      const ox = this.x - k.x, oz = this.z - k.z, d = Math.hypot(ox, oz) || 1;
      // Look ahead: an obstacle in front is avoided from much further out than one alongside.
      const ahead = -(ox * Math.cos(this.heading) + oz * Math.sin(this.heading)) / d;
      const w = Math.max(0, 1 - (d - k.r) / (ahead > 0 ? 40 : 22)) * (2 + 3 * Math.max(0, ahead));
      if (w > 0.5) avoiding = true;
      vx += (ox / d) * w; vz += (oz / d) * w;
    }
    // Drift back over the water rather than out over the forest.
    const rr = Math.hypot(this.x, this.z);
    if (rr > this.lakeR + 2) {
      const w = Math.min(2.5, (rr - this.lakeR - 2) / 6);
      vx -= (this.x / rr) * w; vz -= (this.z / rr) * w;
    }
    // Ease the turn rate toward the bearing error; wide, banked turns (~0.5 rad/s at most).
    const err = wrapAngle(Math.atan2(vz, vx) - this.heading);
    const maxTurn = avoiding ? 0.75 : 0.5;
    const want = Math.max(-maxTurn, Math.min(maxTurn, err * (this.skimRun > 0 && !avoiding ? 0.3 : 0.7)));
    this.turn += (want - this.turn) * Math.min(1, dt * (avoiding ? 2 : 1.2));
    this.heading = wrapAngle(this.heading + this.turn * dt);
    // Height: glide down gently, climb on wingbeats, never below the local floor.
    let ahead = this.floorAt(this.x, this.z);
    for (const d of [10, 20]) ahead = Math.max(ahead, this.floorAt(this.x + Math.cos(this.heading) * d, this.z + Math.sin(this.heading) * d));
    const goalY = Math.max(this.target.y, this.skimming ? ahead - 1.5 : ahead);
    const maxSink = this.skimming ? 2.6 : 1.8;
    const urgent = this.y < ahead - 3; // something tall ahead: climb hard
    const wantVy = Math.max(-maxSink, Math.min(urgent ? 3.2 : 1.6, (goalY - this.y) * (urgent ? 0.6 : 0.32)));
    this.vy += (wantVy - this.vy) * Math.min(1, dt * (urgent ? 2 : 0.9));
    // Gliding trades height for speed; climbing costs it.
    this.speed += ((this.cruise - this.vy * 0.5) - this.speed) * Math.min(1, dt * 0.6);
    this.x += Math.cos(this.heading) * this.speed * dt;
    this.z += Math.sin(this.heading) * this.speed * dt;
    this.y = Math.max(0.9, this.y + this.vy * dt);
    this.bank += (Math.atan(this.speed * this.turn / G) - this.bank) * Math.min(1, dt * 3);
    this.pitch += (Math.atan2(this.vy, this.speed) * 0.8 - this.pitch) * Math.min(1, dt * 2);
    // Bouts of wingbeats between glides; climbing calls for more beats.
    const wantBeats = (this.vy > 0.8 && !this.skimming) || urgent ? 3 : 0;
    if (this.beatsLeft === 0) {
      this.glideLeft -= dt;
      if (this.glideLeft <= 0 || wantBeats > 0) {
        this.beatsLeft = Math.max(wantBeats, this.rng.int(2, 6));
        this.glideLeft = this.rng.float(2.2, 5.5) * (this.vy < -0.4 ? 1.5 : 1);
      }
    }
    this._wings(dt, 0.07, -0.05);
  }

  _soar(dt) {
    // Thermal circling: constant-radius turn around a slowly drifting centre.
    // The thermal wanders slowly over the lake on a closed, bounded loop.
    this.soarT = (this.soarT ?? this.rng.float(0, 600)) + dt;
    this.cx = 18 * Math.sin(this.soarT * 0.011);
    this.cz = -12 + 22 * Math.sin(this.soarT * 0.0073 + 1.1);
    const rx = this.x - this.cx, rz = this.z - this.cz;
    const r = Math.hypot(rx, rz) || 1;
    // Tangent heading, corrected toward the circle radius.
    const tangent = Math.atan2(rz, rx) + this.dir * Math.PI / 2;
    const inward = Math.max(-1.2, Math.min(1.2, (r - this.circleR) * 0.03));
    const want = wrapAngle(tangent + this.dir * inward - this.heading);
    const turn = this.dir * this.speed / this.circleR + want * 0.5;
    this.turn += (turn - this.turn) * Math.min(1, dt * 0.8);
    this.heading = wrapAngle(this.heading + this.turn * dt);
    this.x += Math.cos(this.heading) * this.speed * dt;
    this.z += Math.sin(this.heading) * this.speed * dt;
    // Rise in the thermal, then glide down and find the next one.
    if (this.y > 64) this.climb = -0.45;
    if (this.y < 46) this.climb = 0.35;
    this.vy += (this.climb - this.vy) * Math.min(1, dt * 0.3);
    this.y += this.vy * dt;
    this.bank += (Math.atan(this.speed * this.turn / G) - this.bank) * Math.min(1, dt * 2);
    this.pitch = Math.atan2(this.vy, this.speed) * 0.6;
    // A few lazy beats now and then; otherwise wings held in a soaring V.
    this.soarFlapIn -= dt;
    if (this.soarFlapIn <= 0 && this.beatsLeft === 0) { this.beatsLeft = 3; this.soarFlapIn = this.rng.float(18, 34); }
    this._wings(dt, 0.16, 0.06);
  }
}

// ---------------------------------------------------------------- ducks ---
// AIRFORM: mallards paddle about like mallards rather than riding a carousel.
// Each cruises at its own easy pace on gently curving courses, now and then
// stops paddling and drifts for a while, and swings away before the
// shallows, the pier and the islet (canSwim, injected by the view: a probe
// ahead along its heading). A drake keeps station a little behind and to one
// side of the hen he follows. The duck always moves the way it faces, with a
// slight surge on each stroke; a resting duck drifts slowly downwind.
export class DuckSim {
  constructor(rng, index) {
    this.rng = rng;
    const a = (index / 6) * Math.PI * 2 + rng.float(-0.3, 0.3), r = rng.float(10, 24);
    this.x = Math.cos(a) * r;
    this.z = Math.sin(a) * r;
    this.y = 0;
    this.heading = rng.float(0, Math.PI * 2);
    this.speed = 0;
    this.cruise = rng.float(0.3, 0.5); // m/s: its own easy paddling pace
    this.turn = 0;
    this.turnTarget = 0;
    this.turnTimer = 0;
    this.state = 'paddle';
    this.stateTime = rng.float(8, 22);
    this.stroke = rng.float(0, Math.PI * 2);
    this.leader = null; // a duck to follow (set by the view)
    this.slot = 1; // which side of the leader to keep to (-1 / 1)
    this.canSwim = null; // injected: (x, z) => open water, deep enough
  }

  _enter(state, minT, maxT) {
    this.state = state;
    this.stateTime = this.rng.float(minT, maxT);
  }

  update(dt, time, calmness, wind) {
    const rng = this.rng;
    this.stateTime -= dt;
    let targetSpeed;
    const L = this.leader;
    if (L) {
      // Station behind the leader and a little to one side; close up quickly, then match its pace.
      // Arrive, don't chase: aim a little ahead along the leader's course, speed up or ease off by
      // how far the station is ahead or behind, and never turn round for a station that is behind.
      const ch = Math.cos(L.heading), sh = Math.sin(L.heading);
      const tx = L.x - ch * 1.15 - sh * 0.5 * this.slot, tz = L.z - sh * 1.15 + ch * 0.5 * this.slot;
      const fx = Math.cos(this.heading), fz = Math.sin(this.heading);
      const dx = tx - this.x, dz = tz - this.z;
      const along = dx * fx + dz * fz;
      const aimX = tx + ch * 1.2 - this.x, aimZ = tz + sh * 1.2 - this.z; // a point down the leader's track
      const want = along > -0.3 ? Math.atan2(aimZ, aimX) : L.heading;
      this.turnTarget = Math.max(-0.6, Math.min(0.6, wrapAngle(want - this.heading) * 0.9));
      targetSpeed = Math.max(0, Math.min(0.7, L.speed + along * 0.35));
    } else if (this.state === 'drift') {
      targetSpeed = 0.02;
      this.turnTarget *= Math.max(0, 1 - dt);
      if (this.stateTime <= 0) this._enter('paddle', 12, 32);
    } else {
      targetSpeed = this.cruise;
      this.turnTimer -= dt;
      if (this.turnTimer <= 0) {
        this.turnTarget = rng.float(-0.26, 0.26);
        this.turnTimer = rng.float(2.5, 7);
      }
      if (this.stateTime <= 0) this._enter('drift', 4, 12);
    }
    // Shallows, pier and islet: probe ahead and swing toward the first open bearing.
    if (this.canSwim) {
      const look = 1.6 + this.speed * 5;
      const open = (h) => this.canSwim(this.x + Math.cos(h) * look, this.z + Math.sin(h) * look);
      if (!open(this.heading)) {
        for (const d of [0.45, -0.45, 0.9, -0.9, 1.5, -1.5, 2.3, -2.3, Math.PI]) {
          if (open(this.heading + d)) { this.turnTarget = Math.sign(d) * 0.85; break; }
        }
        targetSpeed = Math.min(targetSpeed, 0.22);
      }
    }
    this.turn += (this.turnTarget - this.turn) * Math.min(1, dt * 1.6);
    this.heading = wrapAngle(this.heading + this.turn * dt);
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 0.9);
    // About one and a half strokes a second, each a small surge.
    this.stroke += dt * 9.5;
    const v = this.speed * (1 + 0.12 * Math.sin(this.stroke));
    const nx = this.x + Math.cos(this.heading) * v * dt + wind * 0.035 * dt;
    const nz = this.z + Math.sin(this.heading) * v * dt + wind * 0.018 * dt;
    if (!this.canSwim || this.canSwim(nx, nz)) {
      this.x = nx;
      this.z = nz;
    }
    this.y = waveHeight(this.x, this.z, time, calmness, wind) * 0.9 + 0.08;
  }
}

// ----------------------------------------------------------------- fish ---
// Swim just under the surface so they read through the transparent water;
// periodic arc jumps with splash events at entry/exit.
const SWIM_DEPTH = -0.28;
export class FishSim {
  constructor(rng) {
    this.rng = rng;
    this.angle = rng.float(0, Math.PI * 2);
    this.radius = rng.float(6, 25); // AIRFORM: stays clear of the islet
    this.angularSpeed = rng.float(0.05, 0.14) * rng.sign();
    this.state = 'swim';
    this.jumpTimer = rng.float(4, 18);
    this.jumpT = 0;
    this.jumpHeight = rng.float(1.2, 2.4);
    this.x = 0;
    this.y = SWIM_DEPTH;
    this.z = 0;
    this.heading = 0;
    this.splash = null; // set to {x, z} for one frame when a splash happens
  }

  update(dt) {
    this.splash = null;
    if (this.state === 'swim') {
      this.jumpTimer -= dt;
      this.angle += this.angularSpeed * dt;
      this.x = Math.cos(this.angle) * this.radius;
      this.z = Math.sin(this.angle) * this.radius;
      this.y = SWIM_DEPTH;
      this.heading = this.angle + (this.angularSpeed > 0 ? Math.PI / 2 : -Math.PI / 2);
      if (this.jumpTimer <= 0) {
        this.state = 'jump';
        this.jumpT = 0;
        this.jumpHeight = this.rng.float(1.2, 2.6);
        this.splash = { x: this.x, z: this.z };
      }
    } else {
      this.jumpT += dt / 1.1;
      const t = Math.min(1, this.jumpT);
      this.angle += this.angularSpeed * dt * 2.2;
      this.x = Math.cos(this.angle) * this.radius;
      this.z = Math.sin(this.angle) * this.radius;
      this.y = SWIM_DEPTH + Math.sin(t * Math.PI) * (this.jumpHeight - SWIM_DEPTH);
      if (this.jumpT >= 1) {
        this.state = 'swim';
        this.jumpTimer = this.rng.float(6, 22);
        this.splash = { x: this.x, z: this.z };
      }
    }
  }
}

// ------------------------------------------------------------- fireflies ---
export class FireflySim {
  constructor(rng, anchors, count) {
    this.rng = rng;
    this.points = [];
    for (let i = 0; i < count; i++) {
      const a = anchors[rng.int(0, anchors.length)];
      this.points.push({
        ax: a.x,
        az: a.z,
        x: a.x,
        y: rng.float(0.4, 3),
        z: a.z,
        phase: rng.float(0, Math.PI * 2),
        speed: rng.float(0.4, 1.2),
        radius: rng.float(0.6, 3.2),
        twinkle: rng.float(2, 6)
      });
    }
  }

  // Writes xyz + brightness into out (Float32Array of 4 per point).
  update(dt, time, density, out) {
    const n = this.points.length;
    const active = Math.round(n * clamp01(density));
    for (let i = 0; i < n; i++) {
      const p = this.points[i];
      p.phase += dt * p.speed;
      const o = i * 4;
      if (i >= active) {
        out[o + 3] = 0;
        continue;
      }
      out[o] = p.ax + Math.cos(p.phase) * p.radius + Math.sin(p.phase * 2.7) * 0.5;
      out[o + 1] = p.y + Math.sin(p.phase * 1.3 + p.az) * 0.8;
      out[o + 2] = p.az + Math.sin(p.phase * 0.9) * p.radius;
      out[o + 3] = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * p.twinkle + p.phase * 3));
    }
    return active;
  }
}

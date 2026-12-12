// 镜湖 ambience: lapping water, wind in the pines, daytime birdsong and night
// crickets, all synthesised with WebAudio (no sound files). Matches the
// {start, update, muted} surface the station audio exposes to the HUD.

export function createLakeAmbience({ nightFactor = () => 0, shoreDistance = () => 0, windLevel = () => 0.45 } = {}) {
  let ac = null, master = null, water = null, wind = null, crickets = null, muted = false, chirpAt = 2;

  function noiseBuffer(seconds, brown) {
    const len = Math.floor(ac.sampleRate * seconds), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }
  function loop(buffer, filterType, freq, q, gain) {
    const src = ac.createBufferSource(); src.buffer = buffer; src.loop = true;
    const f = ac.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(master); src.start();
    return { src, f, g };
  }

  function start() {
    if (ac) { ac.resume?.().catch(() => {}); return; }
    try { ac = new AudioContext(); } catch { return; }
    master = ac.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ac.destination);
    water = loop(noiseBuffer(6, true), 'lowpass', 420, 0.6, 0.0);
    wind = loop(noiseBuffer(5, false), 'bandpass', 700, 0.45, 0.0);
    // crickets: a high carrier gated by a fast pulse train
    const osc = ac.createOscillator(); osc.type = 'sine'; osc.frequency.value = 4300;
    const gate = ac.createGain(); gate.gain.value = 0.5;
    const lfo = ac.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 24;
    const lfoDepth = ac.createGain(); lfoDepth.gain.value = 0.5;
    lfo.connect(lfoDepth).connect(gate.gain);
    const level = ac.createGain(); level.gain.value = 0;
    osc.connect(gate).connect(level).connect(master); osc.start(); lfo.start();
    crickets = level;
  }

  function chirp(t0) {
    const n = 2 + Math.floor(Math.random() * 4), base = 2600 + Math.random() * 1600;
    for (let i = 0; i < n; i++) {
      const t = t0 + i * (0.09 + Math.random() * 0.05);
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * (1.25 + Math.random() * 0.4), t + 0.07);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.045, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.08);
      o.connect(g).connect(master); o.start(t); o.stop(t + 0.1);
    }
  }

  return {
    start,
    get muted() { return muted; },
    set muted(v) { muted = !!v; if (master) master.gain.setTargetAtTime(muted ? 0 : 0.5, ac.currentTime, 0.08); },
    update(camera, dt) {
      if (!ac || ac.state !== 'running') return;
      const t = ac.currentTime, night = nightFactor(), near = Math.max(0, 1 - shoreDistance() / 30);
      const swell = 0.75 + 0.25 * Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1.3);
      water.g.gain.setTargetAtTime((0.05 + 0.33 * near) * swell, t, 0.3);
      wind.g.gain.setTargetAtTime(0.012 + windLevel() * 0.05, t, 0.5);
      wind.f.frequency.setTargetAtTime(520 + 260 * Math.sin(t * 0.21), t, 0.8);
      crickets.gain.setTargetAtTime(Math.max(0, night - 0.35) * 0.02, t, 0.6);
      chirpAt -= dt;
      if (chirpAt <= 0) { chirpAt = 2.5 + Math.random() * 6; if (night < 0.4) chirp(t + 0.02); }
    },
  };
}

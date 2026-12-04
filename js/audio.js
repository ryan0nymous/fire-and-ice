// Tiny synthesized sound effects (Web Audio) — no audio files needed.
(function (root) {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let enabled = true;
  try { enabled = localStorage.getItem('fireice.sound') !== 'off'; } catch (e) { /* storage unavailable */ }

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }

  function tone(freq, dur, { type = 'sine', vol = 0.5, slide = 0, delay = 0 } = {}) {
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur, { freq = 1200, q = 1, vol = 0.4, type = 'bandpass', sweep = 0, delay = 0 } = {}) {
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  const sounds = {
    walk() { noise(0.05, { freq: 900, q: 2, vol: 0.12 }); },
    turn() { tone(520, 0.04, { type: 'triangle', vol: 0.08 }); },
    climb() { tone(330, 0.09, { type: 'triangle', vol: 0.18, slide: 1.6 }); },
    push() { noise(0.12, { freq: 400, q: 1, vol: 0.35, type: 'lowpass' }); tone(140, 0.1, { type: 'triangle', vol: 0.25, slide: 0.7 }); },
    create() {
      tone(880, 0.18, { type: 'sine', vol: 0.22, slide: 1.5 });
      tone(1320, 0.22, { type: 'sine', vol: 0.12, slide: 1.4, delay: 0.04 });
      noise(0.15, { freq: 6000, q: 3, vol: 0.08, type: 'highpass' });
    },
    destroy() { noise(0.16, { freq: 3500, q: 1.5, vol: 0.3, sweep: 0.4 }); tone(700, 0.1, { type: 'square', vol: 0.05, slide: 0.5 }); },
    land() { noise(0.08, { freq: 300, q: 1, vol: 0.25, type: 'lowpass' }); },
    sizzle() { noise(0.6, { freq: 4000, q: 0.7, vol: 0.4, sweep: 0.35 }); noise(0.25, { freq: 200, vol: 0.2, type: 'lowpass' }); },
    blocked() { tone(110, 0.06, { type: 'square', vol: 0.06 }); },
    win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.35, { type: 'triangle', vol: 0.2, delay: i * 0.09 })); },
    dead() { tone(440, 0.6, { type: 'sawtooth', vol: 0.12, slide: 0.25 }); noise(0.5, { freq: 1500, vol: 0.25, sweep: 0.3 }); },
    undo() { tone(600, 0.06, { type: 'triangle', vol: 0.08, slide: 0.7 }); },
  };

  root.Sfx = {
    play(name) {
      if (!enabled || !sounds[name] || !ensure()) return;
      sounds[name]();
    },
    get enabled() { return enabled; },
    toggle() {
      enabled = !enabled;
      try { localStorage.setItem('fireice.sound', enabled ? 'on' : 'off'); } catch (e) { /* ignore */ }
      if (enabled) ensure();
      return enabled;
    },
  };
})(this);

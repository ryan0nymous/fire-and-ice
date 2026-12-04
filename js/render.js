// Canvas renderer: draws a Game with smooth movement, particles and themed backgrounds.
(function (root) {
  'use strict';

  const T = 48;           // tile size in canvas units
  const STEP_MS = 100;    // must match the physics tick in main.js

  const THEMES = [
    { name: 'Glacier',    sky: ['#0a1636', '#1f3c72'], stone: ['#8090b8', '#56648e'], mortar: 'rgba(22,30,64,0.55)', snow: '#f4f9ff', aurora: ['#4dffc3', '#5ab8ff'] },
    { name: 'Ember Cave', sky: ['#1b0c12', '#41191c'], stone: ['#93726a', '#624742'], mortar: 'rgba(36,12,12,0.55)', snow: '#f6ebe2', aurora: null },
    { name: 'Crystal',    sky: ['#130b31', '#33206a'], stone: ['#9384cc', '#5f519a'], mortar: 'rgba(24,12,56,0.5)',  snow: '#f5efff', aurora: ['#ff7ae0', '#8f7bff'] },
    { name: 'Pine Forest',sky: ['#06171a', '#11403a'], stone: ['#759a85', '#4b6a59'], mortar: 'rgba(6,28,22,0.55)',  snow: '#f0fbf4', aurora: ['#9dff8a', '#4de0c8'] },
  ];

  // Deterministic pseudo-random from integers, for stable brick shading and star fields.
  function hash(a, b, c = 0) {
    let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  class Renderer {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.editor = !!opts.editor;
      this.visuals = new Map();
      this.particles = [];
      this.snow = [];
      this.time = 0;
      this.theme = THEMES[0];
      this.hover = null;
      this.hidePlayer = false;
      this.shake = 0;
    }

    setLevel(game, themeIndex = 0, { keepVisuals = false } = {}) {
      this.game = game;
      this.theme = THEMES[((themeIndex % THEMES.length) + THEMES.length) % THEMES.length];
      const sizeChanged = this.w !== game.w || this.h !== game.h;
      this.w = game.w;
      this.h = game.h;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.w * T * this.dpr);
      this.canvas.height = Math.round(this.h * T * this.dpr);
      this.buildWalls();
      if (!keepVisuals) {
        this.visuals.clear();
        this.particles = [];
      }
      if (sizeChanged || !this.snow.length) this.makeSnow();
      this.sync(true);
      this.fit();
    }

    // Scale the canvas to fill its container while keeping whole proportions.
    fit() {
      const box = this.canvas.parentElement;
      if (!box || !this.w) return;
      const cs = getComputedStyle(box);
      const aw = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const ah = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const s = Math.max(0.2, Math.min(aw / (this.w * T), ah / (this.h * T), 2.2));
      this.canvas.style.width = Math.floor(this.w * T * s) + 'px';
      this.canvas.style.height = Math.floor(this.h * T * s) + 'px';
    }

    // Convert a mouse event into a tile coordinate.
    cellAt(ev) {
      const r = this.canvas.getBoundingClientRect();
      const x = Math.floor(((ev.clientX - r.left) / r.width) * this.w);
      const y = Math.floor(((ev.clientY - r.top) / r.height) * this.h);
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
      return { x, y };
    }

    makeSnow() {
      this.snow = [];
      const n = Math.round(this.w * this.h * 0.35);
      for (let i = 0; i < n; i++) {
        this.snow.push({
          x: Math.random() * this.w * T,
          y: Math.random() * this.h * T,
          r: 0.6 + Math.random() * 1.6,
          vy: 8 + Math.random() * 18,
          ph: Math.random() * Math.PI * 2,
        });
      }
    }

    // ------------------------------------------------------------ static wall layer
    buildWalls() {
      const g = this.game;
      const c = document.createElement('canvas');
      c.width = this.canvas.width;
      c.height = this.canvas.height;
      const ctx = c.getContext('2d');
      ctx.scale(this.dpr, this.dpr);
      const th = this.theme;
      const isW = (x, y) => x < 0 || y < 0 || x >= g.w || y >= g.h || g.grid[y * g.w + x] === 1;

      for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
          if (!isW(x, y)) continue;
          const px = x * T, py = y * T;
          // bricks: half-tile rows, staggered, each with its own subtle shade
          for (let r = 0; r < 2; r++) {
            const row = y * 2 + r;
            const off = (row % 2) * (T / 2);
            const by = py + r * (T / 2);
            for (let bx = px - off - T; bx < px + T; bx += T) {
              const x0 = Math.max(px, bx), x1 = Math.min(px + T, bx + T);
              if (x1 <= x0) continue;
              const k = hash(Math.round((bx + off) / T), row, 7);
              const grad = ctx.createLinearGradient(0, by, 0, by + T / 2);
              grad.addColorStop(0, th.stone[0]);
              grad.addColorStop(1, th.stone[1]);
              ctx.fillStyle = grad;
              ctx.fillRect(x0, by, x1 - x0, T / 2);
              ctx.fillStyle = k < 0.5 ? `rgba(0,0,0,${0.12 * (0.5 - k)})` : `rgba(255,255,255,${0.1 * (k - 0.5)})`;
              ctx.fillRect(x0, by, x1 - x0, T / 2);
            }
            ctx.fillStyle = th.mortar;
            ctx.fillRect(px, by + T / 2 - 2, T, 2);
            for (let jx = px - off; jx <= px + T; jx += T) {
              if (jx > px && jx < px + T) ctx.fillRect(jx - 1, by, 2, T / 2);
            }
          }
          // exposed edges
          if (!isW(x, y + 1)) {
            ctx.fillStyle = 'rgba(0,0,0,0.32)';
            ctx.fillRect(px, py + T - 5, T, 5);
          }
          if (!isW(x - 1, y)) {
            ctx.fillStyle = 'rgba(255,255,255,0.10)';
            ctx.fillRect(px, py, 3, T);
          }
          if (!isW(x + 1, y)) {
            ctx.fillStyle = 'rgba(0,0,0,0.22)';
            ctx.fillRect(px + T - 3, py, 3, T);
          }
        }
      }

      // snow caps and icicles drawn after all bricks so they overlap neighbours cleanly
      for (let y = 0; y < g.h; y++) {
        for (let x = 0; x < g.w; x++) {
          if (!isW(x, y)) continue;
          const px = x * T, py = y * T;
          if (!isW(x, y - 1)) {
            const l = !isW(x - 1, y) || isW(x - 1, y - 1) ? 2 : -1;
            const r = !isW(x + 1, y) || isW(x + 1, y - 1) ? 2 : -1;
            ctx.fillStyle = 'rgba(10,20,50,0.25)';
            ctx.fillRect(px, py + 7, T, 4);
            ctx.fillStyle = th.snow;
            ctx.beginPath();
            ctx.moveTo(px + l, py + 2);
            ctx.quadraticCurveTo(px + T / 2, py - 3, px + T - r, py + 2);
            const k1 = hash(x, y, 1), k2 = hash(x, y, 2);
            ctx.lineTo(px + T - r, py + 7 + k1 * 3);
            ctx.quadraticCurveTo(px + T * 0.75, py + 12 + k2 * 4, px + T * 0.55, py + 8);
            ctx.quadraticCurveTo(px + T * 0.3, py + 6 + k1 * 6, px + l, py + 8 + k2 * 2);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.9)';
            ctx.fillRect(px + 6, py + 1, T * 0.35, 1.5);
          }
          if (!isW(x, y + 1) && y + 1 < g.h) {
            ctx.fillStyle = 'rgba(200,236,255,0.75)';
            const n = 1 + Math.floor(hash(x, y, 3) * 3);
            for (let i = 0; i < n; i++) {
              const ix = px + 8 + hash(x, y, 10 + i) * (T - 16);
              const ih = 5 + hash(x, y, 20 + i) * 9;
              ctx.beginPath();
              ctx.moveTo(ix - 3, py + T);
              ctx.lineTo(ix + 3, py + T);
              ctx.lineTo(ix, py + T + ih);
              ctx.closePath();
              ctx.fill();
            }
          }
        }
      }
      this.wallLayer = c;
    }

    // ------------------------------------------------------------ state sync
    // Match visuals to the game's objects. New objects pop in; removed ones burst.
    sync(instant = false) {
      const g = this.game;
      const seen = new Set();
      for (const o of g.objs) {
        let v = this.visuals.get(o.id);
        if (!v) {
          v = { kind: o.kind, x: o.x, y: o.y, pop: instant ? 1 : 0, seed: Math.random() * 100 };
          this.visuals.set(o.id, v);
        }
        if (v.kind !== o.kind && !instant && o.kind === 'burning') v.lit = 0; // jar just caught fire
        v.kind = o.kind;
        v.tx = o.x;
        v.ty = o.y;
        if (instant) { v.x = o.x; v.y = o.y; v.pop = 1; }
        seen.add(o.id);
      }
      for (const [id, v] of this.visuals) {
        if (id === 'p' || seen.has(id)) continue;
        this.visuals.delete(id);
        if (!instant) this.burst(v);
      }
      let p = this.visuals.get('p');
      if (!p) {
        p = { x: g.player.x, y: g.player.y, walk: 0, cast: 0, deadT: 0 };
        this.visuals.set('p', p);
      }
      p.tx = g.player.x;
      p.ty = g.player.y;
      p.dir = g.player.dir;
      p.dead = g.dead;
      if (instant) { p.x = p.tx; p.y = p.ty; p.deadT = g.dead ? 1 : 0; }
    }

    playerSettled() {
      const p = this.visuals.get('p');
      return !p || (Math.abs(p.x - p.tx) < 0.02 && Math.abs(p.y - p.ty) < 0.02);
    }

    cast() {
      const p = this.visuals.get('p');
      if (p) p.cast = 1;
      if (p) for (let i = 0; i < 10; i++) {
        this.particles.push({
          type: 'spark', x: (p.tx + 0.5 + p.dir * 0.45) * T, y: (p.ty + 0.4) * T,
          vx: p.dir * (30 + Math.random() * 60), vy: 20 + Math.random() * 60, life: 0.5, max: 0.5, size: 2 + Math.random() * 2,
        });
      }
    }

    burst(v) {
      const cx = (v.x + 0.5) * T, cy = (v.y + 0.5) * T;
      if (v.kind === 'ice') {
        for (let i = 0; i < 14; i++) {
          this.particles.push({
            type: 'shard', x: cx + (Math.random() - 0.5) * T * 0.6, y: cy + (Math.random() - 0.5) * T * 0.6,
            vx: (Math.random() - 0.5) * 160, vy: -Math.random() * 140, life: 0.7, max: 0.7, size: 2 + Math.random() * 4, rot: Math.random() * 6,
          });
        }
      } else {
        this.shake = Math.max(this.shake, 4);
        for (let i = 0; i < 22; i++) {
          this.particles.push({
            type: 'steam', x: cx + (Math.random() - 0.5) * T * 0.6, y: cy + T * 0.2 - Math.random() * T * 0.4,
            vx: (Math.random() - 0.5) * 50, vy: -30 - Math.random() * 70, life: 1.1, max: 1.1, size: 6 + Math.random() * 10,
          });
        }
      }
    }

    // ------------------------------------------------------------ per-frame
    update(dt) {
      this.time += dt / 1000;
      const speed = (dt / STEP_MS) * 1.15;
      for (const [id, v] of this.visuals) {
        for (const k of ['x', 'y']) {
          const t = k === 'x' ? v.tx : v.ty;
          const d = t - v[k];
          if (Math.abs(d) > 3) v[k] = t;
          else v[k] += Math.sign(d) * Math.min(Math.abs(d), speed);
        }
        if (v.pop !== undefined && v.pop < 1) v.pop = Math.min(1, v.pop + dt / 170);
        if (id === 'p') {
          if (Math.abs(v.tx - v.x) > 0.01) v.walk = (v.walk + speed) % 2;
          else v.walk = 0;
          v.cast = Math.max(0, v.cast - dt / 260);
          if (v.dead && v.deadT === 0) this.deathBurst(v);
          v.deadT = v.dead ? Math.min(1, v.deadT + dt / 700) : 0;
        }
      }
      for (const p of this.particles) {
        p.life -= dt / 1000;
        p.x += p.vx * dt / 1000;
        p.y += p.vy * dt / 1000;
        if (p.type === 'shard') p.vy += 500 * dt / 1000;
        if (p.type === 'steam') { p.vx *= 0.98; p.size += 12 * dt / 1000; }
        if (p.type === 'ember') p.vx += Math.sin(this.time * 6 + p.y * 0.1) * 0.6;
      }
      this.particles = this.particles.filter(p => p.life > 0);
      for (const s of this.snow) {
        s.y += s.vy * dt / 1000;
        s.x += Math.sin(this.time + s.ph) * 6 * dt / 1000;
        if (s.y > this.h * T) { s.y = -4; s.x = Math.random() * this.w * T; }
      }
      this.shake = Math.max(0, this.shake - dt / 40);
    }

    deathBurst(v) {
      v.deadT = 0.001;
      const cx = (v.tx + 0.5) * T, cy = (v.ty + 0.5) * T;
      for (let i = 0; i < 26; i++) {
        this.particles.push({
          type: i % 3 ? 'smoke' : 'ember', x: cx + (Math.random() - 0.5) * 20, y: cy + (Math.random() - 0.5) * 24,
          vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 60, life: 1.2, max: 1.2, size: 5 + Math.random() * 9,
        });
      }
    }

    draw() {
      const ctx = this.ctx;
      const W = this.w * T, H = this.h * T;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (this.shake > 0) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
      this.drawSky(ctx, W, H);
      ctx.drawImage(this.wallLayer, 0, 0, W, H);
      if (this.editor) this.drawGrid(ctx);

      const g = this.game;
      const fires = [];
      for (const o of g.objs) {
        const v = this.visuals.get(o.id);
        if (!v) continue;
        if (o.kind === 'fire') fires.push(v);
        else if (o.kind === 'ice') this.drawIce(ctx, v, o);
        else if (o.kind === 'stone') this.drawStone(ctx, v);
        else if (o.kind === 'jar' || o.kind === 'burning') this.drawJar(ctx, v, o.kind === 'burning');
      }
      for (const v of fires) this.drawFire(ctx, v);
      if (!this.hidePlayer) {
        const p = this.visuals.get('p');
        if (p) this.drawWizard(ctx, p);
      }
      this.drawParticles(ctx);
      if (this.editor && this.hover) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(this.hover.x * T + 1, this.hover.y * T + 1, T - 2, T - 2);
        ctx.setLineDash([]);
      }
    }

    drawSky(ctx, W, H) {
      const th = this.theme;
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, th.sky[0]);
      g.addColorStop(1, th.sky[1]);
      ctx.fillStyle = g;
      ctx.fillRect(-10, -10, W + 20, H + 20);
      // stars
      for (let i = 0; i < this.w * 3; i++) {
        const sx = hash(i, 1) * W, sy = hash(i, 2) * H * 0.7;
        const tw = 0.35 + 0.35 * Math.sin(this.time * (1 + hash(i, 3) * 2) + i);
        ctx.fillStyle = `rgba(255,255,255,${tw * 0.6})`;
        ctx.fillRect(sx, sy, 1.5, 1.5);
      }
      // aurora ribbons
      if (th.aurora) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let b = 0; b < 2; b++) {
          ctx.beginPath();
          const base = H * (0.18 + b * 0.12);
          for (let x = 0; x <= W; x += 12) {
            const y = base + Math.sin(x * 0.012 + this.time * 0.4 + b * 2) * H * 0.06 + Math.sin(x * 0.03 - this.time * 0.7) * 8;
            if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = th.aurora[b];
          ctx.globalAlpha = 0.07;
          ctx.lineWidth = 34;
          ctx.stroke();
          ctx.globalAlpha = 0.1;
          ctx.lineWidth = 10;
          ctx.stroke();
        }
        ctx.restore();
      }
      // drifting snow
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (const s of this.snow) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawGrid(ctx) {
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 1; x < this.w; x++) { ctx.moveTo(x * T + 0.5, 0); ctx.lineTo(x * T + 0.5, this.h * T); }
      for (let y = 1; y < this.h; y++) { ctx.moveTo(0, y * T + 0.5); ctx.lineTo(this.w * T, y * T + 0.5); }
      ctx.stroke();
    }

    drawIce(ctx, v, o) {
      const g = this.game;
      const px = v.x * T, py = v.y * T;
      const atRest = Math.abs(v.x - v.tx) < 0.01 && Math.abs(v.y - v.ty) < 0.01;
      const s = v.pop < 1 ? 0.4 + 0.6 * easeOutBack(v.pop) : 1;
      const size = T - 4;

      // bonds: a frosty bridge on each bonded side (to ice, a wall, a jar...)
      const { bondL, bondR } = window.FireIce;
      if (!o.slide && (bondL(o.v) || bondR(o.v))) {
        ctx.fillStyle = 'rgba(214,246,255,0.95)';
        if (bondR(o.v)) ctx.fillRect(px + T - 7, py + 9, 9, T - 18);
        if (bondL(o.v)) ctx.fillRect(px - 2, py + 9, 9, T - 18);
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        if (bondR(o.v)) ctx.fillRect(px + T - 6, py + 12, 7, 2);
        if (bondL(o.v)) ctx.fillRect(px - 1, py + 12, 7, 2);
      }

      ctx.save();
      ctx.translate(px + T / 2, py + T / 2);
      ctx.scale(s, s);
      roundRect(ctx, -size / 2, -size / 2, size, size, 8);
      const grad = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
      grad.addColorStop(0, '#f2fdff');
      grad.addColorStop(0.45, '#9fe0fb');
      grad.addColorStop(1, '#4ba6e6');
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.93;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(25,90,160,0.45)';
      roundRect(ctx, -size / 2 + 3, -size / 2 + 3, size - 6, size - 6, 6);
      ctx.stroke();
      // glossy highlight band
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.moveTo(-size / 2 + 6, -size / 2 + 16);
      ctx.lineTo(-size / 2 + 16, -size / 2 + 6);
      ctx.lineTo(-size / 2 + 24, -size / 2 + 6);
      ctx.lineTo(-size / 2 + 6, -size / 2 + 24);
      ctx.closePath();
      ctx.fill();
      // facets
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.moveTo(size / 2 - 8, -size / 2 + 12);
      ctx.lineTo(size / 2 - 16, size / 2 - 10);
      ctx.lineTo(-4, size / 2 - 6);
      ctx.stroke();
      // twinkle
      const tw = Math.sin(this.time * 2.2 + v.seed) ;
      if (tw > 0.85) {
        const a = (tw - 0.85) / 0.15;
        ctx.fillStyle = `rgba(255,255,255,${a})`;
        const sx = size / 2 - 11, sy = -size / 2 + 10;
        ctx.fillRect(sx - 5 * a, sy - 0.75, 10 * a, 1.5);
        ctx.fillRect(sx - 0.75, sy - 5 * a, 1.5, 10 * a);
      }
      ctx.restore();

      // icicles hanging under resting ice
      if (atRest && g.get(o.x, o.y + 1) === 0 && !g.playerAt(o.x, o.y + 1)) {
        ctx.fillStyle = 'rgba(200,240,255,0.8)';
        for (let i = 0; i < 2; i++) {
          const ix = px + 12 + i * 20 + hash(o.id, i) * 6;
          const ih = 5 + hash(o.id, i, 5) * 7;
          ctx.beginPath();
          ctx.moveTo(ix - 3, py + T - 3);
          ctx.lineTo(ix + 3, py + T - 3);
          ctx.lineTo(ix, py + T - 3 + ih);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    drawStone(ctx, v) {
      const px = v.x * T, py = v.y * T;
      ctx.save();
      ctx.translate(px + T / 2, py + T / 2 + 1);
      const grad = ctx.createRadialGradient(-6, -8, 2, 0, 0, T * 0.6);
      grad.addColorStop(0, '#c9c2b8');
      grad.addColorStop(0.6, '#8e867c');
      grad.addColorStop(1, '#5a534c');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-T * 0.42, T * 0.38);
      ctx.bezierCurveTo(-T * 0.5, -T * 0.1, -T * 0.3, -T * 0.44, 0, -T * 0.43);
      ctx.bezierCurveTo(T * 0.32, -T * 0.42, T * 0.5, -T * 0.08, T * 0.43, T * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(40,34,30,0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(60,52,46,0.6)';
      ctx.beginPath();
      ctx.moveTo(-8, -4); ctx.lineTo(-2, 4); ctx.lineTo(6, 2);
      ctx.moveTo(8, -12); ctx.lineTo(12, -4);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.ellipse(-8, -12, 7, 4, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    drawJar(ctx, v, burning) {
      const px = v.x * T, py = v.y * T;
      const cx = px + T / 2;
      if (burning) {
        v.lit = Math.min(1, (v.lit === undefined ? 1 : v.lit) + 0.03);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const glow = ctx.createRadialGradient(cx, py + 6, 2, cx, py + 6, T * 0.8);
        glow.addColorStop(0, `rgba(255,120,40,${0.4 * v.lit})`);
        glow.addColorStop(1, 'rgba(255,60,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(px - T / 2, py - T / 2, T * 2, T * 1.4);
        ctx.restore();
      }
      const body = ctx.createLinearGradient(px + 6, 0, px + T - 6, 0);
      body.addColorStop(0, burning ? '#7a2a14' : '#8a4b2a');
      body.addColorStop(0.45, burning ? '#d0632c' : '#c97b45');
      body.addColorStop(1, burning ? '#5c1c0c' : '#6a3519');
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.moveTo(cx - 10, py + 6);
      ctx.lineTo(cx + 10, py + 6);
      ctx.bezierCurveTo(cx + 24, py + 16, cx + 22, py + T - 6, cx + 12, py + T - 2);
      ctx.lineTo(cx - 12, py + T - 2);
      ctx.bezierCurveTo(cx - 22, py + T - 6, cx - 24, py + 16, cx - 10, py + 6);
      ctx.fill();
      ctx.fillStyle = burning ? '#3a0f06' : '#4a2410';
      ctx.fillRect(cx - 12, py + 4, 24, 5);
      ctx.strokeStyle = burning ? 'rgba(255,200,120,0.5)' : 'rgba(255,220,170,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx - 15, py + 22); ctx.lineTo(cx + 15, py + 22); ctx.stroke();
      if (burning) {
        // flames licking out of the mouth
        const t = this.time;
        for (let i = -1; i <= 1; i++) {
          const h = (10 + 5 * Math.sin(t * 9 + i * 2 + v.seed)) * v.lit;
          const grad = ctx.createLinearGradient(0, py + 5, 0, py + 5 - h);
          grad.addColorStop(0, '#ffd166');
          grad.addColorStop(1, 'rgba(255,90,30,0.2)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(cx + i * 7 - 4, py + 6);
          ctx.quadraticCurveTo(cx + i * 7 + Math.sin(t * 7 + i) * 2, py + 5 - h * 1.2, cx + i * 7 + 4, py + 6);
          ctx.fill();
        }
      }
    }

    drawFire(ctx, v) {
      const t = this.time;
      const bx = (v.x + 0.5) * T, by = (v.y + 1) * T - 5;
      const flick = 0.85 + 0.15 * Math.sin(t * 11 + v.seed) * Math.sin(t * 7.3 + v.seed * 2);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(bx, by - T * 0.3, 2, bx, by - T * 0.3, T * 1.1);
      glow.addColorStop(0, `rgba(255,150,50,${0.42 * flick})`);
      glow.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(bx - T * 1.2, by - T * 1.5, T * 2.4, T * 2.4);
      ctx.restore();

      // coals
      ctx.fillStyle = '#3a1410';
      ctx.beginPath();
      ctx.ellipse(bx, by + 1, T * 0.3, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255,90,30,${0.6 + 0.3 * flick})`;
      ctx.beginPath();
      ctx.ellipse(bx, by, T * 0.2, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();

      const layers = [
        { w: 0.34, h: 0.86, c0: '#d8321f', c1: '#ff7a2f' },
        { w: 0.25, h: 0.66, c0: '#ff8a2a', c1: '#ffc44d' },
        { w: 0.14, h: 0.42, c0: '#ffe39a', c1: '#fffdf0' },
      ];
      layers.forEach((L, i) => {
        const sway = (Math.sin(t * 7 + v.seed + i) * 0.06 + Math.sin(t * 13 + v.seed * 2) * 0.03) * T;
        const h = L.h * T * (0.92 + 0.1 * Math.sin(t * 9 + v.seed * 3 + i * 1.7));
        const w = L.w * T;
        const grad = ctx.createLinearGradient(0, by, 0, by - h);
        grad.addColorStop(0, L.c1);
        grad.addColorStop(1, L.c0);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(bx - w, by);
        ctx.bezierCurveTo(bx - w * 1.15, by - h * 0.45, bx - w * 0.25 + sway * 0.5, by - h * 0.62, bx + sway, by - h);
        ctx.bezierCurveTo(bx + w * 0.3 + sway * 0.5, by - h * 0.6, bx + w * 1.15, by - h * 0.45, bx + w, by);
        ctx.quadraticCurveTo(bx, by + w * 0.5, bx - w, by);
        ctx.fill();
      });

      if (Math.random() < 0.06) {
        this.particles.push({
          type: 'ember', x: bx + (Math.random() - 0.5) * T * 0.4, y: by - T * 0.5,
          vx: (Math.random() - 0.5) * 20, vy: -40 - Math.random() * 40, life: 0.9, max: 0.9, size: 1.5 + Math.random() * 1.5,
        });
      }
    }

    drawWizard(ctx, p) {
      if (p.deadT >= 1) return;
      const cx = (p.x + 0.5) * T, by = (p.y + 1) * T;
      const walking = Math.abs(p.tx - p.x) > 0.01 || p.walk > 0;
      const bob = walking ? -Math.abs(Math.sin(p.walk * Math.PI)) * 3 : Math.sin(this.time * 3) * 0.8;
      const stride = walking ? Math.sin(p.walk * Math.PI) * 3 : 0;
      const k = T / 52;

      ctx.save();
      ctx.translate(cx, by);
      ctx.globalAlpha = 1 - p.deadT;
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, -2, 14 * k, 3.5 * k, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.scale(k * p.dir, k);
      ctx.translate(0, bob);
      if (p.dead) ctx.filter = 'brightness(0.5) sepia(1) hue-rotate(-30deg)';

      // feet
      ctx.fillStyle = '#2a1f3d';
      ctx.beginPath(); ctx.ellipse(-5 - stride, -3, 5.5, 3.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(6 + stride, -3, 5.5, 3.2, 0, 0, Math.PI * 2); ctx.fill();

      // robe
      const robe = ctx.createLinearGradient(0, -30, 0, -4);
      robe.addColorStop(0, '#5b77ff');
      robe.addColorStop(1, '#2c39a8');
      ctx.fillStyle = robe;
      ctx.beginPath();
      ctx.moveTo(-14, -5);
      ctx.lineTo(14, -5);
      ctx.quadraticCurveTo(11, -19, 8, -28);
      ctx.lineTo(-8, -28);
      ctx.quadraticCurveTo(-11, -19, -14, -5);
      ctx.fill();
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-13.5, -6); ctx.lineTo(13.5, -6); ctx.stroke();
      ctx.fillStyle = 'rgba(255,209,102,0.9)';
      ctx.fillRect(-9.5, -18, 19, 3);

      // arm + wand
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#3d52d6';
      ctx.lineWidth = 5;
      ctx.beginPath();
      if (p.cast > 0) {
        ctx.moveTo(4, -22); ctx.lineTo(15, -19);
        ctx.stroke();
        ctx.strokeStyle = '#8d6e63'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(15, -19); ctx.lineTo(24, -13); ctx.stroke();
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(170,240,255,${p.cast})`;
        ctx.beginPath(); ctx.arc(25, -12, 3 + p.cast * 5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else {
        ctx.moveTo(4, -22); ctx.lineTo(8, -13);
        ctx.stroke();
      }

      // head
      ctx.fillStyle = '#ffd9b3';
      ctx.beginPath(); ctx.arc(2, -33, 8.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1b1430';
      ctx.beginPath(); ctx.arc(6.5, -33.5, 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,120,120,0.35)';
      ctx.beginPath(); ctx.arc(5, -29.5, 2.2, 0, Math.PI * 2); ctx.fill();

      // hat
      ctx.fillStyle = '#3446b8';
      ctx.beginPath(); ctx.ellipse(1, -39, 14, 3.8, 0, 0, Math.PI * 2); ctx.fill();
      const hat = ctx.createLinearGradient(0, -62, 0, -39);
      hat.addColorStop(0, '#8d9bff');
      hat.addColorStop(1, '#3d4fc4');
      ctx.fillStyle = hat;
      ctx.beginPath();
      ctx.moveTo(-9, -39.5);
      ctx.quadraticCurveTo(-6, -52, -16, -61 + Math.sin(this.time * 2.5) * 1.5);
      ctx.quadraticCurveTo(-1, -55, 10, -39.5);
      ctx.closePath();
      ctx.fill();
      drawStar(ctx, -2, -47, 3.6, '#ffd166');

      ctx.restore();
    }

    drawParticles(ctx) {
      for (const p of this.particles) {
        const a = Math.max(0, p.life / p.max);
        if (p.type === 'steam' || p.type === 'smoke') {
          ctx.fillStyle = p.type === 'steam' ? `rgba(235,242,255,${0.35 * a})` : `rgba(60,50,60,${0.45 * a})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
        } else if (p.type === 'shard') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot + p.life * 8);
          ctx.fillStyle = `rgba(200,240,255,${a})`;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
          ctx.restore();
        } else {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = p.type === 'spark' ? `rgba(170,240,255,${a})` : `rgba(255,170,60,${a})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  function drawStar(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }

  function easeOutBack(t) {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  // Small static thumbnail of a level map, for the level-select cards.
  function drawThumb(canvas, map, themeIndex = 0) {
    const th = THEMES[((themeIndex % THEMES.length) + THEMES.length) % THEMES.length];
    const h = map.length, w = Math.max(...map.map(r => r.length));
    const s = 10;
    canvas.width = w * s;
    canvas.height = h * s;
    const ctx = canvas.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, h * s);
    g.addColorStop(0, th.sky[0]);
    g.addColorStop(1, th.sky[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w * s, h * s);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = map[y][x] || '.';
        if (c === '#') {
          ctx.fillStyle = th.stone[1]; ctx.fillRect(x * s, y * s, s, s);
          if (y > 0 && map[y - 1][x] !== '#') { ctx.fillStyle = th.snow; ctx.fillRect(x * s, y * s, s, 3); }
        } else if ('I[]='.includes(c)) {
          ctx.fillStyle = '#9fe0fb'; ctx.fillRect(x * s + 1, y * s + 1, s - 2, s - 2);
          ctx.fillStyle = '#d6f6ff';
          if (c === '[' || c === '=') ctx.fillRect(x * s + s - 2, y * s + 3, 3, s - 6);
          if (c === ']' || c === '=') ctx.fillRect(x * s - 1, y * s + 3, 3, s - 6);
        } else if (c === 'S') {
          ctx.fillStyle = '#8e867c'; ctx.beginPath(); ctx.arc(x * s + s / 2, y * s + s / 2, s / 2 - 1, 0, Math.PI * 2); ctx.fill();
        } else if (c === 'J' || c === 'B') {
          ctx.fillStyle = c === 'B' ? '#e0632c' : '#b06a3a'; ctx.fillRect(x * s + 2, y * s + 2, s - 4, s - 2);
        } else if (c === 'F') {
          ctx.fillStyle = '#ff7a2f'; ctx.beginPath(); ctx.moveTo(x * s + 2, y * s + s); ctx.lineTo(x * s + s / 2, y * s + 1); ctx.lineTo(x * s + s - 2, y * s + s); ctx.fill();
        } else if (c === 'D' || c === 'd') {
          ctx.fillStyle = '#5b77ff'; ctx.fillRect(x * s + 2, y * s + 3, s - 4, s - 3);
          ctx.fillStyle = '#ffd9b3'; ctx.fillRect(x * s + 3, y * s, s - 6, 3);
        }
      }
    }
  }

  root.Renderer = Renderer;
  root.drawThumb = drawThumb;
  root.THEMES = THEMES;
  root.TILE = T;
})(this);

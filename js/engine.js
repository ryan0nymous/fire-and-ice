// Fire & Ice rules engine and solver.
// Pure logic with no rendering; the game, the editor, the solver and the Node test tools all use it.
//
// Map characters:
//   .  empty            #  wall
//   I  ice, no bonds    [  ice bonded right   ]  ice bonded left   =  ice bonded both ways
//   S  stone            J  jar                B  burning jar       F  fire
//   D  wizard facing right                    d  wizard facing left
//
// Tile values match the NES game: 0 empty, 1 wall, 2..5 ice (bond flags), 12 stone, 13 jar, 14 fire,
// 15 burning jar.
(function (root) {
  'use strict';

  const T = { EMPTY: 0, WALL: 1, ICE_LR: 2, ICE_R: 3, ICE_L: 4, ICE: 5, STONE: 12, JAR: 13, FIRE: 14, BURNING: 15 };
  const CHAR_TO_TILE = { '.': 0, ' ': 0, '#': 1, '=': 2, '[': 3, ']': 4, 'I': 5, 'S': 12, 'J': 13, 'F': 14, 'B': 15 };
  const TILE_TO_CHAR = { 0: '.', 1: '#', 2: '=', 3: '[', 4: ']', 5: 'I', 12: 'S', 13: 'J', 14: 'F', 15: 'B' };

  const isIce = v => v >= 2 && v <= 5;
  const bondL = v => v === 2 || v === 4;
  const bondR = v => v === 2 || v === 3;
  const withBonds = (l, r) => (l && r ? 2 : r ? 3 : l ? 4 : 5);
  const isBlock = v => isIce(v) || v === T.STONE; // things that fall in runs and can be kicked
  const isClear = v => v === T.EMPTY || v === T.FIRE; // what a falling run may move into

  class Game {
    constructor(level) {
      this.load(level);
    }

    load(level) {
      const rows = level.map;
      this.h = rows.length;
      this.w = Math.max(...rows.map(r => r.length));
      this.pit = !!level.pit; // castle "bottomless pit" flag ($80 special): things falling off the bottom are destroyed
      const n = this.w * this.h;
      this.grid = new Uint8Array(n);
      this.ids = new Int32Array(n);
      this.nextId = 1;
      this.player = { x: 0, y: 0, dir: 1, id: 0 };
      this.dead = false;
      this.movers = [];
      this.supportCell = null;
      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          const c = rows[y][x] || '.';
          if (c === 'D' || c === 'd') {
            this.player.x = x;
            this.player.y = y;
            this.player.dir = c === 'd' ? -1 : 1;
            continue;
          }
          const v = CHAR_TO_TILE[c] !== undefined ? CHAR_TO_TILE[c] : 0;
          this.grid[y * this.w + x] = v;
          if (v > 1) this.ids[y * this.w + x] = this.nextId++;
        }
      }
    }

    // ------------------------------------------------------------ grid helpers
    idx(x, y) { return y * this.w + x; }
    inCols(x) { return x >= 0 && x < this.w; }
    // Rows wrap like the original (the cell below the bottom row is the top row).
    wrapY(y) { return ((y % this.h) + this.h) % this.h; }
    get(x, y) { return this.inCols(x) ? this.grid[this.idx(x, this.wrapY(y))] : T.WALL; }
    set(x, y, v, id = 0) {
      const i = this.idx(x, this.wrapY(y));
      this.grid[i] = v;
      this.ids[i] = v > 1 ? id || this.nextId++ : 0;
    }

    firesLeft() {
      let n = 0;
      for (const v of this.grid) if (v === T.FIRE) n++;
      for (const m of this.movers) for (const b of m.blocks) if (b.v === T.FIRE) n++;
      return n;
    }
    get won() { return this.firesLeft() === 0; }

    // Every object with an id, tile value, kind and position (used by the renderer).
    get objs() {
      const out = [];
      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          const k = this.idx(x, y);
          const v = this.grid[k];
          if (v > 1) out.push({ id: this.ids[k], v, kind: kindOf(v), x, y, slide: 0 });
        }
      }
      for (const m of this.movers) {
        m.blocks.forEach((b, i) => {
          if (b.v) out.push({ id: b.id, v: b.v, kind: kindOf(b.v), x: m.x + i, y: m.y, slide: m.dir || 0 });
        });
      }
      return out;
    }

    // ------------------------------------------------------------ player actions
    // Each returns a short string describing what happened, or null if nothing did.

    move(dir) {
      const p = this.player;
      if (this.dead) return null;
      if (p.dir !== dir) {
        p.dir = dir;
        return 'turn';
      }
      const fx = p.x + dir;
      if (!this.inCols(fx)) return null;
      const v = this.get(fx, p.y);
      if (v === T.EMPTY) {
        const floor = this.get(fx, p.y + 1);
        if (floor === T.FIRE || (floor === T.EMPTY && this.get(fx, p.y + 2) >= T.BURNING)) {
          // stepping toward a flame (or dropping onto a burning jar) is fatal
          this.dead = true;
          return 'burn';
        }
        p.x = fx;
        // Whatever rested on his head falls when he walks away. The game checks once the step is over,
        // when he is already heading down if there's no floor, so only that cell holds things up.
        this.supportCell = floor === T.EMPTY ? { x: fx, y: this.wrapY(p.y + 1) } : null;
        this.checkAbove(fx - dir, p.y, 1);
        this.supportCell = null;
        if (floor >= T.BURNING) this.dead = true;
        return 'walk';
      }
      if (v === T.FIRE) {
        // He burns without stepping into the flame. His target is now the fire's cell, so his own cell
        // stops holding things up.
        this.dead = true;
        this.supportCell = { x: fx, y: p.y };
        this.checkAbove(p.x, p.y, 1);
        this.supportCell = null;
        return 'burn';
      }
      if (isBlock(v)) {
        const bx = fx + dir;
        if (this.inCols(bx) && isClear(this.get(bx, p.y))) {
          this.kick(fx, p.y, dir);
          return 'push';
        }
      }
      if (v === T.BURNING) return null;
      // climb: anything else is a solid step (wall, jar, pipe, ice or stone that can't be kicked)
      if (this.get(p.x, p.y - 1) === T.EMPTY && this.get(fx, p.y - 1) === T.EMPTY) {
        p.x = fx;
        p.y = this.wrapY(p.y - 1);
        this.checkAbove(fx - dir, p.y + 1, 1);
        return 'climb';
      }
      return null;
    }

    magic() {
      const p = this.player;
      if (this.dead) return null;
      const tx = p.x + p.dir;
      const ty = this.wrapY(p.y + 1);
      if (!this.inCols(tx)) return null;
      if (this.get(tx, ty + 1) >= T.BURNING) return null;
      const v = this.get(tx, ty);
      if (v === T.EMPTY) {
        // Bonded toward the wizard (to whatever he stands on), and to the far side unless that is empty or fire.
        const farBond = !isClear(this.get(tx + p.dir, ty));
        const bl = p.dir > 0 ? true : farBond;
        const br = p.dir > 0 ? farBond : true;
        this.set(tx, ty, withBonds(bl, br));
        this.gainBond(tx + 1, ty, 'L');
        this.gainBond(tx - 1, ty, 'R');
        return 'create';
      }
      if (isIce(v)) {
        this.set(tx, ty, T.EMPTY);
        this.loseBond(tx + 1, ty, 'L');
        this.loseBond(tx - 1, ty, 'R');
        this.vacate(tx, ty, 1);
        return 'destroy';
      }
      return null;
    }

    gainBond(x, y, side) {
      const v = this.get(x, y);
      if (!isIce(v)) return;
      this.grid[this.idx(x, this.wrapY(y))] = side === 'L' ? withBonds(true, bondR(v)) : withBonds(bondL(v), true);
    }

    loseBond(x, y, side) {
      const v = this.get(x, y);
      if (!isIce(v)) return;
      this.grid[this.idx(x, this.wrapY(y))] = side === 'L' ? withBonds(false, bondR(v)) : withBonds(bondL(v), false);
    }

    // Kicked blocks leave the grid without updating their neighbours' bonds (as in the original).
    kick(x, y, dir) {
      const i = this.idx(x, this.wrapY(y));
      const v = this.grid[i];
      const id = this.ids[i];
      this.grid[i] = 0;
      this.ids[i] = 0;
      this.movers.push({ type: 'slide', x, y: this.wrapY(y), x0: x, dir, blocks: [{ v: v === T.STONE ? T.STONE : T.ICE, id }] });
    }

    // ------------------------------------------------------------ gravity
    // Called whenever cells are emptied: re-checks the runs on either side and everything directly above.
    vacate(x, y, width) {
      this.tryFallRunAt(x + width, y);
      this.tryFallRunAt(x - 1, y);
      this.checkAbove(x, y, width);
    }

    // Whatever sits directly on top of the span (an ice run, a stone, a fire) falls if nothing holds it.
    checkAbove(x, y, width) {
      const ay = this.wrapY(y - 1);
      for (let cx = x + width - 1; cx >= x; cx--) {
        const v = this.get(cx, ay);
        if (v === T.FIRE) {
          if (this.get(cx, y) === T.EMPTY) this.startFall(cx, ay, 1);
        } else if (isBlock(v)) {
          this.tryFallRunAt(cx, ay);
        }
      }
    }

    // The run of bonded blocks containing (x, y) as {x0, len}, or null if a bond holds it to something solid.
    traceRun(x, y) {
      if (!isBlock(this.get(x, y))) return null;
      let x0 = x;
      for (;;) {
        const v = this.get(x0, y);
        const l = this.get(x0 - 1, y);
        if (v === T.STONE) {
          if (isIce(l) && bondR(l)) { x0--; continue; }
          break;
        }
        if (!bondL(v)) break;
        if (!isBlock(l)) return null; // bonded to a wall, jar, pipe or edge
        x0--;
      }
      let x1 = x;
      for (;;) {
        const v = this.get(x1, y);
        const r = this.get(x1 + 1, y);
        if (v === T.STONE) {
          if (isIce(r) && bondL(r)) { x1++; continue; }
          break;
        }
        if (!bondR(v)) break;
        if (!isBlock(r)) return null;
        x1++;
      }
      return { x0, len: x1 - x0 + 1 };
    }

    canFall(x0, y, len) {
      if (this.pit && y === this.h - 1) return true;
      const by = this.wrapY(y + 1);
      for (let i = 0; i < len; i++) {
        if (!isClear(this.get(x0 + i, by))) return false;
        if (this.supportsAt(x0 + i, by)) return false; // blocks rest on the wizard's head
      }
      return true;
    }

    tryFallRunAt(x, y) {
      if (!this.inCols(x)) return;
      y = this.wrapY(y);
      const run = this.traceRun(x, y);
      if (run && this.canFall(run.x0, y, run.len)) this.startFall(run.x0, y, run.len);
    }

    // Lift cells out of the grid into a falling mover, then let things above react.
    startFall(x0, y, len) {
      const blocks = [];
      for (let i = 0; i < len; i++) {
        const k = this.idx(x0 + i, y);
        blocks.push({ v: this.grid[k], id: this.ids[k] });
        this.grid[k] = 0;
        this.ids[k] = 0;
      }
      this.movers.push({ type: 'fall', x: x0, y, blocks });
      this.checkAbove(x0, y, len);
    }

    playerAt(x, y) { return this.player.x === x && this.player.y === this.wrapY(y); }

    // The cell where the wizard holds things up (normally his own; see move()).
    supportsAt(x, y) {
      const c = this.supportCell;
      return c ? c.x === x && c.y === this.wrapY(y) : this.playerAt(x, y);
    }

    // ------------------------------------------------------------ physics tick
    // One tick = one tile of movement for everything in motion. Returns { active, events }.
    step() {
      const events = [];
      const movers = this.movers;
      this.movers = [];
      for (const m of movers) {
        if (m.type === 'slide') this.stepSlide(m, events);
        else this.stepFall(m, events);
      }
      // The wizard falls one tile per tick whenever nothing is under him.
      let playerMoved = false;
      if (!this.dead) {
        const p = this.player;
        const below = this.get(p.x, p.y + 1);
        if (below === T.FIRE || below === T.BURNING) {
          this.dead = true;
        } else if (below === T.EMPTY) {
          p.y = this.wrapY(p.y + 1);
          playerMoved = true;
        }
      }
      return { active: this.movers.length > 0 || playerMoved, events };
    }

    stepSlide(m, events) {
      const b = m.blocks[0];
      // a fire in the cell it occupies is put out (ice melts with it, stones survive)
      if (this.get(m.x, m.y) === T.FIRE) {
        this.set(m.x, m.y, T.EMPTY);
        events.push({ x: m.x, y: m.y, kind: 'sizzle' });
        if (b.v !== T.STONE) {
          events.push({ x: m.x, y: m.y, kind: 'melt', id: b.id });
          this.checkAbove(m.x, m.y, 1); // a kicked block putting out a fire lets what's above it drop
          this.slideDone(m);
          return;
        }
      }
      // nothing below: drop out of the slide and fall as a single block
      if (isClear(this.get(m.x, m.y + 1))) {
        this.movers.push({ type: 'fall', x: m.x, y: m.y, blocks: [b], fromSlide: m });
        return;
      }
      const nx = m.x + m.dir;
      const ahead = this.inCols(nx) ? this.get(nx, m.y) : T.WALL;
      const stoneStops = b.v === T.STONE && m.moved && !isIce(this.get(m.x, m.y + 1));
      if (stoneStops || !isClear(ahead) || this.playerAt(nx, m.y)) {
        // kicked ice always comes to rest unbonded, even against a wall
        this.set(m.x, m.y, b.v === T.STONE ? T.STONE : T.ICE, b.id);
        this.slideDone(m);
        return;
      }
      m.x = nx;
      m.moved = true;
      this.movers.push(m);
    }

    // When a kicked block's motion ends, things above where it started (ice) or above its whole path
    // (stone) are re-checked.
    slideDone(m) {
      if (m.blocks[0].v === T.STONE) {
        const a = Math.min(m.x0, m.x), b = Math.max(m.x0, m.x);
        this.checkAbove(a, m.y, b - a + 1);
      } else {
        this.checkAbove(m.x0, m.y, 1);
      }
    }

    stepFall(m, events) {
      if (this.pit && m.y === this.h - 1) {
        for (const b of m.blocks) if (b.v) events.push({ x: m.x, y: m.y, kind: 'lost', id: b.id });
        return;
      }
      const ny = this.wrapY(m.y + 1);
      m.y = ny;

      // falling fire: one tile at a time, lights a jar it lands on
      if (m.blocks.length === 1 && m.blocks[0].v === T.FIRE) {
        if (this.playerAt(m.x, ny)) this.dead = true;
        const below = this.get(m.x, ny + 1);
        if (below === T.EMPTY) { this.movers.push(m); return; }
        this.set(m.x, ny, T.FIRE, m.blocks[0].id);
        if (below === T.JAR) {
          const k = this.idx(m.x, this.wrapY(ny + 1));
          this.set(m.x, ny + 1, T.BURNING, this.ids[k]);
          events.push({ x: m.x, y: this.wrapY(ny + 1), kind: 'light' });
        }
        return;
      }

      let consumed = false;
      m.blocks.forEach((b, i) => {
        const x = m.x + i;
        if (this.get(x, ny) === T.FIRE) {
          this.set(x, ny, T.EMPTY);
          events.push({ x, y: ny, kind: 'sizzle' });
          if (b.v !== T.STONE) {
            events.push({ x, y: ny, kind: 'melt', id: b.id });
            b.v = 0;
            consumed = true;
          }
        } else if (b.v !== T.STONE && this.get(x, ny + 1) === T.BURNING) {
          events.push({ x, y: ny, kind: 'melt', id: b.id });
          b.v = 0;
          consumed = true;
        }
      });

      if (consumed && m.fromSlide) this.slideDone(m.fromSlide);
      if (consumed) {
        // Put back what's left, drop bonds next to the gaps, and let each piece fall again if unsupported.
        m.blocks.forEach((b, i) => { if (b.v) this.set(m.x + i, ny, b.v, b.id); });
        m.blocks.forEach((b, i) => {
          if (b.v) return;
          this.loseBond(m.x + i + 1, ny, 'L');
          this.loseBond(m.x + i - 1, ny, 'R');
        });
        for (let i = 0; i < m.blocks.length; i++) {
          if (!m.blocks[i].v) continue;
          let j = i;
          while (j + 1 < m.blocks.length && m.blocks[j + 1].v) j++;
          if (this.canFall(m.x + i, ny, j - i + 1)) {
            const seg = [];
            for (let k = i; k <= j; k++) {
              const c = this.idx(m.x + k, ny);
              seg.push({ v: this.grid[c], id: this.ids[c] });
              this.grid[c] = 0;
              this.ids[c] = 0;
            }
            this.movers.push({ type: 'fall', x: m.x + i, y: ny, blocks: seg });
          }
          i = j;
        }
        return;
      }

      if (this.canFall(m.x, ny, m.blocks.length)) {
        this.movers.push(m);
        return;
      }
      // land, keeping bonds (a single block that came from a kick lands unbonded)
      m.blocks.forEach((b, i) => {
        this.set(m.x + i, ny, m.fromSlide && b.v !== T.STONE ? T.ICE : b.v, b.id);
      });
      events.push({ x: m.x, y: ny, kind: 'land' });
      if (m.fromSlide) this.slideDone(m.fromSlide);
    }

    settle(maxSteps = 2000) {
      for (let i = 0; i < maxSteps; i++) if (!this.step().active || this.dead) return true;
      return false;
    }

    // ------------------------------------------------------------ state
    snapshot() {
      return {
        g: this.grid.slice(),
        i: this.ids.slice(),
        p: [this.player.x, this.player.y, this.player.dir, this.dead],
        m: JSON.stringify(this.movers),
        n: this.nextId,
      };
    }

    restore(s) {
      this.grid = s.g.slice();
      this.ids = s.i.slice();
      this.player.x = s.p[0];
      this.player.y = s.p[1];
      this.player.dir = s.p[2];
      this.dead = !!s.p[3];
      this.movers = JSON.parse(s.m);
      this.nextId = s.n;
    }

    // Canonical key for a settled state (object ids ignored).
    key() {
      return this.player.x + ',' + this.player.y + ',' + this.player.dir + '|' + String.fromCharCode.apply(null, this.grid);
    }

    toMap() {
      const rows = [];
      for (let y = 0; y < this.h; y++) {
        let r = '';
        for (let x = 0; x < this.w; x++) {
          if (this.playerAt(x, y)) r += this.player.dir > 0 ? 'D' : 'd';
          else r += TILE_TO_CHAR[this.grid[this.idx(x, y)]] || '?';
        }
        rows.push(r);
      }
      return rows;
    }
  }

  function kindOf(v) {
    if (isIce(v)) return 'ice';
    if (v === T.FIRE) return 'fire';
    if (v === T.STONE) return 'stone';
    if (v === T.JAR) return 'jar';
    if (v === T.BURNING) return 'burning';
    return 'other';
  }

  // Breadth-first search for the shortest solution: { solution: ['L','R','M',...] | null, states, complete }.
  function solve(level, maxStates = 300000) {
    const g = new Game(level);
    g.settle();
    if (g.won) return { solution: [], states: 1, complete: true };
    const seen = new Map([[g.key(), null]]);
    let frontier = [{ snap: g.snapshot(), key: g.key() }];
    const actions = ['L', 'R', 'M'];
    while (frontier.length) {
      const next = [];
      for (const node of frontier) {
        for (const a of actions) {
          g.restore(node.snap);
          const r = a === 'M' ? g.magic() : g.move(a === 'L' ? -1 : 1);
          if (r === null) continue;
          g.settle();
          if (g.dead) continue;
          const k = g.key();
          if (seen.has(k)) continue;
          seen.set(k, { prev: node.key, action: a });
          if (g.won) {
            const path = [];
            for (let cur = k; seen.get(cur); cur = seen.get(cur).prev) path.push(seen.get(cur).action);
            return { solution: path.reverse(), states: seen.size, complete: true };
          }
          if (seen.size >= maxStates) return { solution: null, states: seen.size, complete: false };
          next.push({ snap: g.snapshot(), key: k });
        }
      }
      frontier = next;
    }
    return { solution: null, states: seen.size, complete: true };
  }

  const api = { Game, solve, T, CHAR_TO_TILE, TILE_TO_CHAR, isIce, bondL, bondR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FireIce = api;
})(this);

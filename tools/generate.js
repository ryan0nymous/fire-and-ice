// Puzzle generator: makes random rooms from the original game's pieces, solves them, and keeps the ones
// that are long, varied and hard to search. Survivors are stripped of pieces the solution doesn't need.
//
//   node tools/generate.js [seconds=300] [out=tools/generated.json]
//
// Results are sorted best-first; open the file and paste favourites into js/levels.js, or load them in
// the editor with "Paste level code".
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { Game, solve, isIce } = require('../js/engine.js');

const W = 14, H = 11; // compact rooms keep puzzles dense

// ---------------------------------------------------------------- random room
function makeRoom(rnd) {
  const g = [];
  for (let y = 0; y < H; y++) g.push(Array.from({ length: W }, (_, x) => (x === 0 || x === W - 1 || y === 0 || y === H - 1 ? '#' : '.')));
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const get = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? '#' : g[y][x]);
  const solid = c => c !== '.' && c !== 'F';

  // uneven floor
  let h = ri(0, 2);
  for (let x = 1; x < W - 1; x++) {
    if (rnd() < 0.3) h = Math.max(0, Math.min(3, h + ri(-1, 1)));
    for (let k = 0; k < h; k++) g[H - 2 - k][x] = '#';
  }
  // ledges
  for (let n = ri(2, 5); n--;) {
    const y = ri(3, H - 4), len = ri(2, 6), x0 = ri(1, W - 1 - len);
    for (let x = x0; x < x0 + len; x++) g[y][x] = '#';
  }
  // pillars
  for (let n = ri(0, 2); n--;) {
    const x = ri(2, W - 3);
    let y = H - 2;
    while (y > 1 && g[y][x] === '#') y--;
    for (let k = ri(1, 3); k-- && y > 2;) g[y--][x] = '#';
  }
  const supported = (x, y) => get(x, y) === '.' && solid(get(x, y + 1)) && get(x, y + 1) !== 'B';
  const spots = () => {
    const s = [];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (supported(x, y)) s.push([x, y]);
    return s;
  };
  const pick = arr => arr[Math.floor(rnd() * arr.length)];

  // bonded ice bridges spanning gaps between walls
  for (let n = ri(0, 2); n--;) {
    const y = ri(3, H - 3);
    const x0 = ri(1, W - 6);
    if (get(x0 - 1, y) !== '#' && get(x0, y) !== '.') continue;
    let x = x0;
    while (x < W - 1 && g[y][x] === '.' && x - x0 < 5) x++;
    if (x - x0 >= 2 && get(x, y) === '#') {
      for (let k = x0; k < x; k++) g[y][k] = '=';
      if (get(x0 - 1, y) !== '#') g[y][x0] = '[';
    }
  }
  // loose ice
  for (let n = ri(1, 4); n--;) { const s = spots(); if (s.length) { const [x, y] = pick(s); g[y][x] = 'I'; } }
  // stacked ice columns
  if (rnd() < 0.35) { const s = spots(); if (s.length) { const [x, y] = pick(s); for (let k = 0; k < ri(2, 3) && get(x, y - k) === '.'; k++) g[y - k][x] = 'I'; } }
  if (rnd() < 0.3) { const s = spots(); if (s.length) { const [x, y] = pick(s); g[y][x] = 'S'; } }
  if (rnd() < 0.2) {
    const s = spots();
    if (s.length) {
      const [x, y] = pick(s);
      g[y][x] = 'J';
      // a fire somewhere above it that could be dropped
      for (let k = 2; k < 6; k++) if (get(x, y - k) === '.' && solid(get(x, y - k + 1)) === false && rnd() < 0.3) { g[y - k][x] = 'F'; break; }
    }
  }
  // fires: on ledges, on ice, sometimes stacked
  for (let n = ri(2, 5); n--;) {
    const s = spots();
    if (!s.length) break;
    const [x, y] = pick(s);
    g[y][x] = 'F';
    if (rnd() < 0.25 && get(x, y - 1) === '.') g[y - 1][x] = 'F';
  }
  // Wizard
  const s = spots().filter(([x, y]) => get(x - 1, y) !== 'F' && get(x + 1, y) !== 'F');
  if (!s.length) return null;
  const [dx, dy] = pick(s);
  g[dy][dx] = rnd() < 0.5 ? 'D' : 'd';
  // ice bonded to a neighbouring wall on placement half the time, like the original editor
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (g[y][x] !== 'I' || rnd() < 0.5) continue;
      const l = g[y][x - 1] === '#', r = g[y][x + 1] === '#';
      if (l && r) g[y][x] = '='; else if (r) g[y][x] = '['; else if (l) g[y][x] = ']';
    }
  }
  return g.map(r => r.join(''));
}

// ---------------------------------------------------------------- analysis
// Nothing may float at the start: fires and loose ice need something under them, and floating ice
// must be held by bonds.
function noFloaters(map) {
  const g = new Game({ map });
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const v = g.get(x, y);
      if (v !== 14 && !(v >= 2 && v <= 5) && v !== 12) continue;
      if (g.get(x, y + 1) !== 0 || g.playerAt(x, y + 1)) continue;
      if (v === 14) return false;
      if (g.traceRun(x, y)) return false; // a run that would fall if anything nudged it
    }
  }
  return true;
}

function analyse(map, solution) {
  const g = new Game({ map });
  g.settle();
  const used = new Set();
  for (const a of solution) {
    const r = a === 'M' ? g.magic() : g.move(a === 'L' ? -1 : 1);
    if (r) used.add(r);
    if (r === 'push') {
      const m = g.movers[g.movers.length - 1];
      if (m && m.blocks[0].v === 12) used.add('stone');
    }
    for (let i = 0; i < 2000; i++) {
      const fallsBefore = g.movers.filter(m => m.type === 'fall' && m.blocks.length > 1).length;
      if (fallsBefore) used.add('chain-fall');
      const st = g.step();
      for (const e of st.events) if (e.kind === 'light') used.add('light-jar');
      if (!st.active) break;
    }
  }
  used.delete('turn');
  used.delete('walk');
  return [...used];
}

// Moves that change the world (magic, kicks, climbs) are what make a puzzle; walking isn't.
function keyMoves(map, solution) {
  const g = new Game({ map });
  g.settle();
  let n = 0;
  for (const a of solution) {
    const r = a === 'M' ? g.magic() : g.move(a === 'L' ? -1 : 1);
    if (r === 'create' || r === 'destroy' || r === 'push' || r === 'climb') n++;
    g.settle();
  }
  return n;
}

function score(r, mechanics, key) {
  return 3 * key + 6 * mechanics.length + 4 * Math.log10(r.states) + 0.3 * r.solution.length;
}

// Remove pieces the solution doesn't need, keeping it at least about as hard.
function minimise(map, base) {
  let best = map, bestR = base;
  let improved = true;
  while (improved) {
    improved = false;
    for (let y = 1; y < H - 1 && !improved; y++) {
      for (let x = 1; x < W - 1 && !improved; x++) {
        const c = best[y][x];
        if (!'I[]=SJ'.includes(c)) continue;
        const trial = best.map((row, yy) => (yy === y ? row.slice(0, x) + '.' + row.slice(x + 1) : row));
        if (!noFloaters(trial)) continue;
        const r = solve({ map: trial }, 120000);
        if (r.solution && r.solution.length >= bestR.solution.length * 0.9) {
          best = trial; bestR = r; improved = true;
        }
      }
    }
  }
  return { map: best, r: bestR };
}

// Cells the solution touches: the wizard's path, magic targets and everywhere a block or fire goes.
function touched(map, solution) {
  const g = new Game({ map });
  g.settle();
  const set = new Set();
  const mark = () => {
    set.add(g.player.y * W + g.player.x);
    for (const o of g.objs) set.add(o.y * W + o.x);
  };
  mark();
  for (const a of solution) {
    if (a === 'M') set.add(((g.player.y + 1) % H) * W + g.player.x + g.player.dir);
    const r = a === 'M' ? g.magic() : g.move(a === 'L' ? -1 : 1);
    for (let i = 0; i < 2000; i++) { mark(); if (!g.step().active) break; }
    mark();
  }
  return set;
}

// Turn untouched open space into wall while the puzzle stays as hard: compact, cave-like rooms.
function carve(map, base, rnd) {
  let best = map, bestR = base;
  const used = touched(best, bestR.solution.join('') ? bestR.solution : []);
  const cells = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (best[y][x] === '.' && !used.has(y * W + x)) cells.push([x, y]);
  for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
  // fill in batches first (fast), then singly
  for (const size of [6, 1]) {
    for (let i = 0; i < cells.length; i += size) {
      const batch = cells.slice(i, i + size).filter(([x, y]) => best[y][x] === '.');
      if (!batch.length) continue;
      const rows = best.map(r => r.split(''));
      for (const [x, y] of batch) rows[y][x] = '#';
      const trial = rows.map(r => r.join(''));
      if (!noFloaters(trial)) continue;
      const r = solve({ map: trial }, 150000);
      if (r.solution && r.solution.length >= bestR.solution.length * 0.9) { best = trial; bestR = r; }
    }
  }
  return { map: best, r: bestR };
}

// ---------------------------------------------------------------- workers
if (isMainThread) {
  const secs = +(process.argv[2] || 300);
  const out = process.argv[3] || path.join(__dirname, 'generated.json');
  const n = Math.max(1, os.cpus().length - 2);
  const results = [];
  let tried = 0, done = 0;
  console.log(`generating for ${secs}s on ${n} threads...`);
  for (let i = 0; i < n; i++) {
    const w = new Worker(__filename, { workerData: { seed: Date.now() + i * 7919, until: Date.now() + secs * 1000 } });
    w.on('message', m => {
      if (m.tried) { tried += m.tried; return; }
      results.push(m);
      console.log(`  found: par ${m.par}, key moves ${m.key}, score ${m.score.toFixed(0)}, uses ${m.mechanics.join(' ')}`);
    });
    w.on('exit', () => {
      if (++done < n) return;
      results.sort((a, b) => b.score - a.score);
      fs.writeFileSync(out, JSON.stringify(results, null, 1));
      console.log(`tried ${tried} rooms, kept ${results.length} → ${out}`);
    });
  }
} else {
  let s = workerData.seed >>> 0;
  const rnd = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 4294967296);
  let tried = 0;
  while (Date.now() < workerData.until) {
    tried++;
    const map = makeRoom(rnd);
    if (!map || !noFloaters(map)) continue;
    const quick = solve({ map }, 60000);
    if (!quick.solution || quick.solution.length < 14) continue;
    if (keyMoves(map, quick.solution) < 6 || analyse(map, quick.solution).length < 3) continue;
    const m1 = minimise(map, quick);
    const { map: lean, r } = carve(m1.map, m1.r, rnd);
    const mechanics = analyse(lean, r.solution);
    const key = keyMoves(lean, r.solution);
    if (mechanics.length < 3 || key < 7) continue;
    parentPort.postMessage({ map: lean, par: r.solution.length, key, states: r.states, mechanics, score: score(r, mechanics, key), solution: r.solution.join('') });
  }
  parentPort.postMessage({ tried });
}

// App shell: level select, gameplay loop, input and the level editor.
(function () {
  'use strict';

  const { Game, solve } = window.FireIce;
  const TICK = 100; // ms per physics step (keep in sync with STEP_MS in render.js)
  const $ = id => document.getElementById(id);
  const VALID = /^[#.IFDd \[\]=SJB]*$/;

  // ------------------------------------------------------------------ storage
  const store = {
    get(k, def) {
      try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
    },
    set(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ }
    },
  };
  let customLevels = store.get('fireice.custom', []);
  let progress = store.get('fireice.progress', {});
  const parCache = {};

  const playR = new Renderer($('game-canvas'));
  const edR = new Renderer($('editor-canvas'), { editor: true });
  let mode = 'menu';

  function show(screen) {
    for (const id of ['menu', 'play', 'editor']) $(id).classList.toggle('hidden', id !== screen);
    mode = screen;
    if (screen === 'play') playR.fit();
    if (screen === 'editor') edR.fit();
    if (screen === 'menu') buildMenu();
  }

  // ------------------------------------------------------------------ level select
  function buildMenu() {
    const bl = $('builtin-levels');
    bl.innerHTML = '';
    LEVELS.forEach((lvl, i) => {
      bl.appendChild(levelCard({
        num: i + 1, name: lvl.name, map: lvl.map, theme: Math.floor(i / 3), key: 'b' + i,
        onPlay: () => startLevel({ type: 'builtin', index: i }),
      }));
    });
    const cl = $('custom-levels');
    cl.innerHTML = '';
    customLevels.forEach(lvl => {
      cl.appendChild(levelCard({
        name: lvl.name || 'Untitled', map: lvl.map, theme: lvl.theme || 0, key: 'c' + lvl.id,
        onPlay: () => startLevel({ type: 'custom', id: lvl.id }),
        onEdit: () => openEditor(lvl),
      }));
    });
    const add = document.createElement('button');
    add.className = 'level-card new-card';
    add.innerHTML = '<span class="plus">+</span>New level';
    add.onclick = () => openEditor(null);
    cl.appendChild(add);
  }

  function levelCard({ num, name, map, theme, key, onPlay, onEdit }) {
    const el = document.createElement('div');
    el.className = 'level-card';
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    const c = document.createElement('canvas');
    drawThumb(c, map, theme);
    el.appendChild(c);
    const title = document.createElement('div');
    title.className = 'card-title';
    if (num) title.innerHTML = `<span class="num">${num}</span>`;
    title.appendChild(document.createTextNode(name));
    el.appendChild(title);
    const meta = document.createElement('div');
    meta.className = 'card-meta';
    const best = progress[key];
    if (best !== undefined) {
      el.classList.add('done');
      meta.textContent = `✓ Cleared · best ${best} moves`;
    } else {
      meta.textContent = 'Not cleared yet';
    }
    el.appendChild(meta);
    if (onEdit) {
      const b = document.createElement('button');
      b.className = 'btn small edit-link';
      b.style.width = 'auto';
      b.textContent = 'Edit';
      b.onclick = e => { e.stopPropagation(); onEdit(); };
      el.appendChild(b);
    }
    el.onclick = onPlay;
    el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPlay(); } };
    return el;
  }

  // ------------------------------------------------------------------ gameplay
  const play = {
    ref: null, level: null, game: null, undo: [], moves: 0, stepping: false, acc: 0,
    finished: false, auto: null, autoWait: 0, assisted: false, par: null, deadShown: false,
  };

  function resolveLevel(ref) {
    if (ref.type === 'builtin') return { ...LEVELS[ref.index], theme: Math.floor(ref.index / 3) };
    if (ref.type === 'custom') return customLevels.find(l => l.id === ref.id);
    return ref.level; // test play from the editor
  }

  function refKey(ref) {
    if (ref.type === 'builtin') return 'b' + ref.index;
    if (ref.type === 'custom') return 'c' + ref.id;
    return null;
  }

  function startLevel(ref) {
    const level = resolveLevel(ref);
    if (!level) return show('menu');
    play.ref = ref;
    play.level = level;
    play.game = new Game(level);
    play.game.settle();
    play.undo = [];
    play.moves = 0;
    play.stepping = false;
    play.finished = false;
    play.auto = null;
    play.assisted = false;
    play.deadShown = false;
    hideOverlay();
    show('play');
    playR.setLevel(play.game, level.theme || 0);
    const num = ref.type === 'builtin' ? `${ref.index + 1} · ` : ref.type === 'test' ? 'Testing · ' : '';
    $('level-name').textContent = num + (level.name || 'Untitled');
    $('btn-menu').innerHTML = ref.type === 'test' ? '&larr; Editor' : '&larr; Levels';
    showHint(level.hint);
    play.par = parFor(level, ref);
    updateHud();
  }

  // Shortest solution length, computed with the solver and cached.
  function parFor(level, ref) {
    const key = JSON.stringify(level.map);
    if (key in parCache) return parCache[key];
    if (ref.type !== 'builtin') {
      // custom levels can be big; search after the first frame so the level appears instantly
      setTimeout(() => {
        const r = solve(level, 150000);
        parCache[key] = r.solution ? r.solution.length : null;
        if (play.level === level) { play.par = parCache[key]; updateHud(); }
      }, 50);
      return null;
    }
    const r = solve(level, 300000);
    parCache[key] = r.solution ? r.solution.length : null;
    return parCache[key];
  }

  function updateHud() {
    const n = play.game.firesLeft();
    let s = `Moves ${play.moves}`;
    if (play.par) s += ` · Par ${play.par}`;
    s += ` · <span class="fires">${n} ${n === 1 ? 'fire' : 'fires'} left</span>`;
    if (play.auto) s += ' · <em>watching solution — press any key to take over</em>';
    $('level-stats').innerHTML = s;
  }

  let hintTimer = 0;
  function showHint(text) {
    const el = $('hint');
    clearTimeout(hintTimer);
    if (!text) { el.classList.add('hidden'); return; }
    el.textContent = text;
    el.classList.remove('hidden');
    el.style.opacity = 1;
    hintTimer = setTimeout(() => { el.style.opacity = 0; }, 6000);
  }

  const SOUND_FOR = { walk: 'walk', turn: 'turn', climb: 'climb', push: 'push', create: 'create', destroy: 'destroy' };

  function eventSound(events) {
    const kinds = new Set(events.map(e => e.kind));
    if (kinds.has('sizzle') || kinds.has('light')) Sfx.play('sizzle');
    else if (kinds.has('melt')) Sfx.play('destroy');
    else if (kinds.has('land')) Sfx.play('land');
  }

  function canAct() {
    const g = play.game;
    return mode === 'play' && !play.finished && !g.dead && !play.stepping && playR.playerSettled();
  }

  function doAction(a) {
    if (!canAct()) return false;
    const g = play.game;
    const snap = g.snapshot();
    const r = a === 'M' ? g.magic() : g.move(a === 'L' ? -1 : 1);
    if (r === null) {
      Sfx.play('blocked');
      if (a === 'M') playR.cast();
      return true;
    }
    play.undo.push({ snap, moves: play.moves });
    play.moves++;
    Sfx.play(SOUND_FOR[r]);
    if (a === 'M') playR.cast();
    play.stepping = true;
    play.acc = a === 'M' ? TICK * 0.4 : TICK; // brief beat so new ice is seen before it drops
    playR.sync();
    updateHud();
    return true;
  }

  function undo() {
    stopAuto();
    const u = play.undo.pop();
    if (!u) return;
    play.game.restore(u.snap);
    play.moves = u.moves;
    play.stepping = false;
    play.finished = false;
    play.deadShown = false;
    hideOverlay();
    playR.sync(true);
    Sfx.play('undo');
    updateHud();
  }

  function restart() {
    stopAuto();
    if (play.moves === 0 && !play.game.dead) return;
    play.undo.push({ snap: play.game.snapshot(), moves: play.moves });
    play.game.load(play.level);
    play.game.settle();
    play.moves = 0;
    play.stepping = false;
    play.finished = false;
    play.deadShown = false;
    hideOverlay();
    playR.setLevel(play.game, play.level.theme || 0);
    updateHud();
  }

  function showSolution() {
    $('btn-solve').disabled = true;
    $('btn-solve').textContent = 'Thinking…';
    setTimeout(() => {
      const r = solve(play.level, 400000);
      $('btn-solve').disabled = false;
      $('btn-solve').textContent = 'Show me';
      if (!r.solution) {
        showHint(r.complete ? 'This level has no solution.' : "Couldn't find a solution — this one is too big to search.");
        return;
      }
      play.undo.push({ snap: play.game.snapshot(), moves: play.moves });
      play.game.load(play.level);
      play.game.settle();
      play.moves = 0;
      play.stepping = false;
      play.finished = false;
      hideOverlay();
      playR.setLevel(play.game, play.level.theme || 0);
      play.auto = r.solution.slice();
      play.autoWait = 500;
      play.assisted = true;
      updateHud();
    }, 30);
  }

  function stopAuto() {
    if (!play.auto) return;
    play.auto = null;
    updateHud();
  }

  function onSettled() {
    const g = play.game;
    if (g.dead && !play.deadShown) {
      play.deadShown = true;
      stopAuto();
      Sfx.play('dead');
      setTimeout(() => {
        if (!play.game.dead) return;
        showOverlay('dead', 'Ouch!', 'The wizard got singed.', [
          { label: 'Undo (Z)', primary: true, fn: undo },
          { label: 'Restart (R)', fn: restart },
        ]);
      }, 650);
      return;
    }
    if (g.won && !play.finished) {
      play.finished = true;
      play.auto = null;
      Sfx.play('win');
      const key = refKey(play.ref);
      if (key && !play.assisted) {
        if (progress[key] === undefined || play.moves < progress[key]) progress[key] = play.moves;
        store.set('fireice.progress', progress);
      }
      let text = `${play.moves} moves`;
      if (play.par) text += play.moves <= play.par ? ' — a perfect solve!' : ` · par is ${play.par}`;
      if (play.assisted) text = 'That was the shortest solution. Now try it yourself!';
      const buttons = [];
      if (play.ref.type === 'test') {
        buttons.push({ label: 'Back to editor', primary: true, fn: () => show('editor') });
        buttons.push({ label: 'Play again', fn: () => startLevel(play.ref) });
      } else if (play.ref.type === 'builtin' && play.ref.index + 1 < LEVELS.length) {
        buttons.push({ label: 'Next level (Enter)', primary: true, fn: nextLevel });
        buttons.push({ label: 'Play again', fn: () => startLevel(play.ref) });
      } else {
        if (play.ref.type === 'builtin' && !play.assisted) text += ' — you beat every level!';
        buttons.push({ label: 'Levels', primary: true, fn: () => show('menu') });
        buttons.push({ label: 'Play again', fn: () => startLevel(play.ref) });
      }
      const game = play.game;
      setTimeout(() => { if (play.game === game && play.finished) showOverlay('win', 'Stage clear!', text, buttons); }, 500);
      updateHud();
    }
  }

  function nextLevel() {
    if (play.ref.type === 'builtin' && play.ref.index + 1 < LEVELS.length) startLevel({ type: 'builtin', index: play.ref.index + 1 });
    else show('menu');
  }

  function showOverlay(kind, title, text, buttons) {
    const o = $('overlay');
    o.className = 'overlay ' + kind;
    $('overlay-title').textContent = title;
    $('overlay-text').textContent = text;
    const bb = $('overlay-buttons');
    bb.innerHTML = '';
    for (const b of buttons) {
      const el = document.createElement('button');
      el.className = 'btn' + (b.primary ? ' primary' : '');
      el.textContent = b.label;
      el.onclick = b.fn;
      bb.appendChild(el);
    }
  }

  function hideOverlay() { $('overlay').className = 'overlay hidden'; }

  function leavePlay() {
    stopAuto();
    if (play.ref && play.ref.type === 'test') show('editor');
    else show('menu');
  }

  // ------------------------------------------------------------------ input
  const held = { L: false, R: false };
  const pad = { L: false, R: false, M: false, undo: false, restart: false, start: false };
  let buffered = null;
  let repeatAt = 0;

  function press(a) {
    if (play.auto) { stopAuto(); return; }
    buffered = a;
    repeatAt = performance.now() + 220;
  }

  function typing() {
    const el = document.activeElement;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
  }

  document.addEventListener('keydown', e => {
    if ($('code-dialog').open) return;
    if (mode === 'play') {
      const k = e.code;
      if (k === 'ArrowLeft' || k === 'KeyA') { if (!e.repeat) { held.L = true; press('L'); } e.preventDefault(); }
      else if (k === 'ArrowRight' || k === 'KeyD') { if (!e.repeat) { held.R = true; press('R'); } e.preventDefault(); }
      else if (k === 'Space' || k === 'KeyX' || k === 'KeyK' || k === 'ArrowDown' || k === 'KeyS') { if (!e.repeat) press('M'); e.preventDefault(); }
      else if (k === 'KeyZ' || k === 'Backspace' || k === 'KeyU') { undo(); e.preventDefault(); }
      else if (k === 'KeyR') { if (!e.repeat) restart(); }
      else if (k === 'Escape') leavePlay();
      else if (k === 'KeyM') toggleSound();
      else if (k === 'Enter' && play.finished) { e.preventDefault(); $('overlay-buttons').querySelector('button')?.click(); }
      else if (play.auto) stopAuto();
    } else if (mode === 'editor' && !typing()) {
      const tools = { Digit1: '#', Digit2: 'I', Digit3: 'bond', Digit4: 'F', Digit5: 'S', Digit6: 'J', Digit7: 'B', Digit8: 'D', Digit9: '.' };
      if (tools[e.code]) setTool(tools[e.code]);
      else if (e.code === 'KeyT') testPlay();
      else if (e.code === 'Escape') edBack();
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); edSave(); }
    } else if (mode === 'editor' && (e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      e.preventDefault();
      edSave();
    }
  });
  document.addEventListener('keyup', e => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') held.L = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') held.R = false;
  });
  window.addEventListener('blur', () => { held.L = held.R = false; });

  // Xbox-style layout: D-pad/stick walk, A or X = magic, B = undo, Back = restart, Start = next.
  function pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && [...pads].find(p => p && p.connected);
    if (!gp) return;
    const b = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const ax = gp.axes[0] || 0;
    const now = {
      L: b(14) || ax < -0.5, R: b(15) || ax > 0.5, M: b(0) || b(2),
      undo: b(1), restart: b(8), start: b(9),
    };
    if (mode === 'play') {
      if (now.L && !pad.L) press('L');
      if (now.R && !pad.R) press('R');
      if (now.M && !pad.M) press('M');
      if (now.undo && !pad.undo) undo();
      if (now.restart && !pad.restart) restart();
      if (now.start && !pad.start && play.finished) $('overlay-buttons').querySelector('button')?.click();
    }
    pad.heldL = now.L;
    pad.heldR = now.R;
    Object.assign(pad, now);
  }

  function toggleSound() {
    const on = Sfx.toggle();
    $('btn-sound').textContent = 'Sound: ' + (on ? 'on' : 'off');
  }

  $('btn-sound').textContent = 'Sound: ' + (Sfx.enabled ? 'on' : 'off');
  $('btn-sound').onclick = e => { toggleSound(); e.currentTarget.blur(); };
  $('btn-undo').onclick = e => { undo(); e.currentTarget.blur(); };
  $('btn-restart').onclick = e => { restart(); e.currentTarget.blur(); };
  $('btn-solve').onclick = e => { showSolution(); e.currentTarget.blur(); };
  $('btn-menu').onclick = leavePlay;

  // ------------------------------------------------------------------ main loop
  let last = performance.now();
  function frame(now) {
    const dt = Math.max(0, Math.min(50, now - last));
    last = now;
    pollGamepad();

    if (mode === 'play' && play.game) {
      if (play.stepping) {
        play.acc += dt;
        if (play.acc >= TICK && playR.playerSettled()) {
          play.acc = 0;
          const r = play.game.step();
          if (r.events.length) eventSound(r.events);
          playR.sync();
          if (r.events.length) updateHud();
          if (!r.active || play.game.dead) {
            play.stepping = false;
            onSettled();
          }
        }
      } else if (play.auto) {
        play.autoWait -= dt;
        if (play.autoWait <= 0 && canAct()) {
          const a = play.auto.shift();
          if (play.auto.length === 0) play.auto = null;
          doAction(a);
          play.autoWait = 170;
        }
      } else if (canAct()) {
        const L = held.L || pad.heldL, R = held.R || pad.heldR;
        if (buffered) {
          const a = buffered;
          buffered = null;
          doAction(a);
        } else if ((L || R) && now >= repeatAt) {
          doAction(L ? 'L' : 'R');
        }
      }
      playR.update(dt);
      playR.draw();
    } else if (mode === 'editor') {
      edR.update(dt);
      edR.draw();
    }
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', () => { playR.fit(); edR.fit(); });

  // ------------------------------------------------------------------ editor
  const ed = { level: null, grid: [], tool: '#', paint: null, dirty: false };

  function blankGrid(w, h) {
    const g = [];
    for (let y = 0; y < h; y++) {
      const row = [];
      for (let x = 0; x < w; x++) row.push(x === 0 || y === 0 || x === w - 1 || y === h - 1 ? '#' : '.');
      g.push(row);
    }
    g[h - 2][2] = 'D';
    return g;
  }

  function openEditor(lvl) {
    if (lvl) {
      ed.level = { ...lvl };
      const w = Math.max(...lvl.map.map(r => r.length));
      ed.grid = lvl.map.map(r => r.padEnd(w, '.').split('').map(c => (c === ' ' ? '.' : c)));
    } else {
      ed.level = { id: null, name: 'My Level ' + (customLevels.length + 1), theme: 0 };
      ed.grid = blankGrid(16, 12);
    }
    ed.dirty = false;
    $('ed-name').value = ed.level.name || '';
    $('ed-theme').value = String(ed.level.theme || 0);
    $('ed-delete').disabled = !ed.level.id;
    syncSizeInputs();
    setStatus('Left-click to paint, right-click to erase. Click the wizard again to turn him around. Use Bond to freeze ice to its neighbours.');
    show('editor');
    edRefresh();
  }

  function edMap() { return ed.grid.map(r => r.join('')); }

  function edRefresh() {
    const map = edMap();
    const g = new Game({ map });
    edR.hidePlayer = !map.some(r => /[Dd]/.test(r));
    edR.setLevel(g, +$('ed-theme').value, { keepVisuals: true });
  }

  function syncSizeInputs() {
    $('ed-w').value = ed.grid[0].length;
    $('ed-h').value = ed.grid.length;
  }

  function setTool(t) {
    ed.tool = t;
    for (const b of document.querySelectorAll('#ed-palette .tool')) b.classList.toggle('active', b.dataset.tool === t);
  }

  function setStatus(text, kind = '') {
    const el = $('ed-status');
    el.textContent = text;
    el.className = 'ed-status ' + kind;
  }

  // Ice bond flags as map characters: I none, [ right, ] left, = both.
  const ICE_CH = { I: [false, false], '[': [false, true], ']': [true, false], '=': [true, true] };
  const iceChar = (l, r) => (l && r ? '=' : r ? '[' : l ? ']' : 'I');

  function toggleBond(x, y, side) {
    const cur = ed.grid[y][x];
    if (!ICE_CH[cur]) return false;
    const [l, r] = ICE_CH[cur];
    const on = side === 'L' ? !l : !r;
    ed.grid[y][x] = side === 'L' ? iceChar(on, r) : iceChar(l, on);
    // keep the neighbour's half of the bond in step when it's ice too
    const nx = side === 'L' ? x - 1 : x + 1;
    const n = ed.grid[y][nx];
    if (n && ICE_CH[n]) {
      const [nl, nr] = ICE_CH[n];
      ed.grid[y][nx] = side === 'L' ? iceChar(nl, on) : iceChar(on, nr);
    }
    return true;
  }

  function paintCell(x, y, c, isClick, side) {
    const cur = ed.grid[y][x];
    if (c === 'bond') {
      if (!isClick || !toggleBond(x, y, side)) return;
      ed.dirty = true;
      edRefresh();
      return;
    }
    if (c === 'D') {
      if (!isClick) return;
      if (cur === 'D' || cur === 'd') { ed.grid[y][x] = cur === 'D' ? 'd' : 'D'; }
      else {
        for (const row of ed.grid) for (let i = 0; i < row.length; i++) if (row[i] === 'D' || row[i] === 'd') row[i] = '.';
        ed.grid[y][x] = 'D';
      }
    } else {
      if (cur === c) return;
      ed.grid[y][x] = c;
    }
    ed.dirty = true;
    edRefresh();
  }

  const edCanvas = $('editor-canvas');
  edCanvas.addEventListener('contextmenu', e => e.preventDefault());
  edCanvas.addEventListener('pointerdown', e => {
    const cell = edR.cellAt(e);
    if (!cell) return;
    edCanvas.setPointerCapture(e.pointerId);
    ed.paint = e.button === 2 ? '.' : ed.tool;
    const r = edCanvas.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * edR.w - cell.x;
    paintCell(cell.x, cell.y, ed.paint, true, fx < 0.5 ? 'L' : 'R');
  });
  edCanvas.addEventListener('pointermove', e => {
    const cell = edR.cellAt(e);
    edR.hover = cell;
    if (cell && ed.paint && e.buttons && ed.paint !== 'bond') paintCell(cell.x, cell.y, ed.paint, false);
  });
  edCanvas.addEventListener('pointerup', () => { ed.paint = null; });
  edCanvas.addEventListener('pointerleave', () => { edR.hover = null; });

  for (const b of document.querySelectorAll('#ed-palette .tool')) b.onclick = () => setTool(b.dataset.tool);
  setTool('#');

  THEMES.forEach((t, i) => {
    const o = document.createElement('option');
    o.value = String(i);
    o.textContent = t.name;
    $('ed-theme').appendChild(o);
  });
  $('ed-theme').onchange = () => { ed.dirty = true; edRefresh(); };
  $('ed-name').oninput = () => { ed.dirty = true; };

  function resizeGrid() {
    const w = Math.max(5, Math.min(28, +$('ed-w').value || 5));
    const h = Math.max(4, Math.min(18, +$('ed-h').value || 4));
    const old = ed.grid;
    const g = [];
    for (let y = 0; y < h; y++) {
      const row = [];
      for (let x = 0; x < w; x++) row.push(old[y] && old[y][x] !== undefined ? old[y][x] : '.');
      g.push(row);
    }
    ed.grid = g;
    ed.dirty = true;
    syncSizeInputs();
    edRefresh();
  }
  $('ed-w').onchange = resizeGrid;
  $('ed-h').onchange = resizeGrid;

  $('ed-clear').onclick = () => {
    if (!confirm('Clear the whole room?')) return;
    ed.grid = blankGrid(ed.grid[0].length, ed.grid.length);
    ed.dirty = true;
    edRefresh();
  };

  function currentEditorLevel() {
    return { id: ed.level.id, name: $('ed-name').value.trim() || 'Untitled', theme: +$('ed-theme').value, map: edMap() };
  }

  function validate(level) {
    const flat = level.map.join('');
    if (!/[Dd]/.test(flat)) return 'Place the wizard somewhere first (tool 8).';
    if (!flat.includes('F')) return 'Add at least one fire (tool 3).';
    return null;
  }

  function testPlay() {
    const level = currentEditorLevel();
    const err = validate(level);
    if (err) return setStatus(err, 'bad');
    startLevel({ type: 'test', level });
  }

  function checkSolvable() {
    const level = currentEditorLevel();
    const err = validate(level);
    if (err) return setStatus(err, 'bad');
    setStatus('Searching for a solution…');
    $('ed-check').disabled = true;
    setTimeout(() => {
      const t = performance.now();
      const r = solve(level, 300000);
      $('ed-check').disabled = false;
      const secs = ((performance.now() - t) / 1000).toFixed(1);
      if (r.solution) {
        parCache[JSON.stringify(level.map)] = r.solution.length;
        setStatus(`Solvable! The shortest solution is ${r.solution.length} moves.`, 'good');
      } else if (r.complete) {
        setStatus(`Not solvable. Every possible position was tried (${r.states.toLocaleString()}).`, 'bad');
      } else {
        setStatus(`Too many possibilities to be sure (searched ${r.states.toLocaleString()} positions in ${secs}s). Try test-playing it.`, 'bad');
      }
    }, 30);
  }

  function edSave() {
    const level = currentEditorLevel();
    if (!level.id) level.id = Date.now().toString(36);
    ed.level = level;
    const i = customLevels.findIndex(l => l.id === level.id);
    if (i >= 0) customLevels[i] = level;
    else customLevels.push(level);
    store.set('fireice.custom', customLevels);
    ed.dirty = false;
    $('ed-delete').disabled = false;
    setStatus(`Saved “${level.name}” to My Levels.`, 'good');
  }

  function edBack() {
    if (ed.dirty && !confirm('Leave the editor without saving your changes?')) return;
    show('menu');
  }

  $('ed-back').onclick = edBack;
  $('ed-test').onclick = testPlay;
  $('ed-check').onclick = checkSolvable;
  $('ed-save').onclick = edSave;
  $('ed-delete').onclick = () => {
    if (!ed.level.id || !confirm(`Delete “${ed.level.name}”? This can't be undone.`)) return;
    customLevels = customLevels.filter(l => l.id !== ed.level.id);
    store.set('fireice.custom', customLevels);
    ed.dirty = false;
    show('menu');
  };

  // Level codes use the same shape as entries in js/levels.js, so they can be pasted there.
  $('ed-export').onclick = () => {
    const l = currentEditorLevel();
    const code = JSON.stringify({ name: l.name, theme: l.theme, map: l.map }, null, 2);
    $('code-title').textContent = 'Level code — copy this to share or back up';
    $('code-text').value = code;
    $('code-ok').classList.add('hidden');
    $('code-dialog').showModal();
    $('code-text').select();
    if (navigator.clipboard) navigator.clipboard.writeText(code).then(() => setStatus('Level code copied to clipboard.', 'good'), () => {});
  };
  $('ed-import').onclick = () => {
    $('code-title').textContent = 'Paste a level code';
    $('code-text').value = '';
    $('code-ok').classList.remove('hidden');
    $('code-dialog').showModal();
  };
  $('code-dialog').addEventListener('close', () => {
    if ($('code-dialog').returnValue !== 'ok' || $('code-ok').classList.contains('hidden')) return;
    const text = $('code-text').value.trim();
    let level = null;
    try {
      const obj = JSON.parse(text);
      level = Array.isArray(obj) ? { map: obj } : obj;
    } catch (e) {
      level = { map: text.split(/\r?\n/).map(s => s.trim()).filter(Boolean) };
    }
    const ok = level && Array.isArray(level.map) && level.map.length >= 3 &&
      level.map.every(r => typeof r === 'string' && VALID.test(r));
    if (!ok) return setStatus("That code didn't look like a level.", 'bad');
    const w = Math.max(...level.map.map(r => r.length));
    ed.grid = level.map.map(r => r.padEnd(w, '.').split('').map(c => (c === ' ' ? '.' : c)));
    if (level.name) $('ed-name').value = level.name;
    if (level.theme !== undefined) $('ed-theme').value = String(level.theme % THEMES.length);
    ed.dirty = true;
    syncSizeInputs();
    edRefresh();
    setStatus('Level loaded. Save it to keep it.', 'good');
  });

  // ------------------------------------------------------------------ boot
  show('menu');
  requestAnimationFrame(frame);
})();

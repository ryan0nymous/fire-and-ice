// Verifies every built-in level can be solved. Run with:  node tools/check-levels.js
const path = require('path');
const { solve } = require(path.join(__dirname, '..', 'js', 'engine.js'));
const LEVELS = require(path.join(__dirname, '..', 'js', 'levels.js'));

let failed = 0;
LEVELS.forEach((lvl, i) => {
  const t = Date.now();
  const r = solve(lvl);
  const ms = Date.now() - t;
  const label = `${String(i + 1).padStart(2)}. ${lvl.name.padEnd(18)}`;
  if (r.solution) {
    console.log(`${label} solved in ${String(r.solution.length).padStart(3)} moves  (${r.states} states, ${ms}ms)  ${r.solution.join('')}`);
  } else {
    failed++;
    console.log(`${label} NOT SOLVABLE${r.complete ? '' : ' (search limit hit)'}  (${r.states} states, ${ms}ms)`);
  }
});
process.exit(failed ? 1 : 0);

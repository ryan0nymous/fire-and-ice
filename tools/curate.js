// Pick a varied, increasingly hard set from tools/generated.json and print it as levels.js entries.
//   node tools/curate.js [count=16]
const path = require('path');
const all = require(path.join(__dirname, 'generated.json'));
const count = +(process.argv[2] || 16);

// drop near-duplicates (same layout after ignoring the wizard's facing)
const seen = new Set();
const pool = all.filter(l => {
  const k = l.map.join('').replace(/d/g, 'D');
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
});

// difficulty bands by key moves; take the best-scoring, most varied levels from each
const bands = [[6, 9, 3], [10, 13, 4], [14, 18, 5], [19, 99, count - 12]];
const picked = [];
const has = (l, m) => l.mechanics.includes(m);
for (const [lo, hi, n] of bands) {
  const band = pool.filter(l => l.key >= lo && l.key <= hi && !picked.includes(l));
  band.sort((a, b) => b.score - a.score);
  const chosen = [];
  // prefer levels that bring a mechanic the band doesn't have yet
  for (const l of band) {
    if (chosen.length >= n) break;
    const novel = ['stone', 'chain-fall', 'light-jar', 'climb'].some(m => has(l, m) && !chosen.some(c => has(c, m)));
    if (novel) chosen.push(l);
  }
  for (const l of band) if (chosen.length < n && !chosen.includes(l)) chosen.push(l);
  chosen.sort((a, b) => a.score - b.score);
  picked.push(...chosen);
}
for (const l of picked) {
  console.log(`// par ${l.par}, ${l.key} key moves, uses ${l.mechanics.join(', ')}`);
  console.log(JSON.stringify({ name: '', map: l.map }, null, 2).replace(/\n\s+"/g, '\n      "') + ',');
}
console.error(`${picked.length} picked from ${pool.length} unique`);

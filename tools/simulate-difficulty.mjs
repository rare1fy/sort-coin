// node tools/simulate-difficulty.mjs [seeds=100] [levels=10] [maxActionsPerLevel=1000] [none|retry|rent]
// Continuous first attempts by default. The optional interventions compare
// one free restart or one 60s lease per stuck level, with no other tools.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const [seeds = 100, levels = 10, limit = 1000] = process.argv.slice(2, 5).map(Number);
const recovery = process.argv[5] ?? 'none';
if (!['none', 'retry', 'rent'].includes(recovery)) throw new Error('Expected none, retry or rent.');
if (![seeds, levels, limit].every(n => Number.isSafeInteger(n) && n > 0)) {
  throw new Error('Expected positive integer counts for seeds, levels and actions.');
}

const bundle = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
    contents: `
      export { PocketSortEngine } from './core/engine';
      export { SeededDealRandom } from './core/rng';
      export { CoinType, COINS_PER_SLOT_CAPACITY } from './core/types';
      export { isCoinCovered, isSlotActive } from './core/hintAndStuck';
      export { dropCapacity } from './controls';
    `,
  },
  platform: 'node', format: 'esm', bundle: true, write: false,
});
const { PocketSortEngine, SeededDealRandom, CoinType, COINS_PER_SLOT_CAPACITY, isCoinCovered,
  isSlotActive, dropCapacity } = await import('data:text/javascript;base64,' +
    Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

// Both bots take an immediate merge. Casual otherwise stacks matching tops in random order.
// Tactical favors building pure stacks, freeing slots and exposing another visible match.
function chooseMove(game, tactical, rng) {
  const slots = game.slots.filter(isSlotActive);
  let best;
  for (const src of slots) {
    if (!src.coins.length || !game.tapSlot(src.index)) continue;
    const { start, end } = game.selectedRange;
    const edge = src.coins[end];
    const below = src.coins[start - 1];
    for (const dst of slots) {
      const count = dropCapacity(game, game, dst.index);
      if (!count || (!dst.coins.length && !below)) continue;
      const top = dst.coins.at(-1);
      const tier = edge.type === CoinType.Rainbow ? top?.tier : edge.tier;
      const pure = !dst.covers.length && dst.coins.every(c => c.type === CoinType.Rainbow ||
        (c.tier === tier && (c.type === CoinType.Default || c.type === CoinType.Tied)));
      const merge = pure && count + dst.coins.length === COINS_PER_SLOT_CAPACITY;
      // A partial transfer onto a mixed stack merely shuttles the same coins back and forth.
      if (!merge && count < end - start + 1) continue;
      let score = merge ? 100 : top ? 20 : 0;
      if (tactical) {
        if (pure && top) score += 30 + dst.coins.length;
        if (!below) score += 10;
        else if (below.type === CoinType.Hidden || below.type === CoinType.CageKey ||
          (!isCoinCovered(src, start - 1) && slots.some(s => s !== src && s !== dst &&
            s.coins.at(-1)?.tier === below.tier))) score += 15;
      }
      score += rng.rangeFloat(0, 1);
      if (!best || score > best.score) best = { from: src.index, to: dst.index, score };
    }
    game.tapSlot(src.index); // cancel selection before examining the next stack
  }
  return best;
}

for (const tactical of [false, true]) {
  const rows = Array.from({ length: levels }, (_, i) => ({
    level: i + 1, reached: 0, passed: 0, stuck: 0, stalled: 0, capped: 0, moves: 0, deals: 0,
    assisted: 0, recovered: 0,
  }));
  for (let seed = 1; seed <= seeds; seed++) {
    const game = new PocketSortEngine(new SeededDealRandom(seed));
    const rng = new SeededDealRandom(seed ^ 0xdeadbeef); // independent of the game's draws
    while (game.playerLevel <= levels) {
      const row = rows[game.playerLevel - 1];
      row.reached++;
      let moves = 0, deals = 0, stalled = false, assisted = false;
      while (game.playerLevel === row.level && !game.isNoMoreMoves && moves + deals < limit) {
        const move = chooseMove(game, tactical, rng);
        if (move) {
          if (!game.tapSlot(move.from) || !game.tapSlot(move.to)) throw new Error('Invalid move');
          moves++;
        } else if (game.deal()) {
          deals++;
        } else {
          stalled = true;
          break;
        }
        game.drainEvents();
        if (recovery === 'rent') game.tick(0.9); // assumed seconds per move or deal
        if (game.isNoMoreMoves && !assisted && recovery !== 'none') {
          if (recovery === 'retry') game.restartFromCheckpoint();
          else if (!game.rentToContinue('video')) break;
          row.assisted++;
          assisted = true;
        }
      }
      row.moves += moves;
      row.deals += deals;
      if (game.playerLevel > row.level) {
        row.passed++;
        if (assisted) row.recovered++;
      }
      else {
        if (game.isNoMoreMoves) row.stuck++;
        else if (stalled) row.stalled++;
        else row.capped++;
        break;
      }
    }
  }
  console.log(tactical ? 'Tactical' : 'Casual', '| recovery:', recovery, '| averages per run reaching each level');
  console.table(rows.filter(r => r.reached).map(r => ({
    ...r, moves: +(r.moves / r.reached).toFixed(1), deals: +(r.deals / r.reached).toFixed(1),
    'pass%': +(100 * r.passed / r.reached).toFixed(1), 'survival%': +(100 * r.passed / seeds).toFixed(1),
  })));
}

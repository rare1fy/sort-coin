// node --test tools/test-cup.mjs (Node 22.13+)
// Bundle the actual service in memory. Only expose handles for teardown and
// the client engine for producing legal submissions. No persisted database.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const source = new URL('../server/cup.mjs', import.meta.url);
const bundle = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('.', source)),
    sourcefile: 'cup.mjs',
    contents: await readFile(source, 'utf8') + `
      export { server, db, newEntry };
      export { prepareRound } from '../src/core/cup';
      export { PocketSortEngine } from '../src/core/engine';
      export { SlotState } from '../src/core/types';
    `,
  },
  define: { 'process.env.CUP_DB': '":memory:"', 'process.env.PORT': '"0"' },
  platform: 'node', target: 'node22', format: 'esm', bundle: true, write: false,
});

const day = '2026-12-13';
let instance = 0;
async function fixture(t) {
  // Freeze Date only. Sockets and HTTP requests run on real timers.
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 13, 6) });
  const mod = await import('data:text/javascript;base64,' +
    Buffer.from(bundle.outputFiles[0].contents).toString('base64') + '#' + ++instance);
  const { server, db, PocketSortEngine, newEntry, prepareRound, SlotState } = mod;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  if (!server.listening) await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/sort-coin/cup/rank';
  async function post(id, action, extra = {}, error) {
    const context = action === 'difficulty' ? {} : { day, round: 0, used: false };
    const body = { token: id.toString(16).padStart(48, '0'), action, ...context, ...extra };
    const res = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    const result = await res.json();
    assert.equal(res.status, error ? 409 : 200, action + ' ' + JSON.stringify(result));
    assert.equal(result.error, error);
    return result;
  }

  // Insert reversible transfers into a valid solution to exercise the
  // fewest-moves tiebreaker and, with enough transfers, a real move loss.
  function solve(cleared = 0, detours = 0) {
    const game = new PocketSortEngine();
    prepareRound(game, { ...newEntry(day), cleared });
    const path = [];
    while (game.calendarStatus === 'playing' && game.movesLeft > 0) {
      if (detours) {
        const empty = game.slots.find(s => s.state === SlotState.Opened && !s.coins.length);
        const pure = game.slots.find(s => s.coins.length && s.coins.every(c => c.tier === s.coins[0].tier));
        if (empty && pure) {
          while (detours > 0) {
            path.push((pure.index << 4) | empty.index, (empty.index << 4) | pure.index);
            detours--;
          }
        }
      }
      const h = game.getHint();
      assert.equal(h.kind, 'move');
      assert.ok(game.tapSlot(h.sourceSlot) && game.tapSlot(h.targetSlot));
      path.push((h.sourceSlot << 4) | h.targetSlot);
      game.drainEvents();
    }
    assert.equal(detours, 0);
    assert.equal(game.calendarStatus, 'won');
    return path;
  }
  return { post, solve, db };
}

test('two ranked players, fewer moves first, then more wins, with separate pages and personal rank', async t => {
  const { post, solve } = await fixture(t);
  const a = await post(1, 'join');
  const b = await post(2, 'join');
  assert.equal(b.count, 2);
  const slow = solve(0, 1), fast = solve();
  assert.equal(slow.length, fast.length + 2);
  await post(1, 'save', { path: slow });
  t.mock.timers.tick(10);
  const leader = await post(2, 'save', { path: fast });
  assert.deepEqual(leader.rows.map(r => [r.name, r.cleared, r.moves, r.mine]),
    [[b.me.name, 1, fast.length, true], [a.me.name, 1, slow.length, false]]);
  const next = solve(1);
  const win = await post(1, 'save', { round: 1, path: next });
  assert.equal(win.me.rank, 1);
  assert.equal(win.me.moves, slow.length + next.length);
  for (let id = 3; id <= 6; id++) {
    t.mock.timers.tick(1);
    await post(id, 'join');
  }
  const first = await post(6, 'status');
  const second = await post(6, 'status', { page: 1 });
  assert.equal(first.pages, 2);
  assert.equal(first.page, 0);
  assert.equal(second.page, 1);
  assert.deepEqual(first.rows.map(r => r.rank), [1, 2, 3, 4, 5]);
  assert.deepEqual(second.rows, [first.me]);
  assert.equal(first.me.rank, 6);
  assert.equal(first.me.mine, true);
  assert.equal((await post(2, 'status')).me.rank, 2);
});

test('join resumes one entry, keeps its saved prefix, and rejects expired or invalid scores', async t => {
  const { post, solve } = await fixture(t);
  await post(1, 'join', { day: '2026-12-12' }, 'expired');
  assert.equal((await post(1, 'status')).count, 0);
  await post(1, 'join');
  const path = solve(), prefix = path.slice(0, 5);
  await post(1, 'save', { path: [240] }, 'invalid');
  await post(1, 'save', { path: [0] }, 'invalid');
  await post(1, 'save', { path: [-1] }, 'stale');
  await post(1, 'save', { path: Array(161).fill(1) }, 'stale');
  await post(1, 'save', { day: '2026-12-14', path }, 'expired');
  await post(1, 'save', { path: prefix, moves: 1, cleared: 10 });
  await post(1, 'save', { path: path.slice(0, 3) }, 'stale');
  const resumed = await post(1, 'join');
  assert.equal(resumed.count, 1);
  assert.deepEqual(resumed.entry.path, prefix);
  assert.equal(resumed.me.cleared, 0);
  assert.equal(resumed.me.moves, 0);
  const won = await post(1, 'save', { path, moves: 1 });
  assert.equal(won.me.moves, path.length);
  assert.equal(won.me.cleared, 1);
  await post(1, 'save', { path }, 'stale');
  t.mock.timers.tick(86400000);
  await post(1, 'save', { round: 1, path: [] }, 'expired');
  const today = await post(1, 'status');
  assert.equal(today.day, '2026-12-14');
  assert.equal(today.count, 0);
});

test('one ad reward per day, bound to the player and action, valid from 6000 ms', async t => {
  const { post, solve } = await fixture(t);
  await post(1, 'join');
  await post(2, 'join');
  await post(1, 'save', { path: solve().slice(0, 3) });
  const choice = 'restart';
  const { ticket } = await post(1, 'ad', { choice });
  assert.ok(ticket);
  t.mock.timers.tick(5999);
  await post(1, 'claim', { choice, ticket }, 'ad');
  t.mock.timers.tick(1);
  await post(2, 'claim', { choice, ticket }, 'ad');
  await post(1, 'claim', { choice: 'revive', ticket }, 'ad');
  const claimed = await post(1, 'claim', { choice, ticket });
  assert.equal(claimed.entry.used, true);
  assert.deepEqual(claimed.entry.path, []);
  await post(1, 'claim', { choice, ticket }, 'stale');
  await post(1, 'claim', { choice, ticket, used: true }, 'ad');
  await post(1, 'ad', { choice: 'revive', used: true }, 'spent');
  assert.deepEqual((await post(1, 'join')).entry, claimed.entry);
});

test('revive finishes a real move loss, leaves no restart and does not add an ad to the score', async t => {
  const { post, solve } = await fixture(t);
  const choice = 'revive';
  await post(1, 'join');
  await post(1, 'ad', { choice }, 'spent');
  // Four back-and-forth trips consume eight moves. This round has six spare.
  const path = solve(0, 4);
  const lost = await post(1, 'save', { path: path.slice(0, -2) });
  assert.equal(lost.entry.failed, true);
  const { ticket } = await post(1, 'ad', { choice });
  assert.ok(ticket);
  t.mock.timers.tick(6000);
  const revived = await post(1, 'claim', { choice, ticket });
  assert.equal(revived.entry.revived, true);
  assert.equal(revived.entry.failed, false);
  assert.deepEqual(revived.entry.path, [...lost.entry.path, -1]);
  const won = await post(1, 'save', { used: true, path: [...revived.entry.path, ...path.slice(-2)] });
  assert.equal(won.me.cleared, 1);
  assert.equal(won.me.moves, path.length);
  await post(1, 'ad', { round: 1, used: true, choice: 'restart' }, 'spent');
});

test('difficulty is anonymous per level, editable, and separate from daily entry and scores', async t => {
  const { post, db } = await fixture(t);
  const poll = (id, level, vote) => post(id, 'difficulty', { level, vote });
  assert.deepEqual(await poll(1, 6), { day, difficulty: { level: 6, easy: 0, hard: 0 } });
  const first = await poll(1, 6, 'hard');
  assert.deepEqual(first, { day, difficulty: { level: 6, easy: 0, hard: 1, mine: 'hard' } });
  assert.deepEqual(await poll(1, 6, 'hard'), first);
  assert.deepEqual(await poll(2, 6), { day, difficulty: { level: 6, easy: 0, hard: 1 } });
  assert.deepEqual(await poll(2, 6, 'easy'), { day, difficulty: { level: 6, easy: 1, hard: 1, mine: 'easy' } });
  assert.deepEqual(await poll(1, 6, 'easy'), { day, difficulty: { level: 6, easy: 2, hard: 0, mine: 'easy' } });
  assert.deepEqual(await poll(1, 7, 'hard'), { day, difficulty: { level: 7, easy: 0, hard: 1, mine: 'hard' } });
  assert.equal((await post(1, 'status')).count, 0);
  const joined = await post(1, 'join');
  await poll(1, 6, 'hard');
  assert.deepEqual(await post(1, 'status'), joined);

  // Only the level, a per-level digest and the selected option are stored.
  const votes = db.prepare('SELECT * FROM difficulty_votes').all();
  assert.equal(votes.length, 3);
  assert.deepEqual(Object.keys(votes[0]), ['level', 'player', 'vote']);
  assert.ok(votes.every(v => v.player instanceof Uint8Array && v.player.length === 32));
  assert.equal(new Set(votes.map(v => Buffer.from(v.player).toString('hex'))).size, 3);
  t.mock.timers.tick(8 * 86400000);
  assert.equal((await post(1, 'status')).count, 0);
  assert.deepEqual(await poll(1, 6),
    { day: '2026-12-21', difficulty: { level: 6, easy: 1, hard: 1, mine: 'hard' } });
});

test('difficulty accepts both level boundaries, rejects invalid votes, and deduplicates repeated requests', async t => {
  const { post } = await fixture(t);
  for (const level of [undefined, null, 0, -1, 1.25, '1', 1000001]) {
    await post(1, 'difficulty', { level, vote: 'hard' }, 'invalid');
  }
  for (const vote of [null, false, '', 'Easy', 'neutral', 1, ['easy']]) {
    await post(1, 'difficulty', { level: 1, vote }, 'invalid');
  }
  await post(1, 'difficulty', { token: '', level: 1, vote: 'easy' }, 'invalid');
  assert.deepEqual(await post(1, 'difficulty', { level: 1 }),
    { day, difficulty: { level: 1, easy: 0, hard: 0 } });
  await Promise.all(Array.from({ length: 5 }, () => post(1, 'difficulty', { level: 1, vote: 'easy' })));
  assert.deepEqual(await post(1, 'difficulty', { level: 1 }),
    { day, difficulty: { level: 1, easy: 1, hard: 0, mine: 'easy' } });
  assert.deepEqual(await post(1, 'difficulty', { day: '2026-01-01', level: 1000000, vote: 'hard' }),
    { day, difficulty: { level: 1000000, easy: 0, hard: 1, mine: 'hard' } });
});

test('rank rows expose stable, domain-separated avatar seeds and ignore client profile fields', async t => {
  const { post, db } = await fixture(t);
  const token = '1'.padStart(48, '0');
  const player = createHash('sha256').update(token).digest('hex');
  const expected = createHash('sha256').update('avatar:' + player).digest('hex').slice(0,8);
  const untrusted = {
    name: '冒名玩家', avatar: 'fake.png', avatarUrl: 'https://example.invalid/me.png', avatarSeed: '12345678',
    nick: '另一个昵称', player: '2'.padStart(64, '0'), openid: 'unverified',
  };
  const joined = await post(1, 'join', untrusted);
  assert.deepEqual(joined.me, { rank: 1, mine: true, name: '币友0001', cleared: 0, moves: 0, avatarSeed: expected });
  assert.equal(db.prepare('SELECT count(*) n FROM profile').get().n, 0);
  const other = await post(2, 'join');
  assert.notEqual(other.me.avatarSeed, expected);
  assert.equal(other.rows.find(r => !r.mine).avatarSeed, expected);
  for (const response of [joined, other]) {
    assert.ok(!JSON.stringify(response).includes(token));
    assert.ok(!JSON.stringify(response).includes(player));
    assert.ok(!response.rows.some(r => 'player' in r || 'token' in r || 'key' in r));
  }
  t.mock.timers.tick(86400000);
  assert.equal((await post(1, 'join', { day: '2026-12-14' })).me.avatarSeed, expected);
});

test('only authorized local profiles supply names and safe avatar URLs', async t => {
  const { post, db } = await fixture(t);
  const original = (await post(1, 'join')).me;
  const { player } = db.prepare('SELECT player FROM runs').get();
  // The fixture simulates a trusted out-of-band profile sync.
  const sync = db.prepare('INSERT OR REPLACE INTO profile(player,name,avatar) VALUES (?,?,?)');
  sync.run(player, '  硬币  小王  ', 'cup-7_A.webp');
  const trusted = { ...original, name: '硬币 小王', avatarUrl: 'https://save.sanplay.asia/sort-coin/avatars/cup-7_A.webp' };
  assert.deepEqual((await post(1, 'status', { name: '假玩家', avatar: 'fake.png' })).me, trusted);
  const guest = await post(2, 'join', { player, name: trusted.name, avatarUrl: trusted.avatarUrl });
  assert.equal(guest.me.name, '币友0002');
  assert.ok(!guest.me.avatarUrl);
  assert.deepEqual(guest.rows.find(r => !r.mine), { ...trusted, rank: guest.rows.find(r => !r.mine).rank, mine: false });
  for (const avatar of ['https://example.invalid/a.png','../a.png','x\\y.png','%2f.png','a.svg','a.png?x=1',player+'.png']) {
    sync.run(player, '<b>伪装</b>', avatar);
    const response = await post(1, 'status');
    assert.equal(response.me.name, original.name);
    assert.ok(!response.me.avatarUrl);
    assert.equal(response.me.avatarSeed, original.avatarSeed);
    assert.ok(!JSON.stringify(response).includes(player));
  }
});

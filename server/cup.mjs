// Bundle with node tools/build-cup.mjs <destination>. Node 22.13+ and SQLite.
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { advance, cupDay, newEntry, PAGE, rescue, ROUNDS } from '../src/core/cup';
import { PROMO_SECONDS } from '../src/core/playOffer';

const db = new DatabaseSync(process.env.CUP_DB || 'cup.sqlite');
db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=2500;
  CREATE TABLE IF NOT EXISTS runs(
    day TEXT NOT NULL, player TEXT NOT NULL, nick TEXT NOT NULL,
    cleared INTEGER NOT NULL, moves INTEGER NOT NULL, reached INTEGER NOT NULL,
    data TEXT NOT NULL, ticket TEXT, ad TEXT, started INTEGER, PRIMARY KEY (day,player)
  );
  CREATE INDEX IF NOT EXISTS ranks ON runs(day, cleared DESC, moves, reached, player);
  CREATE TABLE IF NOT EXISTS profile(
    player TEXT PRIMARY KEY, name TEXT, avatar TEXT
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS difficulty_votes(
    level INTEGER NOT NULL CHECK(level BETWEEN 1 AND 1000000),
    player BLOB NOT NULL, vote TEXT NOT NULL CHECK(vote IN ('easy','hard')),
    PRIMARY KEY (level, player)
  ) WITHOUT ROWID;
  -- Keep reads on level entry independent of the number of earlier votes.
  CREATE TABLE IF NOT EXISTS difficulty_totals(
    level INTEGER PRIMARY KEY, easy INTEGER NOT NULL, hard INTEGER NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS difficulty_insert AFTER INSERT ON difficulty_votes BEGIN
    INSERT INTO difficulty_totals(level,easy,hard) VALUES(NEW.level,NEW.vote='easy',NEW.vote='hard')
    ON CONFLICT(level) DO UPDATE SET easy=easy+excluded.easy, hard=hard+excluded.hard;
  END;
  CREATE TRIGGER IF NOT EXISTS difficulty_change AFTER UPDATE OF vote ON difficulty_votes BEGIN
    UPDATE difficulty_totals SET easy=easy+(NEW.vote='easy')-(OLD.vote='easy'),
      hard=hard+(NEW.vote='hard')-(OLD.vote='hard') WHERE level=NEW.level;
  END;
`);
const find = db.prepare('SELECT * FROM runs WHERE day=? AND player=?');
const joined = db.prepare('INSERT INTO runs VALUES(?,?,?,0,0,?,?,NULL,NULL,NULL)');
const save = db.prepare('UPDATE runs SET data=?, cleared=?, moves=?, reached=?, ticket=NULL, ad=NULL, started=NULL WHERE day=? AND player=?');
const begin = db.prepare('UPDATE runs SET ticket=?, ad=?, started=? WHERE day=? AND player=?');
const leaderboard = db.prepare(`WITH ranked AS (
  SELECT row_number() OVER(ORDER BY cleared DESC,moves,reached,player) rank, player, nick, cleared, moves, player= ? mine
  FROM runs WHERE day=?
) SELECT * FROM ranked WHERE (rank BETWEEN ? AND ?) OR mine ORDER BY rank`);
const count = db.prepare('SELECT count(*) total FROM runs WHERE day=?');
const origins = new Set(['https://save.sanplay.asia','https://rare1fy.github.io']);
const rates = new Map();
let refreshed = '';
const fail = code => {throw Error(code)};
const voteForLevel = db.prepare(`
  INSERT INTO difficulty_votes(level,player,vote) VALUES(?,?,?)
  ON CONFLICT(level,player) DO UPDATE SET vote=excluded.vote WHERE vote<>excluded.vote`);
const levelPoll = db.prepare(`
  SELECT easy,hard,vote AS mine FROM difficulty_totals AS t
  LEFT JOIN difficulty_votes AS v ON v.level=t.level AND v.player=?
  WHERE t.level=?`);

function difficultyPoll({ token, level, vote }) {
  if (!Number.isSafeInteger(level) || level < 1 || level > 1000000 ||
      (vote !== undefined && vote !== 'easy' && vote !== 'hard')) fail('invalid');
  // Level-specific keys avoid linking responses to a leaderboard identity or another poll.
  const player = createHash('sha256').update('difficulty:' + level + ':').update(token).digest();
  if (vote !== undefined) voteForLevel.run(level, player, vote);
  const result = levelPoll.get(player, level);
  return { level, easy: result?.easy ?? 0, hard: result?.hard ?? 0, mine: result?.mine ?? undefined };
}

// The rank API only reads profiles. A trusted, separately authorized platform
// integration can populate this table with a display name and a local filename.
const profile = db.prepare('SELECT name,avatar FROM profile WHERE player=?');
function getProfile(key, fallback) {
  const avatarSeed = createHash('sha256').update('avatar:' + key).digest('hex').slice(0,8);
  const row = profile.get(key);
  const label = typeof row?.name === 'string' ? row.name.normalize('NFKC').trim().replace(/ +/g,' ') : '';
  const name = /^[\p{L}\p{N}][\p{L}\p{N} ·_-]*$/u.test(label) && !/^币友\d+$/.test(label)
    ? Array.from(label).slice(0,12).join('').trim() : fallback;
  const avatar = row?.avatar;
  const avatarUrl = typeof avatar === 'string' &&
    /^[a-z0-9][a-z0-9_-]{0,63}\.(?:png|jpe?g|webp)$/i.test(avatar) && !avatar.includes(key)
    ? 'https://save.sanplay.asia/sort-coin/avatars/' + avatar : undefined;
  return { name, avatarSeed, avatarUrl };
}

function processRun(body) {
  const {token, action, page=0, round, used, path, choice} = body;
  if (typeof token !== 'string' || !/^[a-f0-9]{48}$/.test(token)) fail('invalid');
  const now = Date.now(), day = cupDay(now);
  if (action === 'difficulty') return { day, difficulty: difficultyPoll(body) };
  if (!Number.isSafeInteger(page) || page<0) fail('invalid');
  if (refreshed !== day) {
    db.prepare('DELETE FROM runs WHERE day<?').run(cupDay(now - 7 * 86400000));
    refreshed = day;
  }
  const key = createHash('sha256').update(token).digest('hex');
  let row = find.get(day, key), ticket;
  if (action !== 'status') {
    if (body.day !== day) fail('expired');
    if (action === 'join') {
      if (!row) {
        const nick = '币友' + (count.get(day).total + 1).toString().padStart(4,'0');
        joined.run(day,key,nick,now,JSON.stringify(newEntry(day)));
      }
    } else {
      if (!row) fail('missing');
      const current = JSON.parse(row.data);
      if (round !== current.cleared || used !== current.used || round >= ROUNDS) fail('stale');
      if (action === 'ad') {
        if (used || !['revive','restart'].includes(choice) || (choice==='revive' && !current.failed)) fail('spent');
        ticket = randomBytes(18).toString('hex');
        begin.run(ticket,choice,now,day,key);
      } else {
        let next;
        if (action === 'save') {
          if (JSON.stringify(path) === JSON.stringify(current.path)) return {entry:current,day};
          next = advance(current,path);
        } else if (action === 'claim') {
          if (!row.ticket || body.ticket !== row.ticket || choice !== row.ad ||
              now-row.started < PROMO_SECONDS*1000 || now-row.started > 300000) fail('ad');
          next = rescue(current,choice);
        } else fail('invalid');
        save.run(JSON.stringify(next),next.cleared,next.moves,next.cleared>current.cleared?now:row.reached,day,key);
        if (action==='save' && !next.failed && next.cleared===current.cleared) return {entry:next,day};
      }
    }
    row = find.get(day,key);
  }
  const total = count.get(day).total, pages = Math.max(1,Math.ceil(total/PAGE));
  const index = Math.min(pages-1,page), start = index*PAGE;
  const list = leaderboard.all(key,day,start+1,start+PAGE).map(r => ({
    rank: r.rank, cleared: r.cleared, moves: r.moves, mine: !!r.mine, ...getProfile(r.player, r.nick),
  }));
  return {day,entry:row && JSON.parse(row.data),ticket,me:list.find(r=>r.mine),count:total,pages,page:index,
    rows:list.filter(r=>r.rank>start&&r.rank<=start+PAGE)};
}

const server = createServer(async (req,res)=>{
  const finish=(status,body={})=>{
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(JSON.stringify(body));
  };
  if(req.url!=='/sort-coin/cup/rank') return finish(404);
  const origin = req.headers.origin;
  if(origin&&!origins.has(origin))return finish(403);
  if(origin)res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Vary','Origin');
  res.setHeader('Access-Control-Allow-Headers','content-type');
  res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
  if(req.method==='OPTIONS')return finish(204);
  if(req.method!=='POST'||req.headers['content-type']?.split(';')[0] !== 'application/json')return finish(405);
  const ip=String(req.headers['x-real-ip']||'local');
  const now=Date.now();
  const rate=rates.get(ip);
  if(!rate||rate.end<=now)rates.set(ip,{n:1,end:now+60000});
  else if(++rate.n>450)return finish(429);
  if(rates.size>3000)for(const [k,v] of rates)if(v.end<=now)rates.delete(k);
  try{
    let raw='';
    for await(const chunk of req){ raw+=chunk; if(raw.length>4096)return finish(413); }
    const reply=processRun(JSON.parse(raw));
    return finish(200,reply);
  }catch(e){
    if(e.code?.startsWith('ERR_SQLITE'))return finish(503,{error:'unavailable'});
    return finish(409,{error:['expired','stale','spent','missing','ad'].includes(e.message)?e.message:'invalid'});
  }
});
server.requestTimeout=10000;
server.listen(Number(process.env.PORT||18754),'127.0.0.1',()=>console.log('cup listening',server.address().port));

import type { Opinion, Vote } from '../core/opinion';
import type { Platform } from './index';
import { G } from './index';
import type { Entry, Rescue, Standings } from '../core/cup';
import { ROUNDS } from '../core/cup';

const api = 'https://save.sanplay.asia/sort-coin/cup/rank';
const key = 'mint_cup_player_v1';
const pending = 'mint_cup_moves_v1';
type Reply = Standings & { error?: string; ticket?: string; difficulty?: Opinion };

async function request(body: object): Promise<Reply> {
  const host = typeof wx !== 'undefined' ? wx : typeof tt !== 'undefined' ? tt : null;
  if (host?.request) return new Promise((resolve, reject) => {
    host.request({ url: api, method: 'POST', data: body, timeout: 8000, header: { 'content-type': 'application/json' },
      success: (res: any) => res.data?.day || res.data?.error ? resolve(res.data) : reject(Error('network')), fail: reject });
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const r = await fetch(api, { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json' },
      signal: controller.signal, body: JSON.stringify(body) });
    return await r.json();
  } finally { clearTimeout(timer); }
}

export class Cup {
  data?: Standings;
  run?: Entry;
  busy = false;
  error = '';
  revision = 0;
  choice?: Rescue;
  private timer?: ReturnType<typeof setTimeout>;
  private chain = Promise.resolve();
  private token = '';
  private dirty?: Entry;
  get round() { return Math.min(ROUNDS, 1 + (this.run?.cleared ?? this.data?.entry?.cleared ?? 0)); }
  get used() { return !!(this.run ?? this.data?.entry)?.used; }
  constructor(private readonly store: Pick<Platform,'readStore'|'writeStore'>) {
    try { this.dirty = JSON.parse(store.readStore(pending) || 'null') || undefined; } catch { /* server is authoritative */ }
  }

  private async post(action: string, extra = {}, run?: Entry) {
    if (!this.token) {
      let id = this.store.readStore(key);
      if (!id || !/^[a-f0-9]{48}$/.test(id)) {
        const bytes = new Uint8Array(24);
        if (G.crypto?.getRandomValues) G.crypto.getRandomValues(bytes);
        else {
          const host = typeof wx !== 'undefined' ? wx : typeof tt !== 'undefined' ? tt : null;
          if (!host?.getRandomValues) throw Error('storage');
          const out = await new Promise<ArrayBuffer>((resolve, reject) => host.getRandomValues({
            length: 24, success: (r: any) => resolve(r.randomValues), fail: reject }));
          bytes.set(new Uint8Array(out));
        }
        id = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        this.store.writeStore(key, id);
        if (this.store.readStore(key) !== id) throw Error('storage');
      }
      this.token = id;
    }
    const result = await request({ token: this.token, action, day: run?.day ?? this.data?.day,
      round: run?.cleared, used: run?.used, ...extra });
    if (result.error || !result.day) throw Error(result.error || 'network');
    if (result.rows) { this.data = result; this.revision++; }
    return result;
  }
  private message(e: unknown) {
    const code = (e as Error)?.message;
    this.error = code === 'expired' ? '今日赛程已更新，请回榜单刷新' :
      code === 'stale' ? '进度已更新，请回榜单继续' :
      code === 'storage' ? '暂时无法保存参赛身份' :
      code === 'ad' ? '广告未完成，请重新观看' : '暂时连不上赛场，点击重试';
    this.revision++;
  }
  // Persist the unacknowledged path before sending. A reload can finish a
  // pending clear, but cannot turn it into a second attempt or a second win.
  move(code: number, terminal: boolean) {
    if (!this.run) return;
    this.run.path.push(code);
    this.dirty = { ...this.run, path: [...this.run.path] };
    this.store.writeStore(pending, JSON.stringify(this.dirty));
    clearTimeout(this.timer);
    if (terminal) void this.save();
    else this.timer = setTimeout(() => void this.save(), 280);
  }
  save() {
    clearTimeout(this.timer);
    this.chain = this.chain.then(async () => {
      const dirty = this.dirty;
      if (!dirty) return;
      const clear = () => {
        if (this.dirty === dirty) {
          this.dirty = undefined;
          if (this.store.readStore(pending) === JSON.stringify(dirty)) this.store.writeStore(pending, '');
        }
      };
      try {
        await this.post('save', { path: dirty.path }, dirty);
        this.error = '';
        clear();
      } catch (e) {
        if (['stale','expired','missing'].includes((e as Error).message)) clear();
        this.message(e);
      }
    });
    return this.chain;
  }
  private async task<T>(fn: () => Promise<T>) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    this.revision++;
    try {
      await this.save();
      if (this.dirty) return;
      this.error = '';
      return await fn();
    } catch (e) { this.message(e); }
    finally { this.busy = false; this.revision++; }
  }
  // Voting and reading summaries do not join the tournament or block play.
  async opinion(level: number, vote?: Vote) {
    const reply = await this.post('difficulty', { level, vote });
    if (reply.difficulty?.level !== level) throw Error('network');
    return reply.difficulty;
  }
  refresh(page = 0) { return this.task(() => this.post('status', { page })); }
  enter() {
    return this.task(async () => {
      const entry = (await this.post('join')).entry;
      if (!entry || entry.cleared >= ROUNDS || (entry.failed && entry.used)) return;
      this.run = { ...entry, path: [...entry.path] };
      return this.run;
    });
  }
  leave() {
    void this.save();
    this.run = undefined;
    this.choice = undefined;
  }
  begin(choice: Rescue) {
    return this.task(async () => {
      if (!this.run || this.used) return;
      return (await this.post('ad', { choice }, this.run)).ticket;
    });
  }
  claim(choice: Rescue, ticket: string) {
    return this.task(async () => {
      if (!this.run || this.used) return;
      const entry = (await this.post('claim', { choice, ticket }, this.run)).entry;
      if (entry) this.run = { ...entry, path: [...entry.path] };
      return entry;
    });
  }
}

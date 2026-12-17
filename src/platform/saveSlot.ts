import type { Platform } from './index';

type Store = Pick<Platform, 'readStore' | 'writeStore'>;

// The platform adapters swallow storage errors. Verify the actual bytes, and
// keep a second copy so a damaged JSON string needn't erase the whole game.
export class SaveSlot {
  notice = '';
  private previous: string | null = null;
  private backup: string;

  constructor(private store: Store, private key: string) {
    this.backup = key + '_backup';
  }

  load<T extends { progress: object }>(): T | undefined {
    this.previous = this.store.readStore(this.key);
    for (const key of [this.key, this.backup]) {
      const raw = key === this.key ? this.previous : this.store.readStore(key);
      if (!raw) continue;
      try {
        const save = JSON.parse(raw);
        if (save?.progress && typeof save.progress === 'object' && !Array.isArray(save.progress)) {
          if (key === this.backup) this.notice = '已从本机备份恢复进度';
          return save;
        }
      } catch {
        // Try the other copy before starting a fresh board.
      }
      this.notice = '本机存档读取失败';
    }
  }

  isCurrent() {
    return this.store.readStore(this.key) === this.previous;
  }

  save(data: object) {
    const raw = JSON.stringify(data);
    const current = this.store.readStore(this.key);
    if (current !== this.previous && current !== raw) {
      // A second game in another tab progressed while this one was paused.
      this.notice = '其他窗口已更新进度，请刷新后再玩';
      return;
    }
    if (raw === this.previous && !this.notice) return;
    this.store.writeStore(this.key, raw);
    if (this.store.readStore(this.key) !== raw) {
      this.notice = '本机未能保存进度，请检查存储空间';
      return;
    }
    this.notice = '';
    this.previous = raw;
    this.store.writeStore(this.backup, raw);
  }
}

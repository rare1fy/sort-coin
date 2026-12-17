export type PlayVideo = () => Promise<'completed' | 'cancelled' | 'error'>;

export const PROMO_SECONDS = 6;

/** The result belongs to one requested action. It never becomes saved credit. */
export class PlayOffer {
  phase: 'idle' | 'confirm' | 'video' | 'promo' | 'error' | 'cancelled' = 'idle';
  elapsed = 0;
  private done?: (watched: boolean) => void;
  constructor(private readonly playVideo: PlayVideo | null, readonly configured: boolean) {}

  request(done: (watched: boolean) => void) {
    if (this.done) return;
    this.elapsed = 0;
    this.phase = 'confirm';
    this.done = done;
  }

  cancel() {
    if (this.phase !== 'video') this.finish(false);
  }

  private finish(watched: boolean) {
    const done = this.done;
    this.done = undefined;
    this.phase = 'idle';
    done?.(watched);
  }

  async watch() {
    if (!this.done || this.phase === 'video' || this.phase === 'promo') return;
    if (!this.configured) {
      this.phase = 'promo';
      return;
    }
    this.phase = 'video';
    const result = await this.playVideo?.().catch(() => 'error');
    if (result === 'completed') this.finish(true);
    else this.phase = result === 'cancelled' ? 'cancelled' : 'error';
  }

  // Called only by foreground frames. Ignore stalls and time spent outside the game.
  tick(dt: number) {
    if (this.phase !== 'promo') return;
    this.elapsed += Math.min(0.15, Math.max(0, dt));
    if (this.elapsed >= PROMO_SECONDS) this.finish(true);
  }
}

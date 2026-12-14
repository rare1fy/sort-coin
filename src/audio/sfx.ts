// 《萌趣筹码牌桌 · Cute VIP Casino Coin Sort》 Pure Tactile ASMR Audio Engine (Stable Audio 3 Medium + SAME-L).
// Plays 31 curated 44.1kHz pure-ASMR MP3 samples generated on Colab GPU via Stable Audio 3 Medium (1.4B FP16 DiT) + SAME-L (1.7B FP16),
// 100% physical tactile foley (ceramic chips, glass beads, cork/bubble pops, wooden latches, ice shatter — ZERO musical chords or cheesy chimes!),
// decoded inline from Base64 with zero network calls (100% Web single-file & WeChat Mini-Game safe).

import { SFX_BASE64 } from '../assets/sfxData';
import { G } from '../platform/index';

function decodeBase64ToArrayBuffer(b64: string): ArrayBuffer {
  if (typeof wx !== 'undefined' && wx.base64ToArrayBuffer) return wx.base64ToArrayBuffer(b64);
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export class MintAudio {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly variantsByPrefix = new Map<string, string[]>();
  private readonly lastPicked = new Map<string, number>();
  private readonly voices = new Set<AudioScheduledSourceNode>();
  private lastFidget = -1;
  private readonly fidgetReady = { coin: 0, wood: 0, lid: 0, felt: 0 };
  private decodingStarted = false;
  private visible = true;
  private interrupted = false;
  private _muted = false;

  constructor() {
    if (typeof wx !== 'undefined') {
      wx.onAudioInterruptionBegin?.(() => { this.interrupted = true; this.stopVoices(); });
      wx.onAudioInterruptionEnd?.(() => { this.interrupted = false; });
    }
    for (const key of Object.keys(SFX_BASE64)) {
      const m = key.match(/^(.+)_\d+$/);
      if (m) {
        const prefix = m[1];
        const arr = this.variantsByPrefix.get(prefix) ?? [];
        arr.push(key);
        this.variantsByPrefix.set(prefix, arr);
      }
    }
  }

  get muted(): boolean {
    return this._muted;
  }

  set muted(val: boolean) {
    this._muted = val;
    if (val) this.stopVoices();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) this.stopVoices();
  }

  private stopVoices(): void {
    for (const source of this.voices) {
      try { source.stop(); } catch { /* already ended */ }
    }
    this.voices.clear();
  }

  // Count scheduled sounds as well. Some mini-game hosts omit onended.
  private startVoice(source: AudioScheduledSourceNode, when: number): void {
    if (this.voices.size >= 24) {
      const oldest = this.voices.values().next().value;
      if (oldest) {
        this.voices.delete(oldest);
        try { oldest.stop(); } catch { /* already ended */ }
      }
    }
    source.onended = () => this.voices.delete(source);
    source.start(when);
    this.voices.add(source);
  }

  private ensureContext(): AudioContext | null {
    if (this._muted || !this.visible || this.interrupted) return null;
    if (!this.ctx) {
      try {
        const Ctor = G.AudioContext || G.webkitAudioContext;
        const ctx: AudioContext = typeof wx !== 'undefined' && wx.createWebAudioContext
          ? wx.createWebAudioContext() : new Ctor();
        const bus = ctx.createGain();
        let output: AudioNode = ctx.destination;
        try {
          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -14;
          comp.knee.value = 12;
          comp.ratio.value = 4;
          comp.attack.value = 0.004;
          comp.release.value = 0.16;
          comp.connect(output);
          output = comp;
        } catch { /* A compressor is optional on mobile hosts. */ }
        bus.gain.value = output === ctx.destination ? 0.52 : 0.77;
        bus.connect(output);
        this.sfxBus = bus;
        this.ctx = ctx;
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      try { this.ctx.resume?.()?.catch?.(() => {}); } catch { return null; }
    }
    if (!this.decodingStarted) {
      this.decodingStarted = true;
      this.decodeAllSamples(this.ctx);
    }
    return this.ctx;
  }

  // Leave the first touch free for pickup and start with the menu and coin cues.
  private decodeAllSamples(ctx: AudioContext): void {
    const queue = Object.keys(SFX_BASE64).sort((a, b) =>
      Number(b.startsWith('ui_click')) - Number(a.startsWith('ui_click')));
    let cursor = 0;
    const batch = () => {
      if (!this.visible || this._muted || this.interrupted) {
        this.decodingStarted = false;
        return;
      }
      for (let i = 0; i < 3 && cursor < queue.length; i++) {
        const name = queue[cursor++];
        if (this.buffers.has(name)) continue;
        const receive = (buf: AudioBuffer) => { if (buf) this.buffers.set(name, buf); };
        try {
          const data = decodeBase64ToArrayBuffer(SFX_BASE64[name]);
          const result = ctx.decodeAudioData(data, receive, () => {});
          result?.then?.(receive, () => {});
        } catch { /* Hosts with no MP3 decoder can still play the synth cue. */ }
      }
      if (cursor < queue.length) setTimeout(batch, 16);
    };
    setTimeout(batch, 0);
  }

  unlock(): void {
    this.ensureContext();
  }

  /** Plays a specific named buffer key (used when an ascending melody must stay pitch-locked to one root take). */
  private playBufferKey(key: string, gain = 0.85, rate = 1.0, delay = 0, jitter = 0.015): boolean {
    if (this._muted) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return false;

    const buf = this.buffers.get(key);
    if (!buf) return false;

    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      if (src.playbackRate) {
        src.playbackRate.value = Math.max(0.55, Math.min(2, rate * (1 + (Math.random() * 2 - 1) * jitter)));
      }
      const g = ctx.createGain();
      g.gain.value = Math.max(0.05, gain * (1 + (Math.random() * 2 - 1) * jitter * 0.45));
      src.connect(g);
      g.connect(this.sfxBus);
      this.startVoice(src, ctx.currentTime + delay);
      return true;
    } catch {
      return false;
    }
  }

  /** Plays a randomized non-repeating take from a Stable Audio 3 cue group with subtle pitch/gain variation. */
  private playSample(prefix: string, gain = 0.85, rate = 1.0, delay = 0, jitter = 0.045): boolean {
    if (this._muted) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return false;

    const list = this.variantsByPrefix.get(prefix);
    let key = prefix;
    if (list && list.length > 0) {
      let idx = Math.floor(Math.random() * list.length);
      if (list.length > 1 && this.lastPicked.get(prefix) === idx) {
        idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
      }
      this.lastPicked.set(prefix, idx);
      key = list[idx];
    }

    return this.playBufferKey(key, gain, rate, delay, jitter);
  }

  private fallbackTone(freq: number, gain: number, dur: number, delay = 0, type: OscillatorType = 'triangle'): void {
    if (this._muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    try {
      const t = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(this.sfxBus);
      this.startVoice(osc, t);
      osc.stop(t + dur + 0.02);
    } catch { /* Audio capability must never block a touch. */ }
  }

  /** Crisp close-mic ceramic poker-chip lift on slot select */
  playSelect(count = 1): void {
    const n = Math.min(3, Math.max(1, count));
    for (let i = 0; i < n; i++) {
      const rate = 0.97 + i * 0.065;
      if (!this.playSample('coin_select', 0.62 - i * 0.10, rate, i * 0.024, 0.035)) {
        this.fallbackTone(1450 * rate, 0.09, 0.07, i * 0.024, 'sine');
      }
    }
  }

  /** Soft settled coin tap back into groove on deselect */
  playDeselect(): void {
    if (!this.playSample('coin_select', 0.44, 0.84, 0, 0.025)) {
      this.fallbackTone(960, 0.07, 0.06, 0, 'sine');
    }
  }

  /** Tactile escalating poker-coin landing ripple inside tray slots (balanced headroom -> ZERO clipping!) */
  playMove(count: number): void {
    const n = Math.min(7, Math.max(1, count));
    for (let i = 0; i < n; i++) {
      const rate = 0.93 + i * 0.052;
      const delay = i * 0.032; // synced with silky flying coin touchdown!
      const g = Math.max(0.32, 0.58 - i * 0.035);
      if (!this.playSample('coin_land', g, rate, delay, 0.035)) {
        this.fallbackTone(1180 * rate, 0.10, 0.08, delay, 'sine');
      }
    }
  }

  /** Chunky mechanical plunger thock when pressing down the physical 2.5D "发币" button */
  playDealPress(): void {
    if (!this.playSample('deal_press', 0.78, 1.0, 0, 0.03)) {
      this.fallbackTone(240, 0.12, 0.09, 0, 'triangle');
    }
  }

  /** Rapid casino dispenser cascade across dealt slots */
  playDeal(slotCount: number): void {
    const playedCascade = this.playSample('deal_cascade', 0.68, 0.98 + Math.min(0.12, slotCount * 0.018), 0.02, 0.025);
    const n = Math.min(5, Math.max(2, Math.ceil(slotCount * 0.7)));
    for (let i = 0; i < n; i++) {
      const rate = 0.95 + i * 0.048;
      if (!this.playSample('coin_land', playedCascade ? 0.36 : 0.56, rate, 0.28 + i * 0.032, 0.035)) {
        this.fallbackTone(1100 * rate, 0.08, 0.07, 0.17 + i * 0.042, 'sine');
      }
    }
  }

  /**
   * 4-Phase Pure-ASMR Wave-Ripple Merge Choreography (ZERO musical chords / chimes!):
   * - 0.00..0.19s: 10 silky crisp ceramic-domino/glass-bead `wave_tick` snaps (19ms apart) rising smoothly in brightness (`0.84 -> 1.24`),
   *   locked to one tactile take per wave for a buttery rapid tile-riffle feel.
   * - 0.39s: Juicy hollow cork/bubble POP + glossy mahjong ceramic snap (`coin_merge_pop`),
   *   followed +40ms by airy crisp glass-bead & porcelain scatter shimmer (`coin_merge`).
   */
  playMerge(tier: number, isNewTier = false, startDelay = 0): void {
    const tierShift = Math.min(1.12, 0.96 + ((tier - 1) % 8) * 0.022);
    // Lock one tactile wave_tick take for all 10 coins in this sweep so the rapid riffle feels unified and crisp.
    const waveList = this.variantsByPrefix.get('wave_tick');
    let waveKey = 'wave_tick_1';
    if (waveList && waveList.length > 0) {
      let idx = Math.floor(Math.random() * waveList.length);
      if (waveList.length > 1 && this.lastPicked.get('wave_tick') === idx) {
        idx = (idx + 1) % waveList.length;
      }
      this.lastPicked.set('wave_tick', idx);
      waveKey = waveList[idx];
    }

    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const delay = startDelay + i * 0.019;
      // Smooth non-musical tactile pitch glide (0.84 -> 1.24) like brushing fingers across 10 glossy ceramic tiles
      const rate = Math.min(1.55, (0.84 + t * 0.40) * tierShift);
      const gain = 0.28 + t * 0.24;
      if (!this.playBufferKey(waveKey, gain, rate, delay, 0.012)) {
        this.fallbackTone(1100 * rate, 0.04, 0.025, delay, 'triangle');
      }
    }

    // Phase 3 Starburst apex (startDelay + 0.39s): Juicy ASMR bubble-cork POP + mahjong ceramic snap!
    const popOk = this.playSample(
      'coin_merge_pop',
      isNewTier ? 0.94 : 0.84,
      Math.min(1.14, 0.98 + ((tier - 1) % 6) * 0.024),
      startDelay + 0.39,
      0.025,
    );
    // +40ms airy crisp glass-bead & ceramic scatter shimmer tail
    const sparkleOk = this.playSample(
      'coin_merge',
      isNewTier ? 0.54 : 0.42,
      Math.min(1.15, tierShift),
      startDelay + 0.43,
      0.03,
    );
    // Extra crisp tactile poker-chip cascade sparkle when unlocking a brand-new highest coin tier
    if (isNewTier) {
      this.playSample('deal_cascade', 0.30, 1.22, startDelay + 0.47, 0.025);
    }
    if (!popOk && !sparkleOk) {
      this.fallbackTone(420, 0.09, 0.045, startDelay + 0.39, 'triangle');
    }
  }

  /** Crisp low double-tap on invalid tap/move (stays 100% cohesive with SA3 tactile wood/acrylic timbre) */
  playError(): void {
    const ok = this.playSample('ui_click', 0.56, 0.72, 0, 0.02);
    if (ok) {
      this.playSample('ui_click', 0.46, 0.58, 0.055, 0.02);
    } else {
      this.fallbackTone(190, 0.12, 0.09, 0, 'triangle');
      this.fallbackTone(155, 0.11, 0.10, 0.05, 'triangle');
    }
  }

  /** Special mechanic break sounds (SA3 ice shatter, gavel/wood crack, padlock/cage) */
  playMechanicBreak(kind: 'ice' | 'box' | 'rope' | 'cage' | 'curtain' | 'trunk' | 'puzzle' | 'tag'): void {
    if (kind === 'ice') {
      if (!this.playSample('ice_break', 0.95, 1.0, 0, 0.05)) {
        this.fallbackTone(2400, 0.12, 0.12, 0, 'sine');
      }
    } else if (kind === 'box' || kind === 'trunk') {
      if (!this.playSample('hammer_smash', 0.84, 1.08, 0, 0.04)) {
        this.fallbackTone(240, 0.15, 0.10, 0, 'triangle');
      }
    } else if (kind === 'curtain') {
      if (!this.playSample('curtain_open', 0.78, 1.0, 0, 0.04)) {
        this.playSample('slot_unlock', 0.70, 1.12, 0, 0.04);
      }
    } else if (kind === 'cage' || kind === 'tag') {
      if (!this.playSample('slot_unlock', 0.74, 1.12, 0, 0.04)) {
        this.fallbackTone(880, 0.12, 0.22, 0, 'sine');
      }
    } else {
      if (!this.playSample('coin_select', 0.85, 1.15, 0, 0.05)) {
        this.fallbackTone(660, 0.12, 0.18, 0, 'triangle');
      }
    }
  }

  /** Tailored booster activation sounds */
  playBooster(kind: 'shuffle' | 'hammer' | 'freemove' | 'reverse' | 'undo' | 'rent'): void {
    if (kind === 'hammer') {
      // Timed right on the downward gavel smash impact (0.14s)!
      if (!this.playSample('hammer_smash', 1.0, 1.0, 0.17, 0.04)) {
        this.fallbackTone(140, 0.22, 0.16, 0.17, 'triangle');
      }
    } else if (kind === 'shuffle') {
      if (!this.playSample('deal_cascade', 0.92, 1.12, 0, 0.04)) {
        this.fallbackTone(880, 0.14, 0.15, 0, 'sine');
      }
    } else if (kind === 'rent') {
      this.playSlotUnlock();
    } else if (kind === 'reverse') {
      this.playSample('coin_select', 0.78, 1.15, 0, 0.03);
      this.playSample('coin_land', 0.80, 0.95, 0.09, 0.03);
    } else if (kind === 'undo') {
      this.playSample('coin_select', 0.72, 0.86, 0, 0.03);
    } else {
      this.playSample('ui_click', 0.85, 1.12, 0, 0.04);
    }
  }

  /** Crisp tactile brass padlock snap + oiled maple wood shutter slide open (ZERO chime!) */
  playSlotUnlock(): void {
    if (!this.playSample('slot_unlock', 0.95, 1.0, 0, 0.03)) {
      this.fallbackTone(720, 0.06, 0.035, 0, 'triangle');
    }
  }

  /** Contacts on the lobby display. Move events can be faster than a display frame. */
  playFidget(kind: 'coin' | 'wood' | 'lid' | 'felt', tone: number, strength: number): void {
    if (!Number.isFinite(strength) || strength < 0.055 || !Number.isFinite(tone)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastFidget < 0.037 || now < this.fidgetReady[kind]) return;
    const energy = Math.sqrt(Math.min(1, strength));
    const edge = Math.abs(Math.trunc(tone)) % 7;
    const soft = kind === 'felt';
    const coin = kind === 'coin';
    const lid = kind === 'lid';
    this.lastFidget = now;
    this.fidgetReady[kind] = now + (coin ? 0.058 : lid ? 0.167 : soft ? 0.128 : 0.09);
    const cue = coin ? 'coin_land' : lid ? 'slot_unlock' : soft ? 'wave_tick' : 'deal_press';
    const gain = (coin ? 0.51 : lid ? 0.47 : soft ? 0.14 : 0.35) * energy;
    const rate = (coin ? 0.93 : lid ? 0.81 : soft ? 0.67 : 0.74) + 0.026 * edge + energy * 0.065;
    if (!this.playSample(cue, gain, rate, 0, 0.026))
      this.fallbackTone((coin ? 910 : lid ? 470 : soft ? 178 : 280) * rate, gain * 0.16, 0.065, 0, 'sine');
  }

  /** Cork pop and coin cascade, then a light chip landing as the medal settles. */
  playVictory(): void {
    if (this.playSample('stage_win', 0.95, 1.0, 0.03, 0.02)) {
      this.playSample('coin_land', 0.38, 1.13, 0.29, 0.015);
    } else {
      this.fallbackTone(560, 0.08, 0.04, 0.03, 'triangle');
      this.fallbackTone(840, 0.055, 0.12, 0.17, 'sine');
      this.fallbackTone(1120, 0.05, 0.22, 0.29, 'sine');
    }
  }

  /** Crisp dry ivory-chip UI click */
  playButton(): void {
    if (!this.playSample('ui_click', 0.82, 1.02, 0, 0.045)) {
      this.fallbackTone(1320, 0.08, 0.045, 0, 'sine');
    }
  }
}

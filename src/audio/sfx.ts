// Dry close-mic transients, recorded tails and an independently controllable room.
import { Ambience, crossfade, whenAudioIdle } from './ambience';
import { isRoom, isScene, isVolume, sceneIds, type AmbienceScene, type Scene, type RoomStatus, type RoomVolume } from './scenes';
import { makeFoley, makePraise, type FoleyKind } from './foley';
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

export type { Scene } from './scenes';
// Dry clip, minimum separation in seconds, gain, pitch, recording fallback.
const contacts = {
  drop: ['edge', 0.008, 0.68, 1.04, 'coin_land'],
  coin: ['tap', 0.05, 0.83, 1, 'coin_land'],
  rim: ['edge', 0.011, 0.48, 0.89, 'wave_tick'],
  rub: ['rub', 0.084, 0.40, 1, 'coin_select'],
  settle: ['seat', 0.012, 0.73, 0.95, 'coin_land'],
  tooth: ['edge', 0.009, 0.61, 1.03, 'wave_tick'],
  whirr: ['spin', 0.024, 0.39, 1, 'coin_select'],
  groove: ['groove', 0.015, 0.59, 1, 'coin_select'],
  impact: ['tap', 0.064, 0.87, 1.02, 'coin_land'],
  wood: ['frame', 0.073, 0.69, 0.92, 'deal_press'],
  brass: ['corner', 0.067, 0.74, 1, 'coin_land'],
  latch: ['catch', 0.106, 0.83, 1.12, 'slot_unlock'],
  lid: ['catch', 0.122, 0.73, 0.98, 'slot_unlock'],
  felt: ['felt', 0.068, 0.56, 0.96, 'wave_tick'],
} satisfies Record<string, [FoleyKind, number, number, number, string]>;
export type TouchKind = keyof typeof contacts;
export interface SoundPreferences {
  muted: boolean;
  effects?: boolean;
  scene?: Scene;
  roomVolume?: RoomVolume;
  lastScene?: AmbienceScene;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const slotPan = (slot: number) => (slot % 5 - 2) * 0.4;
const warmOrder: FoleyKind[] = ['edge', 'tap', 'seat', 'riffle', 'rub', 'catch', 'felt',
  'spin', 'groove', 'frame', 'corner'];
type VoiceRoute = { volume: GainNode; side?: StereoPannerNode; onset: number; level: number };

// A first touch can precede both MP3 decode and the first idle callback.
// A tiny broadband tick or brush keeps that touch audible without running
// the full resonator bank on the pointer or camera callback.
function attack(ctx: AudioContext, soft: boolean) {
  const b = ctx.createBuffer(1, 1080, 24000);
  const pcm = b.getChannelData(0);
  let seed = 17, noise = 0, env = 1, upper = 0.29, lower = 0.26;
  for (let i = 0; i < pcm.length; i++) {
    seed = Math.imul(1664525, seed) + 1013904223 | 0;
    noise += ((seed / 2147483648) - noise) * (soft ? 0.28 : 0.79);
    const t = i / pcm.length;
    if (soft) {
      const ring = 0.16 * Math.sin(0.31 * i) + 0.10 * Math.sin(0.48 * i);
      pcm[i] = (0.24 * noise + ring) * 2 * t * (1 - t);
    } else {
      pcm[i] = (upper * Math.sin(1.46 * i) + lower * Math.sin(0.92 * i) + noise * env * 0.46) * (1 - t);
      upper *= 0.995;
      lower *= 0.988;
      env *= 0.965;
    }
  }
  return b;
}

export class MintAudio {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly variantsByPrefix = new Map<string, string[]>();
  private readonly lastPicked = new Map<string, number>();
  private readonly voices = new Map<AudioScheduledSourceNode, VoiceRoute | undefined>();
  private readonly centered: VoiceRoute[] = [];
  private readonly spatial: VoiceRoute[] = [];
  private readonly fidgetReady: Partial<Record<TouchKind, number>> = {};
  private lastFidget = -1;
  private lastCatch = -1;
  private lastUnlock = -1;
  private lastBrush = -1;
  private lastTarget = -1;
  private lastDuck = -1;
  private readonly rooms = new Map<AmbienceScene, Ambience>();
  private roomBus: GainNode | null = null;
  private activeRoom: Scene = 'off';
  private playingRoom?: Ambience;
  private lastScene: AmbienceScene = 'rain';
  private level: RoomVolume = 2;
  private status: RoomStatus = 'ready';
  get roomStatus(): RoomStatus {
    if (this.unlocked && this.visible && !this.interrupted && this.scene !== 'off' && !this.ctx) return 'unavailable';
    return this.status;
  }
  get roomVolume() { return this.level; }
  private get roomGain() { return this.level === 1 ? 0.39 : this.level === 3 ? 1.17 : 0.76; }
  private effectsOn = true;
  private selectedRoom: Scene = 'rain';
  private unlocked = false;
  private decodingStarted = false;
  private transitioning = false;
  private cancelWarm?: () => void;
  private warmIndex = 0;
  private visible = true;
  private interrupted = false;
  private _muted = false;

  constructor() {
    if (typeof wx !== 'undefined') {
      wx.onAudioInterruptionBegin?.(() => { this.interrupted = true; this.syncMix(); });
      wx.onAudioInterruptionEnd?.(() => { this.interrupted = false; this.syncMix(); });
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

  get muted() { return this._muted; }
  set muted(val: boolean) {
    this._muted = val;
    this.syncMix();
  }
  get effects() { return !this._muted && this.effectsOn; }
  get scene(): Scene { return this._muted ? 'off' : this.selectedRoom; }
  get preferences() {
    return { muted: this._muted, effects: this.effectsOn, scene: this.selectedRoom,
      roomVolume: this.level, lastScene: this.lastScene };
  }

  // Draw once on launch. Restoring a GM profile or resuming a hidden page
  // should always bring back the exact mix the player was listening to.
  startSession(saved?: SoundPreferences, random = Math.random) {
    if (saved?.muted === true || saved?.scene === 'off') return this.restore(saved);
    const choices = sceneIds.filter(id => id !== saved?.scene);
    const scene = choices[Math.floor(random() * choices.length)];
    this.restore({ ...saved, muted: false, scene });
  }

  restore(p: SoundPreferences) {
    this._muted = p.muted === true;
    this.effectsOn = p.effects !== false;
    this.selectedRoom = isScene(p.scene) ? p.scene : 'rain';
    this.lastScene = this.selectedRoom !== 'off' ? this.selectedRoom : isRoom(p.lastScene) ? p.lastScene : 'rain';
    this.setRoomLevel(isVolume(p.roomVolume) ? p.roomVolume : 2);
    if (!this.effectsOn && this.selectedRoom === 'off') {
      this.effectsOn = true;
      this._muted = true;
    }
    this.syncMix();
  }

  // The top speaker recalls the previous mix. Turning on just one layer in
  // settings while muted should never unexpectedly start the other one.
  toggleEffects() {
    if (this.effects && this.scene === 'off') this.muted = true;
    else this.restore({ ...this.preferences, muted: false, effects: !this.effects, scene: this.scene });
  }
  chooseScene(scene: Scene) {
    if (scene === 'off' && !this.effects) this.muted = true;
    else this.restore({ ...this.preferences, muted: false, effects: this.effects, scene });
  }

  chooseVolume(level: RoomVolume) {
    this.setRoomLevel(level);
    if (this.scene === 'off') this.chooseScene(this.lastScene);
  }

  private setRoomLevel(level: RoomVolume) {
    if (this.level === level) return;
    this.level = level;
    const g = this.roomBus?.gain;
    if (!g || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      g.cancelScheduledValues(now);
      g.setTargetAtTime(this.roomGain, now, 0.045);
    } catch { g.value = this.roomGain; }
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.syncMix();
  }

  // Keep hot buffers playing during the transition, but leave construction
  // of any missing samples for a later frame.
  setTransitioning(on: boolean) {
    if (on === this.transitioning) return;
    this.transitioning = on;
    this.syncMix();
  }

  private syncMix() {
    const audible = this.visible && !this.interrupted && !this._muted;
    if (!audible || !this.effectsOn) this.stopVoices();
    if (!audible || !this.effectsOn || this.transitioning) {
      this.cancelWarm?.();
      this.cancelWarm = undefined;
    }
    const ctx = audible && this.unlocked ? this.context() : null;
    if (ctx && this.effectsOn && !this.transitioning) this.warmNext();
    const next = ctx ? this.scene : 'off';
    // Avoid making the first three metallic attacks and the room on the
    // same frame. Loops already playing never pause during a camera move.
    const deferRoom = this.transitioning || (!!this.cancelWarm && this.warmIndex < 3);
    if (next !== 'off') this.rooms.get(next)?.setPreparingPaused(deferRoom);
    if (next === this.activeRoom && this.status !== 'unavailable') return;
    // Abandon a half-built preview immediately. Let the audible one play
    // until its replacement actually starts, including on a slow host.
    for (const room of this.rooms.values()) {
      if (room !== this.playingRoom || next === 'off') room.setActive(false);
    }
    this.activeRoom = next;
    if (next === 'off' || !ctx) {
      this.playingRoom = undefined;
      this.status = 'ready';
      return;
    }
    const ready = (ok: boolean) => {
      if (next !== this.activeRoom) return;
      const current = ok ? this.rooms.get(next) : undefined;
      if (this.playingRoom !== current) this.playingRoom?.setActive(false, crossfade);
      this.playingRoom = current;
      this.status = current ? 'ready' : 'unavailable';
      if (!ok) this.rooms.delete(next);
    };
    try {
      if (!ctx.createBuffer) return ready(false);
      if (!this.roomBus) {
        this.roomBus = ctx.createGain();
        this.roomBus.gain.value = this.roomGain;
        this.roomBus.connect(ctx.destination);
      }
      let room = this.rooms.get(next);
      if (!room) {
        // Keep at most two decoded rooms, about 5.7 MiB total.
        for (const [id, old] of this.rooms) {
          if (this.rooms.size < 2) break;
          if (old !== this.playingRoom) this.rooms.delete(id);
        }
        room = new Ambience(ctx, this.roomBus, next, ready);
        this.rooms.set(next, room);
      }
      this.status = room === this.playingRoom ? 'ready' : 'loading';
      room.setPreparingPaused(deferRoom);
      room.setActive(true);
    } catch { ready(false); }
  }

  private warmNext() {
    const ctx = this.ctx;
    if (!ctx?.createBuffer || this.cancelWarm || this.warmIndex >= warmOrder.length * 3) return;
    this.cancelWarm = whenAudioIdle(() => {
      this.cancelWarm = undefined;
      const kind = warmOrder[this.warmIndex % warmOrder.length];
      const variant = Math.floor(this.warmIndex++ / warmOrder.length);
      try { this.buffers.set(kind + variant, makeFoley(ctx, kind, variant)); }
      catch { this.warmIndex = warmOrder.length * 3; }
      if (this.warmIndex >= 3 && this.activeRoom !== 'off') this.rooms.get(this.activeRoom)?.setPreparingPaused(false);
      this.warmNext();
    }, 16);
  }

  private duckRoom() {
    const gain = this.roomBus?.gain;
    if (!gain || !this.ctx || this.activeRoom === 'off') return;
    const now = this.ctx.currentTime;
    if (now - this.lastDuck < 0.11) return;
    this.lastDuck = now;
    try {
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(this.roomGain * 0.7, now, 0.029);
      gain.setTargetAtTime(this.roomGain, now + 0.24, 0.27);
    } catch { /* Automation is optional. */ }
  }

  private stopVoices(): void {
    for (const source of this.voices.keys()) this.release(source, true);
    this.lastCatch = this.lastFidget = this.lastDuck = this.lastUnlock = -1;
    this.lastBrush = this.lastTarget = -1;
    for (const key of Object.keys(this.fidgetReady) as TouchKind[]) this.fidgetReady[key] = 0;
  }

  private release(source: AudioScheduledSourceNode, stop = false) {
    const route = this.voices.get(source);
    this.voices.delete(source);
    source.onended = null;
    if (stop) {
      try { source.stop(); } catch { /* already ended */ }
    }
    if (route) {
      try { source.disconnect?.(); } catch { /* optional on mobile */ }
      (route.side ? this.spatial : this.centered).push(route);
    }
  }

  // Count scheduled sounds as well. Some mini-game hosts omit onended.
  private startVoice(source: AudioScheduledSourceNode, when: number, offset?: number, route?: VoiceRoute): void {
    if (this.voices.size >= 24) {
      const oldest = this.voices.keys().next().value;
      if (oldest) this.release(oldest, true);
    }
    source.onended = () => this.release(source);
    this.voices.set(source, route);
    try {
      if (offset) (source as AudioBufferSourceNode).start(when, offset);
      else source.start(when);
    } catch (err) {
      this.release(source);
      throw err;
    }
  }

  private ensureContext(): AudioContext | null {
    return this.effectsOn ? this.context() : null;
  }

  private context(): AudioContext | null {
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
          // Leave 1.5 dB after browser make-up gain. The per-voice mix
          // below does the heavier reduction only during a burst.
          const trim = ctx.createGain();
          trim.gain.value = 0.84;
          comp.connect(trim);
          trim.connect(output);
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
    if (this.ctx.state === 'suspended' || String(this.ctx.state) === 'interrupted') {
      try { this.ctx.resume?.()?.catch?.(() => {}); } catch { return null; }
    }
    if (this.effectsOn && !this.transitioning && !this.decodingStarted) {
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
      if (!this.visible || !this.effects || this.interrupted || this.transitioning) {
        this.decodingStarted = false;
        return;
      }
      for (let i = 0; i < 3 && cursor < queue.length; i++) {
        const name = queue[cursor++];
        if (this.buffers.has(name)) continue;
        const receive = (buf: AudioBuffer) => {
          if (!buf || this.buffers.has(name)) return;
          this.buffers.set(name, buf);
          // The stored takes include variable room tone before impact. Trim
          // only the lead-in and keep a millisecond of pre-roll on the attack.
          if (!buf.getChannelData) return;
          const data = buf.getChannelData(0);
          const max = Math.min(data.length, buf.sampleRate * 0.28);
          let start = 0;
          while (start < max && Math.abs(data[start]) < 0.036) start++;
          if (start < max) this.offsets.set(name, Math.max(0, start / buf.sampleRate - 0.001));
        };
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
    this.unlocked = true;
    this.syncMix();
  }

  private readonly offsets = new Map<string, number>();

  // A frame can queue an entire roll, even in reverse order. Use playback
  // times and the requested levels of at most 24 voices. The extra 10 ms
  // window catches coincident strikes. The longer one softens rapid runs.
  private attackGain(when: number, gain: number): number {
    let overlap = 0;
    for (const voice of this.voices.values()) {
      if (!voice) continue;
      const dt = Math.abs(when - voice.onset);
      if (dt >= 0.075) continue;
      const weight = 1 - dt / 0.075 + Math.max(0, 1 - dt / 0.01);
      overlap += weight * voice.level * voice.level;
    }
    // Inverse square keeps even in-phase copies from summing indefinitely.
    return gain / (1 + 0.9 * overlap) ** 2;
  }

  private playBufferKey(key: string, gain = 0.85, rate = 1, delay = 0, jitter = 0.015, pan = 0): boolean {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      if (src.playbackRate) src.playbackRate.value = clamp(rate * (1 + (Math.random() * 2 - 1) * jitter), 0.55, 2);
      const stereo = pan !== 0 && typeof ctx.createStereoPanner === 'function';
      let route = (stereo ? this.spatial : this.centered).pop();
      if (!route) {
        const volume = ctx.createGain();
        const side = stereo ? ctx.createStereoPanner() : undefined;
        volume.connect(side ?? this.sfxBus);
        side?.connect(this.sfxBus);
        route = { volume, side, onset: 0, level: 0 };
      }
      if (route.side) route.side.pan.value = clamp(pan, -1, 1) * 0.58;
      route.onset = ctx.currentTime + delay;
      route.level = gain;
      route.volume.gain.value = this.attackGain(route.onset, gain) * (1 + (Math.random() * 2 - 1) * jitter * 0.45);
      src.connect(route.volume);
      this.startVoice(src, route.onset, this.offsets.get(key), route);
      return true;
    } catch {
      return false;
    }
  }

  private grain(kind: FoleyKind, gain: number, rate: number, pan: number, delay = 0): boolean {
    const ctx = this.ensureContext();
    if (!ctx?.createBuffer) return false;
    const previous = this.lastPicked.get(kind) ?? Math.floor(Math.random() * 3);
    const variant = (previous + 1 + Math.floor(Math.random() * 2)) % 3;
    this.lastPicked.set(kind, variant);
    let key = kind + variant;
    if (!this.buffers.has(key)) key = kind + 0;
    if (!this.buffers.has(key)) {
      const soft = kind === 'rub' || kind === 'felt' || kind === 'spin';
      key = soft ? 'brush' : 'tick';
      if (!this.buffers.has(key)) {
        try { this.buffers.set(key, attack(ctx, soft)); }
        catch { return false; }
      }
      if (kind === 'seat' || kind === 'catch' || kind === 'frame' || kind === 'groove') rate *= 0.73;
    }
    return this.playBufferKey(key, gain, rate, delay, 0.034, pan);
  }

  /** Plays a randomized non-repeating take from a Stable Audio 3 cue group with subtle pitch/gain variation. */
  private playSample(prefix: string, gain = 0.85, rate = 1.0, delay = 0, jitter = 0.045, pan = 0): boolean {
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

    return this.playBufferKey(key, gain, rate, delay, jitter, pan);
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

  // A small breakaway click leads the roll. Each following edge separates
  // more quietly as the player's fingers close around the stack.
  playSelect(count = 1, slot = 2, tier = 1): void {
    if (!this.ensureContext()) return;
    this.duckRoom();
    const pan = slotPan(slot);
    const n = clamp(count, 1, 10);
    const pitch = 1.045 - (tier % 7) * 0.018;
    let delay = 0;
    for (let i = 0; i < n; i++) {
      const rate = pitch + 0.018 * i;
      const gain = i ? 0.4 / Math.sqrt(i + 1) : 0.69;
      if (!this.grain(i === 0 ? 'tap' : 'edge', gain, rate, pan, delay) &&
          !this.playSample('coin_select', gain, rate, delay, 0.035, pan)) {
        this.fallbackTone(1450 * rate, gain * 0.12, 0.055, delay, 'sine');
      }
      delay += 0.016 - 0.006 * i / n;
    }
    if (n > 2) this.grain('rub', 0.36, 1.02, pan, 0.008);
  }

  playDeselect(slot = 2): void {
    if (!this.grain('seat', 0.46, 0.87, slotPan(slot)) &&
        !this.playSample('coin_select', 0.44, 0.84, 0, 0.025, slotPan(slot)))
      this.fallbackTone(960, 0.07, 0.06, 0, 'sine');
  }

  // Called once per *actual* landing, including partial pours and returns.
  // The empty groove sounds woody. Subsequent coins hit a metal edge first.
  playMove(tier: number, slot = 2, depth = 0, kind: 'move' | 'deal' | 'return' = 'move', delay = 0): void {
    if (!this.ensureContext()) return;
    this.duckRoom();
    const pan = slotPan(slot);
    const rate = 0.98 + depth * 0.019 - (tier % 7) * 0.015;
    const gain = kind === 'return' ? 0.31 : kind === 'deal' ? 0.51 : 0.69;
    if (!this.grain(depth ? 'tap' : 'seat', gain, rate, pan, delay) &&
        !this.playSample('coin_land', gain, rate, delay, 0.036, pan)) {
      this.fallbackTone(1180 * rate, gain * 0.12, 0.08, delay, 'sine');
    }
    if (kind !== 'return' && depth) {
      this.grain('seat', gain * 0.37, rate * 0.88, pan, delay + 0.009);
    }
  }

  playRail(kind: 'brush' | 'target' | 'hinge' | 'close' | 'star', slot: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const pan = slotPan(slot);
    if (kind === 'brush') {
      // Movement is quiet between notches. Never queue sound behind the finger.
      if (ctx.currentTime - this.lastBrush < 0.12) return;
      this.lastBrush = ctx.currentTime;
      this.grain('rub', 0.18, 0.94 + (slot % 5) * 0.018, pan);
    } else if (kind === 'target') {
      this.lastBrush = ctx.currentTime;
      if (ctx.currentTime - this.lastTarget < 0.07) return;
      this.lastTarget = ctx.currentTime;
      this.grain('tap', 0.27, 1.04, pan);
    } else if (kind === 'star') {
      this.grain('riffle', 0.51, 1.06, pan, 0.1);
      this.grain('tap', 0.39, 1.27, pan, 0.169);
    } else if (kind === 'hinge') {
      this.grain('felt', 0.69, 0.77, pan);
    } else if (ctx.currentTime - this.lastCatch > 0.07) {
      this.lastCatch = ctx.currentTime;
      this.grain('catch', 0.59, 0.86, pan);
    }
  }

  /** Chunky mechanical plunger thock when pressing down the physical 2.5D "发币" button */
  playDealPress(): void {
    this.grain('catch', 0.51, 0.8, 0);
    if (!this.playSample('deal_press', 0.78, 1.0, 0, 0.03)) {
      this.fallbackTone(240, 0.12, 0.09, 0, 'triangle');
    }
  }

  // The feed mechanism starts here. The actual drops come from the view.
  playDeal(slotCount: number): void {
    this.duckRoom();
    this.grain('riffle', 0.6, 0.89, 0, 0.016);
    this.playSample('deal_cascade', 0.48, 0.98 + Math.min(0.12, slotCount * 0.018), 0.032, 0.025);
  }

  playMerge(tier: number, isNewTier = false, slot = 2): void {
    if (!this.ensureContext()) return;
    this.duckRoom();
    const pan = slotPan(slot);
    const tierShift = Math.min(1.12, 0.96 + ((tier - 1) % 8) * 0.022);
    // Each stamp lights at 19 ms intervals. Alternate a light edge and
    // a heavier contact, then give the collapse its own central impact.
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const delay = i * 0.019;
      const rate = (0.86 + t * 0.37) * tierShift;
      const gain = (0.26 + t * 0.22) * (i % 2 ? 1 : 0.84);
      if (!this.grain(i % 3 ? 'edge' : 'tap', gain, rate, pan, delay) &&
          !this.playSample('wave_tick', gain, rate, delay, 0.012, pan))
        this.fallbackTone(1100 * rate, 0.04, 0.025, delay, 'triangle');
    }
    this.grain('riffle', 0.4, 0.82, pan, 0.26);
    this.grain('seat', 0.58, 0.93, pan, 0.39);

    const pop = this.playSample('coin_merge_pop', isNewTier ? 0.76 : 0.67,
      0.98 + ((tier - 1) % 6) * 0.024, 0.39, 0.025, pan);
    const scatter = this.playSample('coin_merge', isNewTier ? 0.59 : 0.46, tierShift, 0.43, 0.03, pan * 0.5);
    if (isNewTier) this.playSample('deal_cascade', 0.26, 1.22, 0.47, 0.025);
    if (!pop && !scatter) this.grain('riffle', 0.58, 1.13, pan, 0.422);
  }

  /** Crisp low double-tap on invalid tap/move (stays 100% cohesive with SA3 tactile wood/acrylic timbre) */
  playPraise(slot: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.buffers.has('praise') && typeof ctx.createBuffer === 'function') {
      try { this.buffers.set('praise', makePraise(ctx)); }
      catch { /* Some hosts support oscillators only. */ }
    }
    if (!this.playBufferKey('praise', 0.31, 1, 0, 0, slotPan(slot) * 0.6)) {
      this.fallbackTone(784, 0.115, 0.15, 0, 'sine');
      this.fallbackTone(1175, 0.106, 0.18, 0.068, 'sine');
    }
  }

  playError(): void {
    const ok = this.playSample('ui_click', 0.56, 0.72, 0, 0.02);
    if (ok) {
      this.playSample('ui_click', 0.46, 0.58, 0.055, 0.02);
    } else {
      this.fallbackTone(190, 0.12, 0.09, 0, 'triangle');
      this.fallbackTone(155, 0.11, 0.10, 0.05, 'triangle');
    }
  }

  /** A hit that leaves the obstacle intact only makes a small material contact. */
  playMechanicHit(kind: 'ice' | 'box' | 'rope' | 'cage' | 'curtain' | 'trunk' | 'puzzle' | 'tag', broken: boolean): void {
    if (!broken) {
      const material = kind === 'ice' ? 'edge' : kind === 'curtain' ? 'felt' : 'frame';
      if (!this.grain(material, 0.42, 0.97, 0)) this.fallbackTone(440, 0.05, 0.045);
      return;
    }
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

  playSlotUnlock(slot = 2): void {
    // A streak reward and unlocking a slot can arrive on the same frame.
    const ctx = this.ensureContext();
    if (!ctx || ctx.currentTime - this.lastUnlock < 0.045) return;
    this.lastUnlock = ctx.currentTime;
    const pan = slotPan(slot);
    if (!this.playSample('slot_unlock', 0.77, 1, 0, 0.03, pan) &&
        !this.grain('catch', 0.78, 1.06, pan))
      this.fallbackTone(720, 0.06, 0.035, 0, 'triangle');
  }

  /** A slide crossing adjacent grooves emits edges even between frames.
   * Friction and settling have separate cooldowns from the initial attack. */
  playFidget(kind: TouchKind, tone: number, strength: number, pan = 0): void {
    if (!Number.isFinite(strength) || strength < 0.055 || !Number.isFinite(tone)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const primary = kind === 'coin' || kind === 'lid' || kind === 'wood' || kind === 'felt'
      || kind === 'brass' || kind === 'latch';
    // Spread coalesced edge crossings across at most 48 ms. Friction and
    // impacts never queue, so a stopped disc can't start spinning audibly.
    const delay = Math.max(0, (this.fidgetReady[kind] ?? 0) - now);
    if (primary && now - this.lastFidget < 0.034) return;
    if (delay > (primary || kind === 'rub' || kind === 'whirr' || kind === 'impact' ? 0 : 0.048)) return;
    if (primary) this.lastFidget = now;
    const energy = Math.sqrt(Math.min(1, strength));
    const rate = 0.89 + 0.026 * (Math.abs(Math.trunc(tone)) % 7) + energy * 0.067;
    const [voice, interval, gain, pitch, sample] = contacts[kind];
    this.fidgetReady[kind] = now + delay + interval;
    if (energy > 0.75 && kind !== 'tooth' && kind !== 'groove') this.duckRoom();
    const g = gain * energy * (1 - 6 * delay);
    // One contact per crossed rim, one short resonant stroke per brush.
    // Reserve multi-hit rolls for the feeder and the merge animation.
    const speed = rate * pitch * (kind === 'whirr' ? 0.61 + 0.77 * energy : 1);
    if (!this.grain(voice, g, speed, pan, delay) &&
        !this.playSample(sample, g * 0.86, speed, delay, 0.026, pan)) {
      const metal = kind === 'coin' || kind === 'rim' || kind === 'tooth' || kind === 'brass' || kind === 'impact';
      this.fallbackTone((metal ? 1040 : 295) * speed, g * 0.14, 0.046, delay, 'sine');
    }
    if (kind === 'impact') {
      // The neighbour seats against the case, then energy travels up the
      // stack. The softest returns run out before reaching the third rim.
      this.grain('seat', g * 0.53, rate * 0.91, pan, 0.010);
      this.grain('edge', g * 0.36, rate * 1.06, pan, 0.026);
      if (strength >= 0.68) this.grain('edge', g * 0.21, rate * 0.96, pan, 0.046);
    }
  }

  /** Cork pop and coin cascade, then a light chip landing as the medal settles. */
  playVictory(): void {
    this.duckRoom();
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
    if (!this.playSample('ui_click', 0.78, 1.02, 0, 0.045) && !this.grain('catch', 0.52, 1.21, 0)) {
      this.fallbackTone(1320, 0.08, 0.045, 0, 'sine');
    }
  }
}

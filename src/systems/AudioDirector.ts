import Phaser from 'phaser';
import {
  AUDIO_BALANCE_STORAGE_KEY,
  clamp01,
  effectiveMusicVolume,
  effectiveSfxVolume,
  normalizeBalance,
  type AudioBalanceConfig,
} from '../data/audioBalance';
import {
  audioAsset,
  audioGroupOf,
  shouldReverse,
  variedDetune,
  variedVolume,
} from '../data/audioManifest';
import { MusicStateMachine, musicKeyForState, musicStateForKey } from './MusicStateMachine';
import type { MusicState } from './MusicStateMachine';
import { saveStore } from '../platform/saveStore';

/**
 * Phaser's BaseSound type does not declare `volume`, but every concrete
 * implementation (WebAudio, HTML5 and the no-audio stub) does.
 */
type LevelledSound = Phaser.Sound.BaseSound & { volume: number; mute: boolean };
type ResumableSoundManager = Phaser.Sound.BaseSoundManager & {
  context?: AudioContext;
};

export type AudioBalanceListener = (balance: AudioBalanceConfig) => void;

export interface SfxOptions {
  loop?: boolean;
  rate?: number;
  detune?: number;
  /**
   * Attenuates the balanced level for THIS play only, 0..1. Not a way to set
   * a volume — the balance still decides how loud the sound is — but a way for
   * a cue that fires many copies at once (the cold open's twenty-bloodlet
   * drink) to keep their sum inside the level one of them was tuned at.
   */
  volumeScale?: number;
}

/** Short enough to feel like one gesture, long enough not to click. */
const CROSSFADE_MS = 300;

/** Menus keep the soundtrack present, but behind the player's attention. */
const MENU_MUSIC_DUCK = 0.2;

/** Cache key suffix for the in-memory reversed copy of a sound. */
const REVERSED_SUFFIX = '--reversed';

interface Fade {
  sound: LevelledSound;
  /**
   * Explicit, because a sound's volume can NOT be read back reliably: the
   * Web Audio getter reports the gain computed at the audio clock's current
   * time, so a value written moments ago still reads as the old one.
   */
  from: number;
  to: number;
  elapsedMs: number;
  durationMs: number;
  /** Fade-outs own the sound and destroy it when they land on zero. */
  destroyWhenDone: boolean;
}

/**
 * The game's single audio authority. It lives on the Phaser game (registry,
 * see installAudioDirector) rather than on a scene, because the music has to
 * survive every scene transition the game makes: menu -> cold open -> night,
 * night -> game over -> menu, and every restart in between.
 *
 * Everything it owns is keyed off one intended MusicState, so re-requesting
 * the track that is already playing is a no-op by construction. There is
 * never more than one music instance: switching hands the outgoing sound to a
 * fade that destroys it, and starting a track first kills any fade still
 * holding an older instance of the same key.
 *
 * Playing a key that was never loaded is a silent no-op, so the game stays
 * fully playable if audio fails to load.
 */
export class AudioDirector {
  static readonly REGISTRY_KEY = 'audio-director';

  private readonly sound: Phaser.Sound.BaseSoundManager;
  private readonly machine = new MusicStateMachine();
  private readonly fades: Fade[] = [];
  private balance: AudioBalanceConfig;
  private currentKey: string | null = null;
  private currentSound: LevelledSound | null = null;
  /** The level last written to currentSound — see Fade.from for why. */
  private currentLevel = 0;
  /** State to fall back to when the editor's music preview is stopped. */
  private previewRestore: MusicState | null = null;
  /** True while a menu or pause overlay owns the screen. */
  private menuMode = false;
  /** Pause overlays resume captured SFX; terminal/main menus discard them. */
  private resumeCapturedSfx = false;
  /** Only SFX active at the pause boundary are eligible to resume. */
  private readonly pausedSfx = new Set<LevelledSound>();
  /** Keys proven un-reversible on this backend; never retried. */
  private readonly unreversible = new Set<string>();
  /** Keeps player-facing audio toggles and developer controls in sync. */
  private readonly balanceListeners = new Set<AudioBalanceListener>();
  private destroyed = false;

  constructor(private readonly game: Phaser.Game) {
    this.sound = game.sound;
    this.balance = loadBalance();
    this.sound.mute = this.balance.muted;

    this.game.events.on(Phaser.Core.Events.PRE_STEP, this.step, this);
    // Autoplay lock: whatever the game asked for gets started for real the
    // moment the browser lets us, without ever producing a second copy.
    this.sound.once(Phaser.Sound.Events.UNLOCKED, this.onUnlocked, this);
    this.game.cache.audio.events.on(Phaser.Cache.Events.ADD, this.onAudioAdded, this);
    this.game.events.once(Phaser.Core.Events.DESTROY, this.destroy, this);
  }

  // ── Music ───────────────────────────────────────────────────────────────

  /** The cabinet can explain an initial Web Audio lock without prompting muted players. */
  get waitingForMusicGesture(): boolean {
    const key = this.currentKey;
    const context = (this.sound as ResumableSoundManager).context;
    return !this.destroyed && this.sound.locked === true && context?.state === 'suspended' &&
      key !== null && this.currentSound === null && this.exists(key) &&
      effectiveMusicVolume(this.balance, key) > 0;
  }

  get musicState(): MusicState {
    return this.machine.current;
  }

  /** Main menu, cold open and every run-ending screen. */
  playMainTitle(): boolean {
    return this.setMusicState('main-title');
  }

  /** The gameplay cue: the first night has handed control to the player. */
  playLevelMusic(): boolean {
    return this.setMusicState('level');
  }

  stopMusic(): boolean {
    return this.setMusicState('none');
  }

  /**
   * Requests a track by key. Asking for the track that is already active does
   * nothing at all — no restart, no second instance, no fade.
   */
  playMusic(key: string): boolean {
    return this.setMusicState(musicStateForKey(key));
  }

  /** Returns true when the intended track actually changed. */
  setMusicState(next: MusicState): boolean {
    if (this.destroyed) return false;
    if (!this.machine.request(next)) return false;
    this.applyMusicState(next);
    return true;
  }

  pauseMusic(): void {
    const sound = this.currentSound;
    if (sound?.isPlaying) sound.pause();
  }

  resumeMusic(): void {
    this.resumeFromGesture();
    const sound = this.currentSound;
    if (sound?.isPaused) sound.resume();
  }

  /**
   * Freezes the game soundscape while leaving music audible at one fifth of
   * the player's chosen level. The captured set prevents completed cues from
   * being restarted when play resumes.
   */
  enterMenuMode(resumeSfxOnExit = false): void {
    if (this.destroyed) return;
    if (this.menuMode) {
      // Quitting a paused run converts a resumable overlay into a terminal
      // menu. Nothing from the abandoned run may wake in the next one.
      if (!resumeSfxOnExit && this.resumeCapturedSfx) {
        for (const sound of this.pausedSfx) sound.stop();
        this.pausedSfx.clear();
        this.resumeCapturedSfx = false;
      }
      return;
    }
    this.menuMode = true;
    this.resumeCapturedSfx = resumeSfxOnExit;
    this.pausedSfx.clear();
    for (const sound of this.sound.getAll<LevelledSound>()) {
      if (audioGroupOf(sound.key) === 'music' || !sound.isPlaying) continue;
      if (resumeSfxOnExit) {
        sound.pause();
        this.pausedSfx.add(sound);
      } else {
        sound.stop();
      }
    }
    this.refreshMusicVolume();
  }

  /** Restores exactly the in-flight SFX captured by enterMenuMode. */
  exitMenuMode(): void {
    if (this.destroyed || !this.menuMode) return;
    this.menuMode = false;
    this.resumeFromGesture();
    if (this.resumeCapturedSfx) {
      for (const sound of this.pausedSfx) {
        if (sound.isPaused) sound.resume();
      }
    }
    this.pausedSfx.clear();
    this.resumeCapturedSfx = false;
    this.refreshMusicVolume();
  }

  /**
   * Must run synchronously inside a user input callback for iOS/Safari.
   * Safe on HTML5 Audio and on an already-running Web Audio context.
   */
  resumeFromGesture = (): void => {
    const context = (this.sound as ResumableSoundManager).context;
    if (!context || context.state === 'running') return;
    void context.resume().catch(() => {
      // A browser may reject a non-qualifying event. The next real gesture
      // retries; audio failure must never interrupt input or gameplay.
    });
  };

  private applyMusicState(state: MusicState): void {
    this.releaseCurrentMusic();
    const key = musicKeyForState(state);
    if (key) this.startMusic(key);
  }

  /**
   * Hands the playing track to a fade-out that owns and destroys it, so the
   * director's "current" slot is free immediately and cannot be double-stopped.
   */
  private releaseCurrentMusic(): void {
    const sound = this.currentSound;
    const level = this.currentLevel;
    this.currentSound = null;
    this.currentKey = null;
    this.currentLevel = 0;
    if (!sound) return;

    // A paused track cannot fade (its clock is stopped) — drop it outright.
    if (sound.isPaused || !sound.isPlaying) {
      this.discard(sound);
      return;
    }
    this.fade(sound, level, 0, CROSSFADE_MS, true);
  }

  private startMusic(key: string): void {
    // Record the intent even when nothing ships for the key: the state stays
    // truthful and a later unlock/reload has something to act on.
    this.currentKey = key;
    this.currentSound = null;
    // Safari can accept play() while locked and report isPlaying without ever
    // scheduling an audible source. Remember the requested key, but create no
    // sound until Phaser emits its definitive UNLOCKED event after a genuine
    // tap. Desktop is normally unlocked already and follows the same path.
    if (!this.exists(key) || this.sound.locked) return;

    // An older instance of this same key may still be fading out (fast
    // A -> B -> A). Kill it now rather than let two copies overlap.
    this.finishFadesFor(key);

    const sound = this.sound.add(key, { loop: true }) as LevelledSound;
    this.currentSound = sound;
    sound.play();
    // Silenced AFTER play(): starting playback re-applies the sound's own
    // config volume, so zeroing it beforehand is undone and the track comes
    // in at full level.
    this.applyMusicLevel(0);
    this.fade(sound, 0, this.musicTarget(key), CROSSFADE_MS, false);
  }

  private onUnlocked(): void {
    if (this.destroyed) return;
    const key = this.currentKey;
    if (!key) return;
    if (!this.currentSound) this.startMusic(key);
  }

  private onAudioAdded(_cache: Phaser.Cache.BaseCache, key: string): void {
    // A fast intro skip or slow connection can reach the gameplay cue before
    // the background decode finishes. Start only the still-requested track;
    // startMusic retains the unlock guard and applies the latest balance.
    if (key === this.currentKey) this.onUnlocked();
  }

  // ── SFX ─────────────────────────────────────────────────────────────────

  /**
   * Levels and per-play variance both come from the manifest entry for `key`,
   * so a caller never asks for "the quieter, slightly lower-pitched one" — it
   * asks for the cue and gets whatever that sound is currently defined to be.
   */
  playSfx(key: string, options?: SfxOptions): void {
    this.playSfxInternal(key, options, false);
  }

  /**
   * Dev-tool escape hatch: the Audio Editor can audition a cue while its
   * menu-like DOM panel is open.
   */
  previewSfx(key: string): void {
    this.playSfxInternal(key, undefined, true);
  }

  private playSfxInternal(
    key: string,
    options: SfxOptions | undefined,
    allowInMenu: boolean,
  ): void {
    if (
      this.destroyed ||
      (!allowInMenu && this.menuMode) ||
      this.balance.muted ||
      this.balance.sfxMuted ||
      !this.exists(key)
    ) {
      return;
    }

    const config = this.sfxConfig(key, options);
    const variance = audioAsset(key)?.variance;
    if (!variance) {
      this.sound.play(key, config);
      return;
    }

    // Independent rolls: pitch, level and direction should not move together,
    // or every "loud" swing is also the high one and the variance reads as a
    // single dial rather than as the sound simply not repeating itself.
    config.volume = variedVolume(config.volume ?? 0, variance, Math.random());
    config.detune = (config.detune ?? 0) + variedDetune(variance, Math.random());
    const playKey = shouldReverse(variance, Math.random()) ? this.reversedKey(key) : key;

    this.sound.play(playKey, config);
  }

  /**
   * The balanced level for one play, plus whatever the caller passed through.
   * `volumeScale` is consumed here — it is ours, not one of Phaser's fields.
   */
  private sfxConfig(key: string, options?: SfxOptions): Phaser.Types.Sound.SoundConfig {
    const { volumeScale, ...rest } = options ?? {};
    return {
      ...rest,
      volume: clamp01(effectiveSfxVolume(this.balance, key) * clamp01(volumeScale ?? 1)),
    };
  }

  /**
   * A reversed copy of an already-decoded sound, built once and kept in the
   * audio cache under its own key. Same recording, played back to front: the
   * swing arrives as a swell instead of a crack, which is the cheapest way to
   * make one short file stop sounding like one short file.
   *
   * Falls back to the original key whenever that is not possible — an HTML5
   * Audio backend, a browser with no AudioBuffer, or a cache entry that is not
   * a decoded buffer. Variance is a nicety; never a reason to lose the sound.
   */
  private reversedKey(key: string): string {
    const reversedKey = `${key}${REVERSED_SUFFIX}`;
    if (this.game.cache.audio.exists(reversedKey)) return reversedKey;
    if (this.unreversible.has(key)) return key;

    const source: unknown = this.game.cache.audio.get(key);
    if (typeof AudioBuffer === 'undefined' || !(source instanceof AudioBuffer)) {
      this.unreversible.add(key);
      return key;
    }

    let reversed: AudioBuffer;
    try {
      // The context factory also works on Safari without an AudioBuffer constructor.
      const context = (this.sound as ResumableSoundManager).context;
      reversed = context
        ? context.createBuffer(source.numberOfChannels, source.length, source.sampleRate)
        : new AudioBuffer({
          length: source.length,
          numberOfChannels: source.numberOfChannels,
          sampleRate: source.sampleRate,
        });
    } catch {
      this.unreversible.add(key);
      return key;
    }
    for (let channel = 0; channel < source.numberOfChannels; channel++) {
      const from = source.getChannelData(channel);
      const to = reversed.getChannelData(channel);
      for (let i = 0, j = from.length - 1; j >= 0; i++, j--) to[i] = from[j];
    }

    this.game.cache.audio.add(reversedKey, reversed);
    return reversedKey;
  }

  /**
   * One logical cue made of several separate sounds, started in the same
   * frame so they are heard as one layered effect. They stay separate files
   * and separate keys precisely so each keeps its own level for balancing.
   */
  playSfxStack(keys: readonly string[], options?: SfxOptions): void {
    for (const key of keys) this.playSfx(key, options);
  }

  /**
   * A balanced SFX instance the CALLER owns and destroys — for the rare case
   * that needs the sound object itself (the coffin queues its lid sounds on
   * COMPLETE). Returns null when nothing ships for the key.
   */
  addSfx(key: string, options?: SfxOptions): Phaser.Sound.BaseSound | null {
    if (this.destroyed || !this.exists(key)) return null;
    // Unlike fire-and-forget SFX this still returns a silent sound while
    // muted: callers such as Coffin use COMPLETE to serialize animation
    // transitions, and muting audio must never change gameplay timing.
    return this.sound.add(key, this.sfxConfig(key, options));
  }

  /** Plays one exact excerpt and releases its temporary sound instance afterward. */
  playSfxSegment(key: string, start: number, duration: number): void {
    if (
      this.destroyed ||
      this.menuMode ||
      this.balance.muted ||
      this.balance.sfxMuted ||
      !this.exists(key)
    ) {
      return;
    }

    const sound = this.sound.add(key, this.sfxConfig(key));
    sound.addMarker({ name: 'segment', start, duration });
    const destroy = (): void => sound.destroy();
    sound.once(Phaser.Sound.Events.COMPLETE, destroy);
    sound.once(Phaser.Sound.Events.STOP, destroy);
    sound.play('segment');
  }

  /**
   * Stops and destroys every instance of an SFX key (the bat-form loop).
   * `sound.play` only auto-destroys on COMPLETE, and a loop never completes,
   * so stopping it without removing it leaks one sound per flight.
   *
   * Must never throw: GameScene.cleanup runs this during shutdown, and a
   * throw here aborts the transition to GameOver (DOT-143). Phaser's
   * WebAudioSound.destroy can hit `null.disconnect` when a playSfxSegment
   * instance was already torn down by its COMPLETE/STOP handler.
   */
  stopSfx(key: string): void {
    if (this.destroyed || !this.sound || !this.exists(key)) return;

    try {
      for (const sound of [...this.pausedSfx]) {
        if (sound.key === key) this.pausedSfx.delete(sound);
      }
    } catch {
      // pausedSfx bookkeeping must not block teardown.
    }

    try {
      const sounds = this.sound.getAll(key);
      for (const sound of sounds) {
        try {
          const manager = (sound as { manager?: Phaser.Sound.BaseSoundManager | null }).manager;
          if (!sound || manager == null) continue;
          sound.stop();
        } catch {
          // A half-destroyed WebAudio node is safe to skip.
        }
      }
      this.sound.removeByKey(key);
    } catch {
      // Already-destroyed segment SFX can throw
      // `TypeError: Cannot read properties of null (reading 'disconnect')`.
    }
  }

  // ── Balance ─────────────────────────────────────────────────────────────

  getBalance(): AudioBalanceConfig {
    return { ...this.balance, assets: { ...this.balance.assets } };
  }

  setMasterVolume(value: number): void {
    this.balance.master = value;
    this.commitBalance();
  }

  setMusicVolume(value: number): void {
    this.balance.music = value;
    this.commitBalance();
  }

  setSfxVolume(value: number): void {
    this.balance.sfx = value;
    this.commitBalance();
  }

  setAssetVolume(key: string, value: number): void {
    this.balance.assets[key] = value;
    this.commitBalance();
  }

  setMuted(muted: boolean): void {
    this.balance.muted = muted;
    // "Mute all" remains an honest all-channels control. Keeping the channel
    // flags in step also means either player-facing toggle can later unmute
    // just its own channel without unexpectedly reviving the other one.
    this.balance.musicMuted = muted;
    this.balance.sfxMuted = muted;
    this.commitBalance();
  }

  setMusicMuted(muted: boolean): void {
    if (!muted && this.balance.muted) {
      this.balance.muted = false;
      this.balance.sfxMuted = true;
    }
    this.balance.musicMuted = muted;
    this.commitBalance();
  }

  setSfxMuted(muted: boolean): void {
    if (!muted && this.balance.muted) {
      this.balance.muted = false;
      this.balance.musicMuted = true;
    }
    this.balance.sfxMuted = muted;
    this.commitBalance();
  }

  /**
   * Observes persisted audio-setting changes. The current value is delivered
   * immediately, which keeps UI installation free of one-off sync paths.
   */
  onBalanceChange(listener: AudioBalanceListener): () => void {
    this.balanceListeners.add(listener);
    listener(this.getBalance());
    return () => this.balanceListeners.delete(listener);
  }

  resetBalance(): void {
    this.balance = normalizeBalance(null);
    this.commitBalance();
  }

  private commitBalance(): void {
    this.balance = normalizeBalance(this.balance);
    this.sound.mute = this.balance.muted;
    this.syncChannelMutes();
    this.refreshMusicVolume();
    saveBalance(this.balance);
    const snapshot = this.getBalance();
    for (const listener of this.balanceListeners) listener(snapshot);
  }

  /** Applies group mute changes to sounds that were already in flight. */
  private syncChannelMutes(): void {
    for (const sound of this.sound.getAll<LevelledSound>()) {
      sound.mute =
        audioGroupOf(sound.key) === 'music'
          ? this.balance.musicMuted
          : this.balance.sfxMuted;
    }
  }

  /** Music already playing follows the sliders live, mid-fade included. */
  private refreshMusicVolume(): void {
    const sound = this.currentSound;
    const key = this.currentKey;
    if (!sound || !key) return;

    const target = this.musicTarget(key);
    const fade = this.fades.find((f) => f.sound === sound && !f.destroyWhenDone);
    if (fade) fade.to = target;
    else this.applyMusicLevel(target);
  }

  private applyMusicLevel(level: number): void {
    this.currentLevel = level;
    if (this.currentSound) this.currentSound.volume = level;
  }

  /**
   * Editor previews intentionally stay at the configured level; game/menu
   * music alone participates in pause-menu ducking.
   */
  private musicTarget(key: string): number {
    const duck = this.menuMode && this.previewRestore === null ? MENU_MUSIC_DUCK : 1;
    return effectiveMusicVolume(this.balance, key) * duck;
  }

  // ── Editor preview ──────────────────────────────────────────────────────

  /**
   * Dev-tool only. Auditions a track and remembers what was playing, so
   * stopPreview puts the real music state back exactly as it was instead of
   * leaving the game silent (or looping the wrong track forever).
   */
  previewMusic(key: string): void {
    if (this.previewRestore === null) this.previewRestore = this.machine.current;
    this.setMusicState(musicStateForKey(key));
  }

  stopPreview(): void {
    const restore = this.previewRestore;
    this.previewRestore = null;
    this.setMusicState(restore ?? 'none');
    this.refreshMusicVolume();
  }

  // ── Fade engine ─────────────────────────────────────────────────────────

  /**
   * Driven by the game's own step rather than a scene tween manager: a fade
   * must outlive the scene that triggered it (death fades out while GameScene
   * is being torn down), and must never be a timer left running on its own.
   */
  private step(_time: number, delta: number): void {
    if (this.fades.length === 0) return;
    // Discarding a sound can remove its other fades during this tick.
    for (const fade of this.fades.slice().reverse()) {
      if (!this.fades.includes(fade)) continue;
      fade.elapsedMs += delta;
      const t = fade.durationMs <= 0 ? 1 : Math.min(fade.elapsedMs / fade.durationMs, 1);
      this.writeFade(fade, fade.from + (fade.to - fade.from) * t);
      if (t < 1) continue;

      const index = this.fades.indexOf(fade);
      if (index < 0) continue;
      this.fades.splice(index, 1);
      if (fade.destroyWhenDone) this.discard(fade.sound);
    }
  }

  private writeFade(fade: Fade, level: number): void {
    if (fade.sound === this.currentSound) this.applyMusicLevel(level);
    else fade.sound.volume = level;
  }

  private fade(
    sound: LevelledSound,
    from: number,
    to: number,
    durationMs: number,
    destroyWhenDone: boolean,
  ): void {
    this.fades.push({ sound, from, to, elapsedMs: 0, durationMs, destroyWhenDone });
  }

  /** Lands every pending fade on this key immediately (destroying as instructed). */
  private finishFadesFor(key: string): void {
    for (let i = this.fades.length - 1; i >= 0; i--) {
      const fade = this.fades[i];
      if (fade.sound.key !== key) continue;
      this.fades.splice(i, 1);
      if (fade.destroyWhenDone) this.discard(fade.sound);
      else this.writeFade(fade, fade.to);
    }
  }

  /**
   * Ends a sound for good. Any fade still holding it is dropped FIRST: a fade
   * that outlived its sound would write a volume into a destroyed audio node
   * on the next frame and throw.
   */
  private discard(sound: LevelledSound): void {
    for (let i = this.fades.length - 1; i >= 0; i--) {
      if (this.fades[i].sound === sound) this.fades.splice(i, 1);
    }
    sound.stop();
    sound.destroy();
  }

  private exists(key: string): boolean {
    return this.game.cache.audio.exists(key);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.game.events.off(Phaser.Core.Events.PRE_STEP, this.step, this);
    this.sound.off(Phaser.Sound.Events.UNLOCKED, this.onUnlocked, this);
    this.game.cache.audio.events.off(Phaser.Cache.Events.ADD, this.onAudioAdded, this);
    for (const fade of this.fades.splice(0)) this.discard(fade.sound);
    if (this.currentSound) this.discard(this.currentSound);
    this.currentSound = null;
    this.currentKey = null;
    this.pausedSfx.clear();
    this.balanceListeners.clear();
  }
}

function loadBalance(): AudioBalanceConfig {
  try {
    const raw = saveStore.getItem(AUDIO_BALANCE_STORAGE_KEY);
    return normalizeBalance(raw === null ? null : JSON.parse(raw));
  } catch {
    // Private mode, a disabled storage quota, or unparsable data: defaults.
    return normalizeBalance(null);
  }
}

function saveBalance(balance: AudioBalanceConfig): void {
  try {
    saveStore.setItem(AUDIO_BALANCE_STORAGE_KEY, JSON.stringify(balance));
  } catch {
    // Persisting is a convenience; failing to persist must not break audio.
  }
}

/** Creates the one director for this game and parks it on the registry. */
export function installAudioDirector(game: Phaser.Game): AudioDirector {
  const existing = game.registry.get(AudioDirector.REGISTRY_KEY) as AudioDirector | undefined;
  if (existing) return existing;

  const director = new AudioDirector(game);
  game.registry.set(AudioDirector.REGISTRY_KEY, director);
  return director;
}

/** Every scene shares the same director — no scene ever builds its own. */
export function getAudioDirector(scene: Phaser.Scene): AudioDirector {
  const director = scene.registry.get(AudioDirector.REGISTRY_KEY) as AudioDirector | undefined;
  return director ?? installAudioDirector(scene.game);
}

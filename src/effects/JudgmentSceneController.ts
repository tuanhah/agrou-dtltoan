import Phaser from 'phaser';
import { exposeForDev } from '@/dev/devMode';
import { RoleEffectsAudio } from '@/audio/RoleEffectsAudio';
import type { CharacterId } from '@/multiplayer/PlayerState';
import { getRoleDefinition } from '@/werewolf/RoleDefinitions';
import {
  JUDGMENT_GUARD_NPC_IDS,
  JUDGMENT_PHASE_TITLES_VI,
  JUDGMENT_STAGE_DIMENSIONS,
  JUDGMENT_TEXTURE_KEYS,
  JUDGMENT_V3_MANIFEST,
  JudgmentAcceptDecision,
  JudgmentEventGuard,
  JudgmentGender,
  JudgmentPhaseId,
  PublicJudgmentEvent,
  PublicJudgmentTargetEntry,
  canViewerSeePersistentGhost,
  getAllJudgmentAssetSpecs,
  getJudgmentSoundsBetween,
  isJudgmentStageCutawayPhase,
  resolveJudgmentGender,
  sampleJudgmentMemorialBlend,
  sampleJudgmentTimeline,
} from '@/werewolf/JudgmentRuntime';
import type { CharacterPlayground } from '@/scenes/CharacterPlayground';

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

function clamp(v: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, v));
}

function easeSmooth(x: number): number {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}

export interface JudgmentPlaybackOptions {
  viewerId?: string;
  isSpectator?: boolean;
  /** Optional explicit override for viewer ghost visibility (defaults to server SeatGhostView permission) */
  ghostAuthorized?: boolean;
  /** Bypasses guard deduplication ONLY for explicit developer preview playback */
  isDevPreview?: boolean;
  onComplete?: (info: {
    eventId: string;
    skipped: boolean;
    reason: 'completed' | 'skipped' | 'cancelled' | 'expired';
  }) => void;
}

export interface JudgmentSceneTelemetry {
  version: '3.0.0';
  active: boolean;
  stageCutawayActive: boolean;
  eventId: string | null;
  phase: JudgmentPhaseId | null;
  progress: number;
  elapsedMs: number;
  durationMs: number;
  entryIndex: number;
  entryCount: number;
  currentTargetId: string | null;
  currentTargetName: string | null;
  currentGender: JudgmentGender | null;
  currentCharacterId: CharacterId | null;
  currentSeatId: string | null;
  currentVoteCount: number | null;
  revealedRoleId: string | null;
  guardNpcIds: readonly string[];
  guardPose: 'idle' | 'gesture' | null;
  victimHoveringOnFrameZero: boolean;
  ghostAuthorizedForViewer: boolean;
  reducedMotion: boolean;
  isSpectator: boolean;
  lastDecisionReason: JudgmentAcceptDecision['reason'] | null;
  cameraZoomDelta: number;
}

/**
 * DTL Judgment Instant V3 — Instant-Cut Cinematic Controller.
 *
 * Completely replaces V1/V2 escort & stair-walking sequences:
 * - Frame 0 (`instant_cut`, 0..1.1s): cuts directly to the wooden judgment stage with two
 *   uniformed NPC guards (`guard_idle.png`, left + horizontally mirrored right — purely local
 *   cinematic entities, never player roster slots) and the eliminated player already hovering
 *   in the center spotlight (zero escort, zero walking up stairs).
 * - `ceremonial_lift` (1.1..3.0s): synchronized guard gesture (`guard_gesture.png`), subtle
 *   non-graphic decorative stage prop accent, spotlight & sparkle lift of the chibi character.
 * - `spirit_transform` (3.0..4.8s): body dissolves cleanly into an ascending ethereal blue
 *   spirit (`male_ghost.png` / `female_ghost.png`) accompanied by light motes & `spirit_depart.wav`.
 * - `memorial` (4.8..7.1s) & `result` (7.1..9.0s): returns immediately to the REAL LIVE Phaser
 *   village map (never a duplicate map); `SeatGhostLayer` crossfades the victim's actual seat
 *   into a named memorial grave (`memorial_grave.png`) and reveals persistent ghosts ONLY for
 *   server-authorized eliminated viewers.
 * - Supports default male, default female, and any non-default character skin seamlessly.
 * - Strict server authority: idempotent `(matchId, eventId)` guard, rejects ties/zero-vote/stale,
 *   never mutates alive/dead, roles, votes, or phase timers; visual-only Skip/Escape cleanup.
 */
export class JudgmentSceneController {
  private readonly scene: CharacterPlayground;
  private readonly audio: RoleEffectsAudio;
  private readonly guard = new JudgmentEventGuard();

  private overlayEl: HTMLDivElement | null = null;
  private canvasEl: HTMLCanvasElement | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private srLiveEl: HTMLDivElement | null = null;
  private badgeEl: HTMLSpanElement | null = null;
  private skipBtnEl: HTMLButtonElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private fallbackImages = new Map<string, HTMLImageElement>();

  private active = false;
  private activeEvent: PublicJudgmentEvent | null = null;
  private resolvedEntries: PublicJudgmentTargetEntry[] = [];
  private entryIndex = 0;
  private entryElapsedMs = 0;
  private priorSoundMs = -1;
  private playedCuesForEntry = new Set<string>();
  private lastTickWallMs = 0;
  private activePhase: JudgmentPhaseId | null = null;
  private activeProgress = 0;
  private activeGuardPose: 'idle' | 'gesture' | null = null;
  private viewerId: string | null = null;
  private isSpectator = false;
  private ghostAuthorizedOverride: boolean | undefined = undefined;
  private isDevPreview = false;
  private frozenForTest = false;
  private reducedMotion = false;
  private baseCameraZoom = 1;
  private appliedCameraZoomDelta = 0;
  private lastDecisionReason: JudgmentAcceptDecision['reason'] | null = null;
  private onCompleteCb: JudgmentPlaybackOptions['onComplete'];

  private readonly onResizeBound = () => this.syncCanvasSize();
  private readonly onVisibilityBound = () => this.handleVisibilityChange();
  private readonly onKeyDownBound = (e: KeyboardEvent) => {
    if (this.active && e.key === 'Escape') {
      e.preventDefault();
      this.skip();
    }
  };

  constructor(scene: CharacterPlayground, audio: RoleEffectsAudio) {
    this.scene = scene;
    this.audio = audio;

    if (typeof window !== 'undefined' && window.matchMedia) {
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    if (typeof document !== 'undefined') {
      this.mountOverlayDom();
      window.addEventListener('resize', this.onResizeBound);
      document.addEventListener('visibilitychange', this.onVisibilityBound);
      window.addEventListener('keydown', this.onKeyDownBound);
    }

    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
    scene.events.once(Phaser.Scenes.Events.DESTROY, () => this.destroy());

    exposeForDev('__JUDGMENT_SCENE__', this);
  }

  private mountOverlayDom(): void {
    const existing = document.getElementById('judgment-scene-layer');
    existing?.remove();

    const layer = document.createElement('div');
    layer.id = 'judgment-scene-layer';
    layer.className = 'jscene-layer hidden';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'false');
    layer.setAttribute('aria-label', 'Phán quyết của dân làng');

    layer.innerHTML = `
      <canvas class="jscene-canvas" id="jscene-canvas" width="${LOGICAL_W}" height="${LOGICAL_H}"></canvas>
      <div class="jscene-sr-only" id="jscene-live" role="status" aria-live="polite"></div>
      <div class="jscene-controls" id="jscene-controls">
        <span class="jscene-badge hidden" id="jscene-badge"></span>
        <button
          type="button"
          class="jscene-skip-btn"
          id="btn-judgment-skip"
          title="Chỉ ẩn hoạt cảnh trên máy bạn, không thay đổi kết quả hay thời gian máy chủ"
        >
          Bỏ qua ⏭
        </button>
      </div>
    `;

    const host = document.getElementById('game-container') ?? document.body;
    host.appendChild(layer);

    this.overlayEl = layer;
    this.canvasEl = layer.querySelector('#jscene-canvas') as HTMLCanvasElement;
    this.ctx2d = this.canvasEl.getContext('2d');
    this.srLiveEl = layer.querySelector('#jscene-live') as HTMLDivElement;
    this.badgeEl = layer.querySelector('#jscene-badge') as HTMLSpanElement;
    this.skipBtnEl = layer.querySelector('#btn-judgment-skip') as HTMLButtonElement;

    this.skipBtnEl.addEventListener('click', () => this.skip());
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.syncCanvasSize());
      this.resizeObserver.observe(layer);
    }
    this.syncCanvasSize();
  }

  private syncCanvasSize(): void {
    if (!this.canvasEl || typeof window === 'undefined') return;
    const rectW = this.overlayEl?.clientWidth || 0;
    const rectH = this.overlayEl?.clientHeight || 0;
    const vw = Math.max(240, rectW || this.scene.scale.width);
    const vh = Math.max(135, rectH || this.scene.scale.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(vw * dpr);
    const targetH = Math.round(vh * dpr);
    if (this.canvasEl.width !== targetW || this.canvasEl.height !== targetH) {
      this.canvasEl.width = targetW;
      this.canvasEl.height = targetH;
    }

    if (this.active) {
      this.baseCameraZoom = this.scene.cameras?.main?.zoom ?? 1;
      this.appliedCameraZoomDelta = 0;
      this.renderFrame();
    }
  }

  private syncDocumentClasses(active: boolean, cutaway: boolean): void {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dtl-judgment-active', active);
    document.documentElement.classList.toggle('dtl-judgment-cutaway', active && cutaway);
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
    if (this.active) {
      this.updateBadgeUI();
      if (enabled) {
        this.restoreCameraZoom();
      }
      this.renderFrame();
    }
  }

  public getReducedMotion(): boolean {
    return this.reducedMotion;
  }

  public isActive(): boolean {
    return this.active;
  }

  /**
   * True ONLY during the wooden stage cutaway phases (`instant_cut`, `ceremonial_lift`, `spirit_transform`,
   * 0..4800ms). Once the timeline enters `memorial` (4800ms+), returns false so `SeatGhostLayer`
   * immediately crossfades the victim's actual seat on the live village map into a named memorial grave.
   */
  public isStageCutawayActive(): boolean {
    if (!this.active) return false;
    const phase = this.activePhase ?? sampleJudgmentTimeline(this.entryElapsedMs, JUDGMENT_V3_MANIFEST).phase;
    return isJudgmentStageCutawayPhase(phase);
  }

  public resetEventGuard(): void {
    this.guard.reset();
  }

  public markEventSeen(event: PublicJudgmentEvent): void {
    this.guard.markSeen(event);
  }

  /**
   * Entry point for ALL server-confirmed public judgment events (local match resolution or multiplayer broadcast).
   * Validates event ID, match scope, sequence, outcome, and deadline through `JudgmentEventGuard` before playing.
   */
  public handleServerEvent(
    event: PublicJudgmentEvent | null | undefined,
    options: JudgmentPlaybackOptions = {},
    nowMs = Date.now()
  ): JudgmentAcceptDecision {
    const decision: JudgmentAcceptDecision = options.isDevPreview
      ? {
          shouldPlay: Boolean(event && event.outcome === 'eliminated' && event.eliminated.length > 0),
          reason:
            event && event.outcome === 'eliminated' && event.eliminated.length > 0
              ? 'accepted'
              : 'non_elimination_outcome',
          startEntryIndex: 0,
          startElapsedMs: 0,
        }
      : this.guard.evaluate(event, nowMs);

    this.lastDecisionReason = decision.reason;

    if (!decision.shouldPlay || !event) {
      return decision;
    }

    // Resolve each eliminated target's live in-game Male/Female/custom skin appearance if present on map
    const resolvedEntries = event.eliminated.map((entry) => {
      const liveActor = this.scene.findActorById(entry.playerId);
      const gender = liveActor
        ? resolveJudgmentGender(liveActor.characterId, liveActor.getAppearanceId(), entry.gender)
        : entry.gender;
      const characterId: CharacterId =
        entry.characterId ??
        (liveActor ? liveActor.characterId : gender === 'female' ? 'female' : 'male');
      return { ...entry, gender, characterId };
    });

    this.startPlayback(event, resolvedEntries, decision.startEntryIndex, decision.startElapsedMs, options, nowMs);
    return decision;
  }

  private startPlayback(
    event: PublicJudgmentEvent,
    entries: PublicJudgmentTargetEntry[],
    startEntryIndex: number,
    startElapsedMs: number,
    options: JudgmentPlaybackOptions,
    nowMs: number
  ): void {
    if (this.active) {
      this.finish('cancelled', false);
    }

    this.active = true;
    this.activeEvent = event;
    this.resolvedEntries = entries;
    this.entryIndex = Math.max(0, Math.min(entries.length - 1, startEntryIndex));
    this.entryElapsedMs = Math.max(0, startElapsedMs);
    const isFreshStart = this.entryElapsedMs < 250;
    this.priorSoundMs = isFreshStart ? -1 : this.entryElapsedMs;
    this.playedCuesForEntry.clear();
    this.lastTickWallMs = nowMs;
    this.viewerId = options.viewerId ?? this.scene.player?.playerId ?? null;
    this.isSpectator = Boolean(options.isSpectator);
    this.ghostAuthorizedOverride = options.ghostAuthorized;
    this.isDevPreview = Boolean(options.isDevPreview);
    this.frozenForTest = false;
    this.onCompleteCb = options.onComplete;

    const initialSample = sampleJudgmentTimeline(this.entryElapsedMs, JUDGMENT_V3_MANIFEST);
    this.activePhase = initialSample.phase;
    this.activeProgress = initialSample.progress;

    // Clear any local private targeting pose/ring so private selection never leaks into public cutaway
    this.scene.clearLocalPointTarget();

    // Hide the background map's angled stage prop ONLY while the cutaway stage is shown (0..4800ms)
    const initialCutaway = isJudgmentStageCutawayPhase(initialSample.phase);
    this.scene.worldEnv?.setMapStageVisible(!initialCutaway);
    this.syncDocumentClasses(true, initialCutaway);

    this.baseCameraZoom = this.scene.cameras?.main?.zoom ?? 1;
    this.appliedCameraZoomDelta = 0;

    this.ensureFallbackImagesReady();

    this.overlayEl?.classList.remove('hidden');
    this.syncCanvasSize();
    this.updateBadgeUI();

    if (isFreshStart) {
      this.triggerTimelineSounds(-1, this.entryElapsedMs);
      this.priorSoundMs = this.entryElapsedMs;
    }

    this.renderFrame();
  }

  private ensureFallbackImagesReady(): void {
    if (typeof Image === 'undefined') return;
    for (const spec of getAllJudgmentAssetSpecs()) {
      if (this.scene.textures?.exists(spec.textureKey)) continue;
      if (this.fallbackImages.has(spec.textureKey)) continue;
      const img = new Image();
      img.src = `${spec.publicPath}?v=3`;
      this.fallbackImages.set(spec.textureKey, img);
    }
  }

  private getTextureImage(textureKey: string): HTMLImageElement | HTMLCanvasElement | null {
    if (this.scene.textures?.exists(textureKey)) {
      const src = this.scene.textures.get(textureKey).getSourceImage();
      if (src instanceof HTMLImageElement || src instanceof HTMLCanvasElement) {
        return src;
      }
    }
    const fb = this.fallbackImages.get(textureKey);
    if (fb && fb.complete && fb.naturalWidth > 0) return fb;
    return null;
  }

  private getVictimBodyImage(entry: PublicJudgmentTargetEntry): HTMLImageElement | HTMLCanvasElement | null {
    const charId = entry.characterId;
    if (charId && charId !== 'male' && charId !== 'female') {
      const skinTex = this.getTextureImage(`char_${charId}_view_south`);
      if (skinTex) return skinTex;
    }
    const key =
      entry.gender === 'female' ? JUDGMENT_TEXTURE_KEYS.femaleWorried : JUDGMENT_TEXTURE_KEYS.maleWorried;
    return this.getTextureImage(key);
  }

  private isViewerGhostAuthorized(): boolean {
    if (typeof this.ghostAuthorizedOverride === 'boolean') {
      return canViewerSeePersistentGhost(this.ghostAuthorizedOverride);
    }
    const sg = this.scene.seatGhost?.getTelemetry();
    if (sg && sg.viewerStatus === 'dead') {
      return true;
    }
    return false;
  }

  private updateBadgeUI(): void {
    if (!this.badgeEl) return;
    const parts: string[] = [];
    if (this.resolvedEntries.length > 1) {
      parts.push(`Phán quyết ${this.entryIndex + 1}/${this.resolvedEntries.length}`);
    }
    if (this.isSpectator) {
      parts.push('👁️ Khán giả');
    }
    if (this.reducedMotion) {
      parts.push('Giảm chuyển động');
    }
    if (parts.length > 0) {
      this.badgeEl.textContent = parts.join(' · ');
      this.badgeEl.classList.remove('hidden');
    } else {
      this.badgeEl.textContent = '';
      this.badgeEl.classList.add('hidden');
    }
  }

  private triggerTimelineSounds(priorMs: number, nowMs: number): void {
    const cues = getJudgmentSoundsBetween(priorMs, nowMs, JUDGMENT_V3_MANIFEST);
    for (const cue of cues) {
      if (this.playedCuesForEntry.has(cue.sfxId)) continue;
      this.playedCuesForEntry.add(cue.sfxId);
      this.audio.play(cue.sfxId, 0.72, this.viewerId, 'judgment');
    }
  }

  /**
   * Called every frame from `CharacterPlayground.update(time, delta)`.
   * Uses wall-clock advancement so backgrounded browser tabs stay synchronized with the real game.
   */
  public update(deltaMs: number): void {
    if (!this.active || !this.activeEvent) return;
    if (this.frozenForTest) return;

    const nowWall = Date.now();
    const wallDelta = Math.max(0, nowWall - this.lastTickWallMs);
    this.lastTickWallMs = nowWall;

    if (!this.isDevPreview && nowWall >= this.activeEvent.expiresAtMs) {
      this.finish('expired', true);
      return;
    }

    const stepMs = Math.max(Math.min(deltaMs, 100), wallDelta);
    const entryDuration = Math.max(1000, this.activeEvent.durationMs || JUDGMENT_V3_MANIFEST.durationMs);
    const prevElapsed = this.entryElapsedMs;
    this.entryElapsedMs += stepMs;

    if (wallDelta < 900) {
      this.triggerTimelineSounds(this.priorSoundMs, Math.min(this.entryElapsedMs, entryDuration));
    }
    this.priorSoundMs = Math.min(this.entryElapsedMs, entryDuration);

    while (this.entryElapsedMs >= entryDuration) {
      if (this.entryIndex + 1 < this.resolvedEntries.length) {
        this.entryIndex += 1;
        this.entryElapsedMs -= entryDuration;
        this.priorSoundMs = -1;
        this.playedCuesForEntry.clear();
        this.activePhase = null;
        this.audio.stopTag('judgment');
        this.updateBadgeUI();
        if (wallDelta < 900) {
          this.triggerTimelineSounds(-1, Math.min(this.entryElapsedMs, entryDuration));
          this.priorSoundMs = Math.min(this.entryElapsedMs, entryDuration);
        }
      } else {
        this.entryElapsedMs = entryDuration;
        this.renderFrame();
        this.finish('completed', true);
        return;
      }
    }

    const sample = sampleJudgmentTimeline(this.entryElapsedMs, JUDGMENT_V3_MANIFEST);
    const stageCutaway = isJudgmentStageCutawayPhase(sample.phase);
    this.scene.worldEnv?.setMapStageVisible(!stageCutaway);
    this.syncDocumentClasses(true, stageCutaway);

    // Subtle live background zoom ONLY during stage cutaway (returns smoothly to 1x when back on village map)
    if (!this.reducedMotion && stageCutaway) {
      const zoomFactor = 1 + 0.03 * easeSmooth(this.entryElapsedMs / 2400);
      const cam = this.scene.cameras?.main;
      if (cam) {
        this.appliedCameraZoomDelta = zoomFactor - 1;
        cam.setZoom(this.baseCameraZoom * zoomFactor);
      }
    } else if (this.appliedCameraZoomDelta !== 0) {
      this.restoreCameraZoom();
    }

    if (prevElapsed !== this.entryElapsedMs) {
      this.renderFrame();
    }
  }

  private handleVisibilityChange(): void {
    if (!this.active || !this.activeEvent) return;
    if (document.visibilityState === 'hidden') {
      this.audio.stopTag('judgment');
    } else if (document.visibilityState === 'visible') {
      this.update(16);
    }
  }

  /**
   * Visual-only skip. Immediately dismisses overlay, stops judgment audio, and restores camera & map.
   * NEVER alters server phase, elimination state, or authoritative timers.
   */
  public skip(): void {
    if (!this.active) return;
    this.finish('skipped', true);
  }

  /** Immediate cleanup on scene exit, phase reset, disconnect, or room switch. */
  public cancel(): void {
    if (!this.active) return;
    this.finish('cancelled', false);
  }

  /** Dev/test helper to seek cleanly to any V3 timeline timestamp (ms). */
  public seekForTesting(ms: number, freeze = false): void {
    if (!this.active || !this.activeEvent) return;
    this.frozenForTest = Boolean(freeze);
    const duration = Math.max(1000, this.activeEvent.durationMs || JUDGMENT_V3_MANIFEST.durationMs);
    const nextMs = clamp(ms, 0, duration - 1);
    if (nextMs > this.priorSoundMs) {
      this.triggerTimelineSounds(this.priorSoundMs, nextMs);
    }
    this.entryElapsedMs = nextMs;
    this.priorSoundMs = nextMs;
    this.lastTickWallMs = Date.now();
    const sample = sampleJudgmentTimeline(nextMs, JUDGMENT_V3_MANIFEST);
    const stageCutaway = isJudgmentStageCutawayPhase(sample.phase);
    this.scene.worldEnv?.setMapStageVisible(!stageCutaway);
    this.syncDocumentClasses(true, stageCutaway);
    if (!stageCutaway && this.appliedCameraZoomDelta !== 0) {
      this.restoreCameraZoom();
    }
    this.syncCanvasSize();
  }

  private restoreCameraZoom(): void {
    this.appliedCameraZoomDelta = 0;
    if (this.scene.cameras?.main && this.scene.scene?.isActive()) {
      this.scene.updateCameraViewport();
    }
  }

  private finish(
    reason: 'completed' | 'skipped' | 'cancelled' | 'expired',
    invokeCallback: boolean
  ): void {
    const eventId = this.activeEvent?.eventId ?? '';
    const cb = this.onCompleteCb;

    this.audio.stopTag('judgment');
    this.active = false;
    this.activeEvent = null;
    this.resolvedEntries = [];
    this.entryIndex = 0;
    this.entryElapsedMs = 0;
    this.priorSoundMs = -1;
    this.playedCuesForEntry.clear();
    this.activePhase = null;
    this.activeProgress = 0;
    this.activeGuardPose = null;
    this.ghostAuthorizedOverride = undefined;
    this.isDevPreview = false;
    this.onCompleteCb = undefined;

    this.overlayEl?.classList.add('hidden');
    this.syncDocumentClasses(false, false);
    if (this.ctx2d && this.canvasEl) {
      this.ctx2d.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
    }

    this.scene.worldEnv?.setMapStageVisible(true);
    this.restoreCameraZoom();

    if (invokeCallback && cb) {
      cb({ eventId, skipped: reason === 'skipped', reason });
    }
  }

  private renderFrame(): void {
    if (!this.active || !this.activeEvent || !this.canvasEl || !this.ctx2d) return;
    const entry = this.resolvedEntries[this.entryIndex];
    if (!entry) return;

    const c = this.ctx2d;
    const liveW = this.overlayEl?.clientWidth || 0;
    const liveH = this.overlayEl?.clientHeight || 0;
    if (liveW > 0 && liveH > 0) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const wantW = Math.round(liveW * dpr);
      const wantH = Math.round(liveH * dpr);
      if (this.canvasEl.width !== wantW || this.canvasEl.height !== wantH) {
        this.canvasEl.width = wantW;
        this.canvasEl.height = wantH;
      }
    }
    const cw = this.canvasEl.width;
    const ch = this.canvasEl.height;

    const sample = sampleJudgmentTimeline(this.entryElapsedMs, JUDGMENT_V3_MANIFEST);
    const { ms, phase, progress: u } = sample;
    const isStagePhase = isJudgmentStageCutawayPhase(phase);

    if (phase !== this.activePhase) {
      this.activePhase = phase;
      if (this.srLiveEl) {
        const sub =
          phase === 'memorial' || phase === 'result'
            ? entry.outcomeTextVi
            : entry.finalVoteCount !== null
              ? `${entry.displayName} · ${entry.finalVoteCount} phiếu`
              : entry.displayName;
        this.srLiveEl.textContent = `${JUDGMENT_PHASE_TITLES_VI[phase]} — ${sub}`;
      }
    }
    this.activeProgress = u;

    // 1. Always clear to transparent so the REAL LIVE Phaser village map renders underneath!
    c.save();
    c.clearRect(0, 0, cw, ch);

    const scale = Math.min(cw / LOGICAL_W, ch / LOGICAL_H);
    const ox = (cw - LOGICAL_W * scale) * 0.5;
    const oy = (ch - LOGICAL_H * scale) * 0.5;

    const gender = entry.gender;
    const name = entry.displayName;
    const reduced = this.reducedMotion;
    const ghostAuthorized = this.isViewerGhostAuthorized();

    if (isStagePhase) {
      // 2a. Moody twilight veil + vignette over the live village during stage cutaway (0..4.8s)
      c.fillStyle = 'rgba(16, 30, 37, 0.76)';
      c.fillRect(0, 0, cw, ch);

      const cxView = cw * 0.5;
      const cyView = ch * 0.51;
      const vigR = Math.hypot(cw, ch) * 0.55;
      const vig = c.createRadialGradient(cxView, cyView, vigR * 0.14, cxView, cyView, vigR);
      vig.addColorStop(0, 'rgba(5, 10, 20, 0)');
      vig.addColorStop(1, 'rgba(7, 14, 24, 0.72)');
      c.fillStyle = vig;
      c.fillRect(0, 0, cw, ch);

      c.translate(ox, oy);
      c.scale(scale, scale);

      // Wooden Judgment Stage (exact DTL V3 proportions from scene.js)
      const cx = 640;
      const sw = 770;
      const sh = (sw * JUDGMENT_STAGE_DIMENSIONS.height) / JUDGMENT_STAGE_DIMENSIONS.width;
      const base = 701;
      const top = base - sh;
      const deck = top + sh * 0.692;

      this.drawRadialHalo(c, cx, deck - 55, 300, 'rgba(242, 180, 85, 0.20)', 1);

      const accent = phase === 'instant_cut' ? 0 : phase === 'ceremonial_lift' ? easeSmooth(u) : 1;
      const stageImg = this.getTextureImage(JUDGMENT_TEXTURE_KEYS.stage);
      if (stageImg) {
        this.drawStageWithDecorativeAccent(c, stageImg, cx - sw * 0.5, top, sw, sh, reduced ? 0 : accent);
      }

      this.drawSpotlightBeam(c, cx, deck, 1);

      // Two Uniformed NPC Guards present from Frame 0 (left faces right, right horizontally mirrored)
      const isLift = phase === 'ceremonial_lift';
      const gestureActive = isLift && u > 0.1 && u < 0.9;
      this.activeGuardPose = gestureActive ? 'gesture' : 'idle';
      this.drawUniformedGuard(c, cx - 163, deck, gestureActive, false, ms, reduced);
      this.drawUniformedGuard(c, cx + 163, deck, gestureActive, true, ms, reduced);

      // Hovering Eliminated Character present in center from Frame 0 (NO escort, NO stair walk)
      const rise = phase === 'instant_cut' ? 0 : isLift ? easeSmooth(u) : 1;
      const fade = phase === 'spirit_transform' ? easeSmooth(u) : 0;
      const lift = reduced ? 0 : rise * 39;
      const bodyFoot = deck - 20 - lift;
      const bodyAlpha = 1 - clamp(fade * 2);

      this.drawEllipticalShadow(c, cx, deck, 92, 0.2 * bodyAlpha * (1 - rise * 0.45));
      this.drawRadialHalo(c, cx, bodyFoot - 65, 109, 'rgba(248, 219, 133, 0.14)', 1 - fade);

      const bodyImg = this.getVictimBodyImage(entry);
      if (bodyImg && bodyAlpha > 0.01) {
        const nw = 'naturalWidth' in bodyImg ? bodyImg.naturalWidth : bodyImg.width;
        const nh = 'naturalHeight' in bodyImg ? bodyImg.naturalHeight : bodyImg.height;
        const hh = 176;
        const ww = hh * (nw / Math.max(1, nh));
        this.drawImageSafe(c, bodyImg, cx - ww * 0.5, bodyFoot - hh, ww, hh, bodyAlpha);
        if (fade < 0.15) {
          this.drawNameplate(c, name, cx, bodyFoot - hh - 13, true);
        }
      }

      if (isLift) {
        this.drawRisingParticles(c, cx, deck - 17, ms, 0.45 * rise, reduced);
        this.drawRadialHalo(c, cx, deck - 24, 94, 'rgba(247, 219, 145, 0.18)', rise);
      }

      // Dissolve into Ethereal Blue Spirit (3.0..4.8s)
      if (phase === 'spirit_transform') {
        const ghostAlpha = clamp((fade - 0.08) / 0.5);
        const gy = deck - 60 - (reduced ? 0 : fade * 56);
        this.drawSoulSprite(c, gender, cx, gy, 174, ghostAlpha);
        this.drawRisingParticles(c, cx, deck - 25, ms, ghostAlpha, reduced);
      }
    } else {
      // 2b. Return to REAL LIVE Phaser village map (4.8..9.0s: `memorial` & `result`).
      // Guards are completely gone; real `SeatGhostLayer` handles seat->grave crossfade and
      // viewer-authorized persistent ghosts directly on the live village map!
      this.activeGuardPose = null;
      c.translate(ox, oy);
      c.scale(scale, scale);

      // Dev preview fallback ONLY when no active SeatGhostLayer round exists
      if (this.isDevPreview && !this.scene.seatGhost?.isRoundActive()) {
        this.drawDevPreviewMemorialFallback(c, entry, ms, ghostAuthorized, reduced);
      }
    }

    // 3. Top-left DTL badge + Top-center Forest-Green & Gold Verdict Banner (matches V3 storyboard)
    this.drawRoundedPanel(c, 18, 14, 117, 55, 10, 'rgba(56, 43, 30, 0.92)', '#bd9859', 1.6);
    this.drawTextCentered(c, 'DTL', 76.5, 42, 28, '#ffe3ae', 700, true);

    const headerTitle = JUDGMENT_PHASE_TITLES_VI[phase];
    const roleSuffix =
      (phase === 'memorial' || phase === 'result') && entry.revealedRoleId
        ? ` · ${getRoleDefinition(entry.revealedRoleId).nameVi}`
        : '';
    const headerSub =
      phase === 'memorial' || phase === 'result'
        ? `${entry.outcomeTextVi}${roleSuffix}`
        : entry.finalVoteCount !== null
          ? `${name} · ${entry.finalVoteCount} phiếu`
          : name;

    this.drawRoundedPanel(c, LOGICAL_W / 2 - 309, 13, 618, 68, 13, 'rgba(36, 56, 45, 0.93)', '#bd9859', 1.8);
    this.drawTextCentered(c, headerTitle, LOGICAL_W / 2, 36, 23, '#ffe0a3', 700, true);
    this.drawTextCentered(c, headerSub, LOGICAL_W / 2, 61, 17, '#fff0d2', 500, false);

    // Bottom-left viewer-perspective indicator during map memorial & result phases
    if (phase === 'memorial' || phase === 'result') {
      const viewText = ghostAuthorized ? 'Góc nhìn người đã bị loại' : 'Góc nhìn dân làng';
      this.drawRoundedPanel(c, 27, LOGICAL_H - 66, 330, 39, 10, 'rgba(29, 51, 45, 0.91)', '#98aa79', 1.4);
      this.drawTextAligned(c, viewText, 44, LOGICAL_H - 46, 16, '#e3f0cc', 700, 'left');
    }

    // 4. Thin warm gold timeline progress bar along bottom edge of full viewport
    c.restore();
    c.save();
    const barH = Math.max(5, Math.round(5 * Math.min(window.devicePixelRatio || 1, 2)));
    c.fillStyle = 'rgba(24, 39, 30, 0.88)';
    c.fillRect(0, ch - barH, cw, barH);
    c.fillStyle = '#e6bc74';
    c.fillRect(0, ch - barH, (cw * ms) / JUDGMENT_V3_MANIFEST.durationMs, barH);
    c.restore();
  }

  /**
   * Renders `stage.png` with the subtle non-graphic 12% decorative ornament contraction
   * on the top ornament slice ONLY (never touches or attaches to the character).
   */
  private drawStageWithDecorativeAccent(
    c: CanvasRenderingContext2D,
    im: HTMLImageElement | HTMLCanvasElement,
    x: number,
    y: number,
    w: number,
    h: number,
    accent: number
  ): void {
    const iw = 'naturalWidth' in im ? im.naturalWidth : im.width;
    const ih = 'naturalHeight' in im ? im.naturalHeight : im.height;
    if (iw <= 0 || ih <= 0) return;

    const sx = w / iw;
    const sy = h / ih;
    const L = Math.round((389 / 844) * iw);
    const R = Math.round((457 / 844) * iw);
    const T0 = Math.round((92 / 721) * ih);
    const B = Math.round((260 / 721) * ih);

    const drawSlice = (
      ax: number,
      ay: number,
      aw: number,
      ah: number,
      dx = ax,
      dy = ay,
      dh = ah
    ) => {
      if (aw <= 0 || ah <= 0 || dh <= 0) return;
      c.drawImage(im, ax, ay, aw, ah, x + dx * sx, y + dy * sy, aw * sx, dh * sy);
    };

    drawSlice(0, 0, iw, T0);
    drawSlice(0, B, iw, ih - B);
    drawSlice(0, T0, L, B - T0);
    drawSlice(R, T0, iw - R, B - T0);
    drawSlice(L, T0, R - L, B - T0, L, T0, (B - T0) * (1 - 0.12 * clamp(accent)));
  }

  private drawUniformedGuard(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    gesture: boolean,
    mirror: boolean,
    ms: number,
    reduced: boolean
  ): void {
    const key = gesture ? JUDGMENT_TEXTURE_KEYS.guardGesture : JUDGMENT_TEXTURE_KEYS.guardIdle;
    const im = this.getTextureImage(key);
    if (!im) return;
    const nw = 'naturalWidth' in im ? im.naturalWidth : im.width;
    const nh = 'naturalHeight' in im ? im.naturalHeight : im.height;
    const h = 195;
    const w = h * (nw / Math.max(1, nh));
    const bob = reduced ? 0 : Math.sin(ms / 230) * 1.2;

    this.drawEllipticalShadow(c, x, y, w, 0.23);
    c.save();
    c.translate(x, y + bob);
    if (mirror) c.scale(-1, 1);
    c.drawImage(im, -w * 0.5, -h, w, h);
    c.restore();
  }

  private drawSpotlightBeam(c: CanvasRenderingContext2D, cx: number, deck: number, alpha: number): void {
    c.save();
    c.beginPath();
    c.moveTo(cx - 24, 80);
    c.lineTo(cx + 24, 80);
    c.lineTo(cx + 99, deck + 30);
    c.lineTo(cx - 99, deck + 30);
    c.closePath();
    const g = c.createLinearGradient(0, 80, 0, deck);
    g.addColorStop(0, 'rgba(255, 225, 165, 0.04)');
    g.addColorStop(1, 'rgba(255, 233, 174, 0.36)');
    c.globalAlpha = clamp(alpha);
    c.fillStyle = g;
    c.fill();
    c.restore();
    this.drawRadialHalo(c, cx, deck - 36, 166, 'rgba(255, 210, 118, 0.22)', alpha);
  }

  private drawSoulSprite(
    c: CanvasRenderingContext2D,
    gender: JudgmentGender,
    x: number,
    y: number,
    h: number,
    alpha: number
  ): void {
    const key = gender === 'female' ? JUDGMENT_TEXTURE_KEYS.femaleGhost : JUDGMENT_TEXTURE_KEYS.maleGhost;
    const im = this.getTextureImage(key);
    if (!im || alpha <= 0) return;
    const nw = 'naturalWidth' in im ? im.naturalWidth : im.width;
    const nh = 'naturalHeight' in im ? im.naturalHeight : im.height;
    const w = h * (nw / Math.max(1, nh));
    this.drawRadialHalo(c, x, y - h * 0.52, h * 0.8, 'rgba(98, 216, 255, 0.32)', alpha);
    this.drawImageSafe(c, im, x - w * 0.5, y - h, w, h, alpha);
  }

  private drawRisingParticles(
    c: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    ms: number,
    alpha: number,
    reduced: boolean
  ): void {
    if (alpha <= 0) return;
    const count = reduced ? 6 : 18;
    for (let i = 0; i < count; i++) {
      const p = reduced ? 0.45 : ((i * 47 + ms * 0.095) % 240) / 240;
      const ang = i * 2.399;
      c.save();
      c.globalAlpha = clamp((1 - p) * alpha * 0.8);
      c.fillStyle = i % 3 ? '#cff8ff' : '#f4de9a';
      c.beginPath();
      c.arc(cx + Math.cos(ang) * (20 + 52 * p), cy - p * 156 + Math.sin(ang) * 9, 1.4 + (i % 3) * 0.65, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  }

  private drawDevPreviewMemorialFallback(
    c: CanvasRenderingContext2D,
    entry: PublicJudgmentTargetEntry,
    ms: number,
    ghostAuthorized: boolean,
    reduced: boolean
  ): void {
    const mem = sampleJudgmentMemorialBlend(ms, JUDGMENT_V3_MANIFEST);
    const graveImg = this.getTextureImage(JUDGMENT_TEXTURE_KEYS.grave);
    const cx = 381;
    const cy = 484;
    const w = 78;
    if (graveImg && mem.grave > 0) {
      const nw = 'naturalWidth' in graveImg ? graveImg.naturalWidth : graveImg.width;
      const nh = 'naturalHeight' in graveImg ? graveImg.naturalHeight : graveImg.height;
      const h = w * (nh / Math.max(1, nw));
      this.drawImageSafe(c, graveImg, cx - w * 0.5, cy - h * 0.985, w, h, mem.grave);
      if (mem.grave > 0.4) {
        c.save();
        c.globalAlpha = mem.grave;
        this.drawTextCentered(c, entry.displayName, cx, cy - w * 0.64, 12, '#f4e2c4', 700, false);
        c.restore();
      }
    }
    if (ghostAuthorized && mem.ghost > 0) {
      const bob = reduced ? 0 : Math.sin(ms / 270) * 5;
      this.drawSoulSprite(c, entry.gender, cx, cy - 42 - bob, 132, mem.ghost);
      this.drawRisingParticles(c, cx, cy - 20, ms, mem.ghost, reduced);
      if (mem.ghost > 0.6) {
        this.drawNameplate(c, entry.displayName, cx, cy - 180 - bob, true);
      }
    } else if (mem.grave > 0) {
      this.drawRadialHalo(c, cx, cy - 24, 60, 'rgba(160, 222, 255, 0.14)', mem.grave);
    }
  }

  private drawEllipticalShadow(c: CanvasRenderingContext2D, x: number, y: number, w: number, alpha: number): void {
    if (alpha <= 0) return;
    c.save();
    c.globalAlpha = clamp(alpha);
    c.fillStyle = '#18201a';
    c.beginPath();
    c.ellipse(x, y + 3, w * 0.36, w * 0.095, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  private drawNameplate(c: CanvasRenderingContext2D, label: string, x: number, y: number, selected: boolean): void {
    c.save();
    c.font = '700 17px system-ui, -apple-system, "Segoe UI", sans-serif';
    const w = c.measureText(label).width + 22;
    this.drawRoundedPanel(
      c,
      x - w * 0.5,
      y - 13,
      w,
      26,
      7,
      selected ? 'rgba(80, 67, 38, 0.93)' : 'rgba(32, 53, 43, 0.91)',
      selected ? '#f0d38a' : '#b6a06c',
      1.4
    );
    this.drawTextCentered(c, label, x, y, 17, '#fff0d2', 700, false);
    c.restore();
  }

  private drawImageSafe(
    c: CanvasRenderingContext2D,
    im: HTMLImageElement | HTMLCanvasElement | null,
    x: number,
    y: number,
    w: number,
    h: number,
    alpha: number
  ): void {
    if (!im || alpha <= 0) return;
    c.save();
    c.globalAlpha = clamp(alpha);
    c.drawImage(im, x, y, w, h);
    c.restore();
  }

  private drawRadialHalo(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    color: string,
    opacity: number
  ): void {
    if (opacity <= 0) return;
    const g = c.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    c.save();
    c.globalAlpha = clamp(opacity);
    c.fillStyle = g;
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    c.restore();
  }

  private drawRoundedPanel(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string,
    stroke?: string,
    lineWidth = 1.6
  ): void {
    c.beginPath();
    if (typeof c.roundRect === 'function') {
      c.roundRect(x, y, w, h, r);
    } else {
      c.rect(x, y, w, h);
    }
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = lineWidth;
      c.stroke();
    }
  }

  private drawTextCentered(
    c: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    weight = 700,
    isTitle = false
  ): void {
    this.drawTextAligned(c, text, x, y, size, color, weight, 'center', isTitle);
  }

  private drawTextAligned(
    c: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    weight = 700,
    align: CanvasTextAlign = 'center',
    isTitle = false
  ): void {
    c.save();
    c.font = `${weight} ${size}px ${
      isTitle
        ? "'DTL Title', 'DTLRoleIntroTitle', Georgia, serif"
        : "system-ui, -apple-system, 'Segoe UI', sans-serif"
    }`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillStyle = color;
    c.fillText(text, x, y);
    c.restore();
  }

  public getTelemetry(): JudgmentSceneTelemetry {
    const entry = this.active ? (this.resolvedEntries[this.entryIndex] ?? null) : null;
    const stageCutaway = this.isStageCutawayActive();
    return {
      version: '3.0.0',
      active: this.active,
      stageCutawayActive: stageCutaway,
      eventId: this.activeEvent?.eventId ?? null,
      phase: this.activePhase,
      progress: this.activeProgress,
      elapsedMs: Math.round(this.entryElapsedMs),
      durationMs: this.activeEvent?.durationMs ?? JUDGMENT_V3_MANIFEST.durationMs,
      entryIndex: this.entryIndex,
      entryCount: this.resolvedEntries.length,
      currentTargetId: entry?.playerId ?? null,
      currentTargetName: entry?.displayName ?? null,
      currentGender: entry?.gender ?? null,
      currentCharacterId: entry?.characterId ?? null,
      currentSeatId: entry?.seatId ?? null,
      currentVoteCount: entry?.finalVoteCount ?? null,
      revealedRoleId: entry?.revealedRoleId ?? null,
      guardNpcIds: stageCutaway ? JUDGMENT_GUARD_NPC_IDS : [],
      guardPose: stageCutaway ? this.activeGuardPose : null,
      victimHoveringOnFrameZero: this.active,
      ghostAuthorizedForViewer: this.isViewerGhostAuthorized(),
      reducedMotion: this.reducedMotion,
      isSpectator: this.isSpectator,
      lastDecisionReason: this.lastDecisionReason,
      cameraZoomDelta: this.appliedCameraZoomDelta,
    };
  }

  public destroy(): void {
    this.cancel();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onResizeBound);
      window.removeEventListener('keydown', this.onKeyDownBound);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityBound);
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.overlayEl?.remove();
    this.overlayEl = null;
    this.canvasEl = null;
    this.ctx2d = null;
    this.fallbackImages.clear();
  }
}

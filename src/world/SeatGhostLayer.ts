import Phaser from 'phaser';
import type { Character } from '@/characters/Character';
import {
  GhostView,
  MemorialView,
  SEAT_GHOST_MANIFEST,
  SeatGhostView,
  memorialTransitionState,
} from '@/werewolf/SeatGhostAuthority';
import { ENV_DEPTH } from './EnvironmentLayers';
import type { WorldEnvironmentManager } from './WorldEnvironmentManager';

/** Bound per viewer by the match UI. The layer only ever sees what the server projects. */
export interface SeatGhostSource {
  getView(nowMs: number): SeatGhostView;
  /** Movement intent only; the server validates, clamps and integrates. */
  moveGhost(dx: number, dy: number, dtMs: number): void;
}

export interface SeatGhostHost {
  scene: Phaser.Scene;
  worldEnv: WorldEnvironmentManager;
  /** Raw actor lookup (ignores visibility). */
  getActor(playerId: string): Character | null;
  isJudgmentActive(): boolean;
  isMuted(): boolean;
}

interface MemorialVisual {
  memorial: MemorialView;
  startedAt: number;
  grave: Phaser.GameObjects.Image;
  name: Phaser.GameObjects.Text;
}

interface GhostVisual {
  playerId: string;
  container: Phaser.GameObjects.Container;
  glow: Phaser.GameObjects.Image;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  labelBg: Phaser.GameObjects.Graphics;
  x: number;
  y: number;
  facing: 'east' | 'west';
  phase: number;
}

export interface SeatGhostTelemetry {
  roundId: string | null;
  viewerId: string | null;
  viewerStatus: SeatGhostView['viewerStatus'] | null;
  graves: Array<{ seatId: string; playerId: string; name: string; x: number; y: number; alpha: number }>;
  ghosts: Array<{ playerId: string; x: number; y: number; facing: 'east' | 'west'; alpha: number }>;
  hiddenStools: string[];
  localGhostControl: boolean;
}

const M = SEAT_GHOST_MANIFEST;
const INSTANT = 1e9;

/**
 * Renders AGROU Seat & Ghost V1 inside the live Phaser village:
 * - one final prop per seat (stool OR named memorial grave, anchored exactly on the stool),
 * - the 2.2s public memorial transition (chair/avatar fade, grave rise, spirit appear),
 * - spirits (east/west mirrored, glow, bob, trail) for authorized eliminated viewers only,
 * - local spirit control by WASD/arrows or click/tap, sent to the server as intents.
 */
export class SeatGhostLayer {
  private readonly host: SeatGhostHost;
  private readonly scene: Phaser.Scene;
  private source: SeatGhostSource | null = null;
  private roundId: string | null = null;
  private viewerId: string | null = null;
  private lastView: SeatGhostView | null = null;
  private hydrated = false;
  private reducedMotion = false;
  private memorials = new Map<string, MemorialVisual>();
  private ghosts = new Map<string, GhostVisual>();
  private hiddenActors = new Set<string>();
  private speaking = new Map<string, number>();
  private clickTarget: { x: number; y: number } | null = null;
  private localControl = false;
  private lastMoveSentAt = 0;
  private fx: Phaser.GameObjects.Graphics;
  private keys: Record<'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT', Phaser.Input.Keyboard.Key> | null =
    null;

  constructor(host: SeatGhostHost) {
    this.host = host;
    this.scene = host.scene;
    this.fx = this.scene.add.graphics().setDepth(ENV_DEPTH.FOREGROUND - 2);
    const kb = this.scene.input.keyboard;
    if (kb) {
      const K = Phaser.Input.Keyboard.KeyCodes;
      this.keys = {
        W: kb.addKey(K.W, false),
        A: kb.addKey(K.A, false),
        S: kb.addKey(K.S, false),
        D: kb.addKey(K.D, false),
        UP: kb.addKey(K.UP, false),
        DOWN: kb.addKey(K.DOWN, false),
        LEFT: kb.addKey(K.LEFT, false),
        RIGHT: kb.addKey(K.RIGHT, false),
      };
    }
  }

  public bindSource(source: SeatGhostSource | null): void {
    this.source = source;
    if (!source) this.reset();
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
  }

  /** True while a server round with fixed seats is running. */
  public isRoundActive(): boolean {
    return Boolean(this.lastView?.roundId);
  }

  public isLocalGhostControlActive(): boolean {
    return this.localControl;
  }

  public setSpeakingGhosts(levels: Map<string, number>): void {
    this.speaking = levels;
  }

  /** Drop every visual and hydrate from the next snapshot without replaying old transitions. */
  public resync(): void {
    this.reset();
  }

  /** Click/tap on the map moves the local spirit. Returns true when the click was consumed. */
  public handlePointer(worldX: number, worldY: number): boolean {
    if (!this.localControl) return false;
    const b = M.ghostMotion.bounds;
    this.clickTarget = {
      x: Phaser.Math.Clamp(worldX, b.minX, b.maxX),
      y: Phaser.Math.Clamp(worldY, b.minY, b.maxY),
    };
    return true;
  }

  public getTelemetry(): SeatGhostTelemetry {
    return {
      roundId: this.roundId,
      viewerId: this.viewerId,
      viewerStatus: this.lastView?.viewerStatus ?? null,
      graves: [...this.memorials.values()].map((m) => ({
        seatId: m.memorial.seatId,
        playerId: m.memorial.playerId,
        name: m.name.text,
        x: Math.round(m.grave.x),
        y: Math.round(m.grave.y),
        alpha: Number(m.grave.alpha.toFixed(3)),
      })),
      ghosts: [...this.ghosts.values()].map((g) => ({
        playerId: g.playerId,
        x: Math.round(g.x),
        y: Math.round(g.y),
        facing: g.facing,
        alpha: Number(g.container.alpha.toFixed(3)),
      })),
      hiddenStools: [...this.memorials.keys()],
      localGhostControl: this.localControl,
    };
  }

  public update(deltaMs: number): void {
    this.fx.clear();
    if (!this.source) return;
    const view = this.source.getView(Date.now());
    if (view.roundId !== this.roundId) {
      this.reset();
      this.roundId = view.roundId;
    }
    this.lastView = view;
    if (!view.roundId) {
      this.localControl = false;
      return;
    }
    if (view.viewerId !== this.viewerId) {
      this.viewerId = view.viewerId;
      this.clickTarget = null;
    }

    const now = this.scene.time.now;
    this.syncMemorials(view, now);
    this.syncGhosts(view, now, deltaMs);
    this.driveLocalGhost(view, now, deltaMs);
    this.hydrated = true;
  }

  private stateFor(visual: MemorialVisual, now: number) {
    return memorialTransitionState(this.reducedMotion ? INSTANT : now - visual.startedAt);
  }

  private syncMemorials(view: SeatGhostView, now: number): void {
    const known = new Set(view.memorials.map((m) => m.seatId));
    for (const [seatId, visual] of this.memorials) {
      if (!known.has(seatId)) this.destroyMemorial(seatId, visual);
    }

    for (const m of view.memorials) {
      if (this.memorials.has(m.seatId)) continue;
      // Judgment V3 reveals the live map memorial right as the stage cutaway ends (t = 4.8s).
      if (m.source === 'judgment' && this.host.isJudgmentActive()) continue;
      const animate = this.hydrated && !this.reducedMotion;
      this.memorials.set(m.seatId, this.createMemorial(m, animate ? now : now - INSTANT));
      // Judgment V3 already plays spirit_depart.wav on the stage at t = 3.0s; avoid duplicate SFX.
      if (animate && m.source !== 'judgment') this.playDepartSound();
    }

    const tint = this.host.worldEnv.getPropTint();
    for (const visual of this.memorials.values()) {
      const st = this.stateFor(visual, now);
      const { seatId, playerId } = visual.memorial;
      this.host.worldEnv.setSeatPropAlpha(seatId, st.chair);

      const spec = this.host.worldEnv.getBenchSpec(seatId);
      const actor = this.host.getActor(playerId);
      if (actor) {
        if (st.avatar <= 0) {
          actor.setVisible(false);
        } else {
          actor.setAlpha(st.avatar);
        }
        this.hiddenActors.add(playerId);
      }

      if (!spec) {
        visual.grave.setVisible(false);
        visual.name.setVisible(false);
        continue;
      }
      const width = spec.spriteW * M.grave.widthMultiplierForSeat;
      const height = (width * M.grave.height) / M.grave.width;
      const lift = (1 - st.grave) * 9;
      const bottom = spec.spriteBottomY + lift;
      visual.grave
        .setVisible(st.grave > 0)
        .setPosition(spec.spriteX, bottom)
        .setDisplaySize(width, height)
        .setAlpha(st.grave)
        .setTint(tint)
        .setDepth(ENV_DEPTH.Y_SORT_OFFSET + spec.sitY - 2);

      const plateY = bottom - height * M.grave.anchor.y + height * M.grave.nameplate.y;
      this.fitName(visual.name, width * M.grave.nameplate.maxWidthRatio);
      visual.name
        .setVisible(st.grave > 0.72)
        .setPosition(spec.spriteX, plateY)
        .setAlpha(Phaser.Math.Clamp((st.grave - 0.72) / 0.28, 0, 1))
        .setDepth(ENV_DEPTH.Y_SORT_OFFSET + spec.sitY - 1);

      if (st.progress > 0 && st.progress < 1 && !this.reducedMotion) {
        this.drawDepartParticles(spec.spriteX, spec.sitY, st.progress);
      }
    }
  }

  private createMemorial(m: MemorialView, startedAt: number): MemorialVisual {
    const grave = this.scene.add
      .image(0, 0, M.textures.grave)
      .setOrigin(M.grave.anchor.x, M.grave.anchor.y)
      .setVisible(false);
    const name = this.scene.add
      .text(0, 0, m.displayName, {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#fff1d7',
        stroke: '#3b3328',
        strokeThickness: 1.5,
        resolution: 3,
      })
      .setOrigin(0.5, 0.5)
      .setVisible(false);
    return { memorial: { ...m }, startedAt, grave, name };
  }

  /** Carves the live name into the plate: shrink to fit, then ellipsize. */
  private fitName(text: Phaser.GameObjects.Text, maxWidth: number): void {
    if (text.getData('fitFor') === maxWidth) return;
    text.setData('fitFor', maxWidth);
    let size = Math.min(10, Math.max(6, maxWidth * 0.3));
    text.setFontSize(size);
    while (text.width > maxWidth && size > 6) {
      size -= 0.5;
      text.setFontSize(size);
    }
    let shown = text.text;
    while (text.width > maxWidth && shown.length > 2) {
      shown = shown.slice(0, -1);
      text.setText(shown + '…');
    }
  }

  private destroyMemorial(seatId: string, visual: MemorialVisual): void {
    visual.grave.destroy();
    visual.name.destroy();
    this.memorials.delete(seatId);
    this.host.worldEnv.setSeatPropAlpha(seatId, 1);
  }

  private memorialOf(playerId: string): MemorialVisual | undefined {
    for (const v of this.memorials.values()) if (v.memorial.playerId === playerId) return v;
    return undefined;
  }

  private syncGhosts(view: SeatGhostView, now: number, deltaMs: number): void {
    // Living viewers receive no ghost data at all, so this list is empty for them.
    const visible = view.ghosts.filter((g) => this.memorialOf(g.playerId));
    const ids = new Set(visible.map((g) => g.playerId));
    for (const [id, g] of this.ghosts) {
      if (!ids.has(id)) {
        g.container.destroy();
        this.ghosts.delete(id);
      }
    }

    const motion = !this.reducedMotion;
    const k = Math.min(1, deltaMs / 70);
    for (const gv of visible) {
      let g = this.ghosts.get(gv.playerId);
      if (!g) {
        g = this.createGhost(gv);
        this.ghosts.set(gv.playerId, g);
      }
      g.x += (gv.x - g.x) * k;
      g.y += (gv.y - g.y) * k;
      if (Math.hypot(gv.x - g.x, gv.y - g.y) > 120) {
        g.x = gv.x;
        g.y = gv.y;
      }
      g.facing = gv.facing;

      const st = this.stateFor(this.memorialOf(gv.playerId)!, now);
      const fade = st.ghost;
      const bob = motion ? M.ghostMotion.bobAmplitude * Math.sin(now / 460 + g.phase) : 0;
      const rise = (1 - st.ghost) * 8;
      const baseY = g.y - M.ghostMotion.hover - bob + rise;
      const isSelf = gv.playerId === view.viewerId;
      const speakLevel = this.speaking.get(gv.playerId) ?? 0;

      g.container.setPosition(g.x, baseY).setAlpha(0.94 * fade).setVisible(fade > 0);
      g.container.setDepth(ENV_DEPTH.Y_SORT_OFFSET + g.y + 40);
      g.sprite.setFlipX(g.facing === 'west');
      const pulse = motion ? 1 + 0.06 * Math.sin(now / 300 + g.phase) : 1;
      g.glow.setScale((1 + speakLevel * 0.45) * pulse * (g.glow.getData('baseScale') as number));
      g.glow.setAlpha(0.3 + speakLevel * 0.35);
      const labelAlpha = fade > 0.6 ? 1 : 0;
      g.label.setAlpha(labelAlpha);
      g.labelBg.setAlpha(labelAlpha);

      if (fade > 0 && motion) this.drawTrail(g, baseY, now, fade);
      if (isSelf && fade > 0.5) {
        this.fx.lineStyle(2, 0x9de6fb, 0.55 * fade);
        this.fx.strokeEllipse(g.x, g.y + 2, 48, 16);
      }
    }
  }

  private createGhost(gv: GhostView): GhostVisual {
    const tex = gv.gender === 'female' ? M.textures.ghostFemale : M.textures.ghostMale;
    const [nw, nh] = M.ghostNative[gv.gender];
    const h = M.ghostMotion.drawHeight;
    const w = (h * nw) / nh;
    const glowKey = this.scene.textures.exists('vfx_glow') ? 'vfx_glow' : tex;
    const glow = this.scene.add
      .image(0, -h * 0.42, glowKey)
      .setTint(0x62d2ff)
      .setBlendMode(Phaser.BlendModes.ADD);
    glow.setDisplaySize(h * 1.05, h * 1.05);
    glow.setData('baseScale', glow.scaleX);
    const sprite = this.scene.add.image(0, 0, tex).setOrigin(0.5, 1).setDisplaySize(w, h);
    const isSelf = gv.playerId === this.lastView?.viewerId;
    const alreadyNamedSelf = gv.displayName.trim().toLowerCase() === 'bạn';
    const label = this.scene.add
      .text(0, -h - 12, `${gv.displayName}${isSelf && !alreadyNamedSelf ? ' · Bạn' : ''} · Linh hồn`, {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '11.5px',
        fontStyle: 'bold',
        color: '#d8f6ff',
        resolution: 2,
      })
      .setOrigin(0.5, 0.5);
    const labelBg = this.scene.add.graphics();
    const pw = Math.ceil(label.width) + 16;
    labelBg.fillStyle(0x142e42, 0.9);
    labelBg.fillRoundedRect(-pw / 2, -h - 23, pw, 22, 6);
    labelBg.lineStyle(1.25, isSelf ? 0xf3ca79 : 0x8ad6f4, 1);
    labelBg.strokeRoundedRect(-pw / 2, -h - 23, pw, 22, 6);
    const container = this.scene.add.container(gv.x, gv.y, [glow, sprite, labelBg, label]);
    let phase = 0;
    for (const ch of gv.playerId) phase = (phase * 31 + ch.charCodeAt(0)) % 997;
    return {
      playerId: gv.playerId,
      container,
      glow,
      sprite,
      label,
      labelBg,
      x: gv.x,
      y: gv.y,
      facing: gv.facing,
      phase: phase / 97,
    };
  }

  /** Small blue wisps behind the direction of travel; independent from body and collider. */
  private drawTrail(g: GhostVisual, baseY: number, now: number, fade: number): void {
    const back = g.facing === 'west' ? 1 : -1;
    for (let i = 0; i < 7; i++) {
      const p = (now / 780 + i / 7) % 1;
      const x = g.x + back * (11 + p * 38);
      const y = baseY - 16 + Math.sin(p * Math.PI * 2 + i) * 8 + p * 11;
      this.fx.fillStyle(0x97e7ff, 0.62 * (1 - p) * fade);
      this.fx.fillCircle(x, y, 2 * (1 - p) + 0.5);
    }
  }

  private drawDepartParticles(x: number, y: number, progress: number): void {
    const a = 0.7 * Math.sin(progress * Math.PI);
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI * 2) / 12 + progress * 2;
      const r = 9 + progress * 29;
      this.fx.fillStyle(0xb2e7ff, a);
      this.fx.fillCircle(x + Math.cos(ang) * r, y - 15 + Math.sin(ang) * r * 0.45 - 27 * progress, 1.8);
    }
  }

  private driveLocalGhost(view: SeatGhostView, now: number, deltaMs: number): void {
    const own = this.memorialOf(view.viewerId);
    const ready =
      view.permissions.ghostControl && Boolean(own) && this.stateFor(own!, now).progress >= 1;
    this.localControl = ready;
    if (!ready || !this.source) {
      this.clickTarget = null;
      return;
    }

    let ix = 0;
    let iy = 0;
    if (this.keys && !isTypingInInput()) {
      const k = this.keys;
      if (k.A.isDown || k.LEFT.isDown) ix -= 1;
      if (k.D.isDown || k.RIGHT.isDown) ix += 1;
      if (k.W.isDown || k.UP.isDown) iy -= 1;
      if (k.S.isDown || k.DOWN.isDown) iy += 1;
    }
    const self = view.ghosts.find((g) => g.playerId === view.viewerId);
    if (ix !== 0 || iy !== 0) {
      this.clickTarget = null;
    } else if (this.clickTarget && self) {
      const dx = this.clickTarget.x - self.x;
      const dy = this.clickTarget.y - self.y;
      if (Math.hypot(dx, dy) < 3) {
        this.clickTarget = null;
      } else {
        ix = dx;
        iy = dy;
      }
    }
    if (this.clickTarget) {
      this.fx.lineStyle(2, 0xabe9f9, 0.66);
      this.fx.strokeEllipse(this.clickTarget.x, this.clickTarget.y, 24, 10);
    }
    // Real elapsed time (Phaser's smoothed delta under-reports on slow frames); the server
    // still caps every step by its own clock.
    const nowReal = performance.now();
    const dt = this.lastMoveSentAt ? Math.min(250, nowReal - this.lastMoveSentAt) : deltaMs;
    this.lastMoveSentAt = nowReal;
    if (ix !== 0 || iy !== 0) this.source.moveGhost(ix, iy, dt);
  }

  private playDepartSound(): void {
    if (this.host.isMuted() || typeof Audio === 'undefined') return;
    try {
      const audio = new Audio(M.paths.departSfx);
      audio.volume = 0.55;
      void audio.play().catch(() => undefined);
    } catch {
      // Audio is optional
    }
  }

  private reset(): void {
    for (const [seatId, v] of this.memorials) this.destroyMemorial(seatId, v);
    for (const g of this.ghosts.values()) g.container.destroy();
    this.ghosts.clear();
    for (const id of this.hiddenActors) {
      const actor = this.host.getActor(id);
      if (actor && actor.active) actor.setVisible(true).setAlpha(1);
    }
    this.hiddenActors.clear();
    this.host.worldEnv.resetSeatProps();
    this.roundId = null;
    this.viewerId = null;
    this.lastView = null;
    this.hydrated = false;
    this.clickTarget = null;
    this.localControl = false;
    this.fx.clear();
  }
}

function isTypingInInput(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

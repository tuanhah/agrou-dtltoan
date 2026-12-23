import Phaser from 'phaser';
import { RoleEffectsAudio } from '@/audio/RoleEffectsAudio';
import { Character } from '@/characters/Character';
import {
  POINT_DEFAULT_HYSTERESIS_DEG,
  POINT_DIRECTION_LABELS_VI,
  PointDirection8,
  PointGender,
  PointPoseSelection,
  PointPosture,
  projectWorldPointToScreen,
  resolvePointGender,
  selectPointPose,
} from '@/characters/PointTargetRuntime';
import { ENV_DEPTH } from '@/world/EnvironmentLayers';

export type PointSelectionSource = 'playground' | 'vote' | 'skill' | 'preview';

export interface PointTargetStateSnapshot {
  active: boolean;
  isSelfSelection: boolean;
  sourceKind: PointSelectionSource | null;
  actorId: string | null;
  targetId: string | null;
  targetName: string | null;
  gender: PointGender | null;
  posture: PointPosture | null;
  direction: PointDirection8 | null;
  directionLabelVi: string | null;
  textureKey: string | null;
}

/**
 * Purely local world-space controller & renderer for AGROU Directional Point Target V1:
 * - Resolves 8-direction seated/standing full-body pointing pose dynamically from camera-projected
 *   screen coordinates with 5° sector boundary hysteresis.
 * - Renders private gold selection ring + chevron on target (distinct from public Voting HUD V2
 *   spotlights) and subtle self ring, behind character sprites & nameplates.
 * - Plays `target_select.wav` once per new target selection through the existing SFX mute bus.
 * - Never broadcasts private selection pose, facing, or target ID to other clients.
 */
export class PointTargetOverlay {
  private readonly scene: Phaser.Scene;
  private readonly audio: RoleEffectsAudio;

  private readonly groundGfx: Phaser.GameObjects.Graphics;
  private readonly chevronGfx: Phaser.GameObjects.Graphics;

  private actor: Character | null = null;
  private target: Character | null = null;
  private isSelfSelection = false;
  private sourceKind: PointSelectionSource | null = null;
  private prevDirection: PointDirection8 | null = null;
  private activePose: PointPoseSelection | null = null;
  private lastSoundTargetId: string | null = null;

  private reducedMotion = false;
  private clockMs = 0;

  private listeners = new Set<(state: PointTargetStateSnapshot) => void>();

  constructor(scene: Phaser.Scene, audio: RoleEffectsAudio) {
    this.scene = scene;
    this.audio = audio;

    if (typeof window !== 'undefined' && window.matchMedia) {
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    this.groundGfx = scene.add.graphics().setDepth(ENV_DEPTH.BUILDING_SHADOWS + 14);
    this.chevronGfx = scene.add.graphics().setDepth(ENV_DEPTH.WORLD_UI + 12);

    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.clear());
    scene.events.once(Phaser.Scenes.Events.DESTROY, () => this.clear());
  }

  public onChange(cb: (state: PointTargetStateSnapshot) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
    if (this.activePose || this.isSelfSelection) this.redraw();
  }

  public getActiveSource(): PointSelectionSource | null {
    return this.sourceKind;
  }

  public getSelectedTargetId(): string | null {
    return this.target?.active ? this.target.playerId : null;
  }

  /**
   * Selects a local pointing target for `actor`. Purely visual & local:
   * never mutates replicated facing, state machine, seat lock, or gameplay authority.
   */
  public setTarget(
    actor: Character | null,
    target: Character | null,
    options?: {
      source?: PointSelectionSource;
      playSound?: boolean;
      viewerId?: string;
      allowSelf?: boolean;
    }
  ): PointPoseSelection | null {
    if (!actor || !target || !actor.active || !target.active) {
      this.clear();
      return null;
    }

    // Self-selection (e.g., self-vote): NEVER compute a pointing vector from (0, 0),
    // never twist or override the seated V3 / idle pose — show only private local outline & checkmark.
    if (actor === target) {
      if (!options?.allowSelf) {
        this.clear();
        return null;
      }
      if (this.actor && this.actor !== actor && this.actor.active) {
        this.actor.clearLocalPointPose();
      }
      actor.clearLocalPointPose();
      const targetChanged = target.playerId !== this.lastSoundTargetId;
      this.actor = actor;
      this.target = target;
      this.isSelfSelection = true;
      this.sourceKind = options?.source ?? 'vote';
      this.prevDirection = null;
      this.activePose = null;

      if ((options?.playSound ?? true) && targetChanged) {
        this.lastSoundTargetId = target.playerId;
        this.audio.play('target_select', 0.45, options?.viewerId ?? actor.playerId);
      }

      this.redraw();
      this.emitChange();
      return null;
    }

    const gender = resolvePointGender(actor.characterId, actor.getAppearanceId());
    if (!gender) {
      this.clear();
      return null;
    }

    const posture = actor.getPointPosture();
    const cam = this.scene.cameras?.main;
    const srcScreen = projectWorldPointToScreen({ x: actor.x, y: actor.y }, cam);
    const tgtScreen = projectWorldPointToScreen({ x: target.x, y: target.y }, cam);

    const samePair = this.actor === actor && this.target === target && !this.isSelfSelection;
    const pose = selectPointPose(
      gender,
      posture,
      srcScreen,
      tgtScreen,
      samePair ? this.prevDirection : null,
      POINT_DEFAULT_HYSTERESIS_DEG
    );

    if (!pose) {
      this.clear();
      return null;
    }

    if (this.actor && this.actor !== actor) {
      this.actor.clearLocalPointPose();
    }

    const targetChanged = target.playerId !== this.lastSoundTargetId;
    this.actor = actor;
    this.target = target;
    this.isSelfSelection = false;
    this.sourceKind = options?.source ?? 'playground';
    this.prevDirection = pose.direction;
    this.activePose = pose;

    actor.setLocalPointPose(pose);

    if ((options?.playSound ?? true) && targetChanged) {
      this.lastSoundTargetId = target.playerId;
      this.audio.play('target_select', 0.45, options?.viewerId ?? actor.playerId);
    }

    this.redraw();
    this.emitChange();
    return pose;
  }

  public clear(onlySource?: PointSelectionSource): void {
    if (onlySource && this.sourceKind !== onlySource) return;

    const hadActive = Boolean(this.actor || this.target || this.activePose || this.isSelfSelection);
    if (this.actor && this.actor.active) {
      this.actor.clearLocalPointPose();
    }
    this.actor = null;
    this.target = null;
    this.isSelfSelection = false;
    this.sourceKind = null;
    this.prevDirection = null;
    this.activePose = null;
    this.lastSoundTargetId = null;

    this.groundGfx.clear();
    this.chevronGfx.clear();

    if (hadActive) {
      this.emitChange();
    }
  }

  public update(deltaMs: number): void {
    if (!this.actor || !this.target) return;

    // Auto-clear if either character disappears, dies/hides, or enters incompatible locomotion
    if (!this.actor.active || !this.target.active || !this.actor.visible || !this.target.visible) {
      this.clear();
      return;
    }
    if (this.sourceKind === 'playground') {
      const st = this.actor.getState();
      if (st === 'WALK' || st === 'RUN' || st === 'JUMP' || st === 'ROLL' || st === 'STAND_UP' || st === 'SIT_DOWN') {
        this.clear();
        return;
      }
    }

    this.clockMs += Math.min(deltaMs, 64);

    if (this.isSelfSelection || this.actor === this.target) {
      this.isSelfSelection = true;
      this.activePose = null;
      this.prevDirection = null;
      this.redraw();
      return;
    }

    const gender = resolvePointGender(this.actor.characterId, this.actor.getAppearanceId());
    if (!gender) {
      this.clear();
      return;
    }

    const posture = this.actor.getPointPosture();
    const cam = this.scene.cameras?.main;
    const srcScreen = projectWorldPointToScreen({ x: this.actor.x, y: this.actor.y }, cam);
    const tgtScreen = projectWorldPointToScreen({ x: this.target.x, y: this.target.y }, cam);

    const nextPose = selectPointPose(
      gender,
      posture,
      srcScreen,
      tgtScreen,
      this.prevDirection,
      POINT_DEFAULT_HYSTERESIS_DEG
    );

    if (!nextPose) {
      this.clear();
      return;
    }

    const poseChanged =
      !this.activePose ||
      nextPose.textureKey !== this.activePose.textureKey ||
      nextPose.direction !== this.activePose.direction;

    this.prevDirection = nextPose.direction;
    this.activePose = nextPose;
    this.actor.setLocalPointPose(nextPose);

    this.redraw();
    if (poseChanged) {
      this.emitChange();
    }
  }

  private redraw(): void {
    this.groundGfx.clear();
    this.chevronGfx.clear();

    if (!this.actor || !this.target || (!this.activePose && !this.isSelfSelection)) return;

    const a = this.actor;
    const t = this.target;
    const pulse = this.reducedMotion ? 0.84 : 0.72 + 0.18 * Math.sin(this.clockMs / 460);
    const groundY = (ch: Character) => ch.y + ch.getGroundRingRelY();

    if (this.isSelfSelection || a === t) {
      // Private self-selection highlight: soft mint/gold ground ring + local checkmark badge above nameplate.
      const gy = groundY(t);
      this.groundGfx.lineStyle(5.5, 0xadf0d0, pulse * 0.28);
      this.groundGfx.strokeEllipse(t.x, gy + 2, 84, 28);
      this.groundGfx.lineStyle(2.6, 0xadf0d0, Math.min(1, pulse + 0.14));
      this.groundGfx.strokeEllipse(t.x, gy + 2, 76, 25);

      const bob = this.reducedMotion ? 0 : Math.sin(this.clockMs / 360) * 2.2;
      const badgeY = t.y + t.getOverheadBaseRelY() - 34 + bob;
      this.chevronGfx.fillStyle(0x1f4b34, 0.96);
      this.chevronGfx.lineStyle(2, 0xadf0d0, 0.98);
      this.chevronGfx.fillCircle(t.x, badgeY, 10.5);
      this.chevronGfx.strokeCircle(t.x, badgeY, 10.5);
      // Crisp white/mint checkmark inside the badge
      this.chevronGfx.lineStyle(2.4, 0xeafff2, 1);
      this.chevronGfx.beginPath();
      this.chevronGfx.moveTo(t.x - 4.5, badgeY + 0.5);
      this.chevronGfx.lineTo(t.x - 1.2, badgeY + 4);
      this.chevronGfx.lineTo(t.x + 5, badgeY - 3.5);
      this.chevronGfx.strokePath();
      return;
    }

    // 1. Subtle mint self anchor ring behind selecting actor's feet
    this.groundGfx.lineStyle(2.2, 0xb3f1be, 0.72);
    this.groundGfx.strokeEllipse(a.x, groundY(a) + 3, 66, 20);

    // 2. Private golden selection ring behind selected target's feet
    //    (distinct from public Voting HUD V2 spotlight beam & wooden count badge)
    const ty = groundY(t);
    this.groundGfx.lineStyle(5.5, 0xffe1a0, pulse * 0.24);
    this.groundGfx.strokeEllipse(t.x, ty + 4, 82, 27);
    this.groundGfx.lineStyle(2.5, 0xffe5a2, pulse);
    this.groundGfx.strokeEllipse(t.x, ty + 4, 76, 25);

    // 3. Floating gold chevron cleanly above target's nameplate & crown (no collision)
    const bob = this.reducedMotion ? 0 : Math.sin(this.clockMs / 360) * 2.4;
    const chevBaseY = t.y + t.getOverheadBaseRelY() - 30 + bob;
    this.chevronGfx.fillStyle(0xffdb8d, 0.96);
    this.chevronGfx.lineStyle(1.8, 0x5c3b10, 0.85);
    this.chevronGfx.beginPath();
    this.chevronGfx.moveTo(t.x - 7.5, chevBaseY - 7);
    this.chevronGfx.lineTo(t.x + 7.5, chevBaseY - 7);
    this.chevronGfx.lineTo(t.x, chevBaseY + 2);
    this.chevronGfx.closePath();
    this.chevronGfx.fillPath();
    this.chevronGfx.strokePath();
  }

  public getState(): PointTargetStateSnapshot {
    const pose = this.activePose;
    return {
      active: Boolean(this.actor && this.target && (pose || this.isSelfSelection)),
      isSelfSelection: this.isSelfSelection,
      sourceKind: this.sourceKind,
      actorId: this.actor?.playerId ?? null,
      targetId: this.target?.playerId ?? null,
      targetName: this.target?.displayName ?? null,
      gender: pose?.gender ?? null,
      posture: pose?.posture ?? null,
      direction: pose?.direction ?? null,
      directionLabelVi: pose ? POINT_DIRECTION_LABELS_VI[pose.direction] : null,
      textureKey: pose?.textureKey ?? null,
    };
  }

  private emitChange(): void {
    const snap = this.getState();
    this.listeners.forEach((cb) => cb(snap));
  }
}

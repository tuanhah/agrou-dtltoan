import Phaser from 'phaser';
import { AnimationName, CharacterStateName, Direction8, SpriteAppearanceId } from '@/multiplayer/PlayerState';
import {
  getPointPoseByDirection,
  PointDirection8,
  PointGender,
  PointPoseSelection,
  PointPosture,
  projectWorldPointToScreen,
  selectPointPose,
} from './PointTargetRuntime';
import {
  getAppearanceTextureKey,
  getManifestForAppearance,
  getV3Clip,
  mapGameToV3Action,
  resolveV3Direction,
  sampleV3Clip,
  V3_ORIGIN_X,
  V3_ORIGIN_Y,
  V3_INGAME_PLAYBACK_RATE,
  V3_UNIFORM_SPRITE_SCALE,
  V3ActionName,
  V3Direction4,
  V3HorizontalDirection,
  V3SampleResult,
  V3UiActionName,
} from './SpriteV3Runtime';
import {
  computeSeatedV4Transform,
  resolveSeatedV4Pose,
  seatedV4FrameId,
  SeatedV4Action,
  SeatGroundSpec,
  SeatedV3Transform,
} from './SeatedSpritesV3';
import {
  computeSeatedV4CrownPlacement,
  computeSpriteV3FrameCrownPlacement,
  CrownPlacement,
  getMayorCrownTextureKey,
  pointDirToDirection8,
} from './MayorCrownV1';

/** Past every crouching frame of the chair clip. */
const SEATED_HOLD_MS = 400;

export interface SpriteV3PreviewConfig {
  active: boolean;
  action: V3UiActionName;
  direction: V3Direction4;
  speed: number;
  paused: boolean;
  repeat: boolean;
  targetSide: V3HorizontalDirection;
  lastSit: 'chair' | 'floor';
  pointTargetOverride?: {
    posture: PointPosture;
    direction: PointDirection8;
  } | null;
}

export interface SpriteV3UpdateParams {
  seatedOnStool?: boolean;
  seatGroundSpec?: SeatGroundSpec | null;
  dtMs: number;
  state: CharacterStateName;
  animation: AnimationName;
  direction8: Direction8;
  lastHorizontal: V3HorizontalDirection;
  lastSitMode: 'chair' | 'floor';
  speedRatio: number;
  worldX: number;
  worldY: number;
  targetWorldPos?: { x: number; y: number } | null;
  paused?: boolean;
  onEvent?: (eventName: string, originX: number, originY: number, dir: V3Direction4) => void;
}

export interface SpriteV3Telemetry {
  appearanceId: SpriteAppearanceId;
  textureKey: string;
  action: V3ActionName;
  direction: V3Direction4;
  pointDirection8: PointDirection8 | null;
  pointPosture: PointPosture | null;
  isLocalPointOverride: boolean;
  compositeSeat: boolean;
  compositeAction: SeatedV4Action | null;
  compositeDirection: Direction8 | null;
  compositeDrawHeight: number | null;
  seatedBubbleIcon: string | null;
  frameId: string;
  frameIndex: number;
  frameCount: number;
  visualLiftPx: number;
  elapsedMs: number;
  totalMs: number;
  finished: boolean;
}

/**
 * Full-body frame-by-frame sprite renderer for approved AGROU sprite packs
 * (Default Male V3 & Default Female V1).
 *
 * Strictly obeys integration requirements:
 * - Renders ONE complete pre-cut 384x384 PNG frame per tick (no split limbs/skeletal rig).
 * - Selects the texture set strictly by appearanceId (`default-male` / `default-female`)
 *   using namespaced texture cache keys so male and female textures never overwrite each other.
 * - Uses fixed normalized origin (192/384, 352/384) mapped to the character's ground anchor.
 * - Uses ONE identical uniform scale across every clip, direction, and appearance (zero stretching).
 * - Applies jump/run visualLiftPx ONLY to the sprite drawing offset, never moving physics/collider.
 */
export class SpriteV3Body extends Phaser.GameObjects.Container {
  private readonly frameImage: Phaser.GameObjects.Image;
  private readonly crownImage: Phaser.GameObjects.Image;
  private readonly emoteBubble: Phaser.GameObjects.Container;
  private readonly emoteBubbleText: Phaser.GameObjects.Text;
  private readonly thinkMark: Phaser.GameObjects.Text;

  private appearanceId: SpriteAppearanceId;
  private activeAction: V3ActionName = 'idle';
  private activeDirection: V3Direction4 = 'south';
  private lastDirection8: Direction8 = 'south';
  private lastHorizontalDir: V3HorizontalDirection = 'east';
  private clipElapsedMs = 0;
  private clipInstanceId = 0;
  private lastFiredEventClipId = -1;
  private lastSample: V3SampleResult | null = null;
  private currentFrameId = 'idle_south';
  private currentTextureKey = '';
  private localPointPose: PointPoseSelection | null = null;
  private activeRenderedPointPose: PointPoseSelection | null = null;
  private lastSocialPointDir: PointDirection8 | null = null;
  private lastSeatGroundSpec: SeatGroundSpec | null = null;
  private lastSeatTransform: SeatedV3Transform | null = null;
  private lastVisualLiftWorldPx = 0;
  private activeCompositeSeat = false;
  private activeCompositeAction: SeatedV4Action = 'idle';
  private activeCompositeDirection: Direction8 = 'south';
  private activeSeatedBubbleIcon: string | null = null;
  private activeVisualTopRelY: number | null = null;
  private mayorCrownVisible = false;
  private activeCrownPlacement: CrownPlacement | null = null;
  private currentCrownTextureKey = '';

  private previewConfig: SpriteV3PreviewConfig = {
    active: false,
    action: 'run',
    direction: 'east',
    speed: 1,
    paused: false,
    repeat: true,
    targetSide: 'east',
    lastSit: 'chair',
    pointTargetOverride: null,
  };

  constructor(scene: Phaser.Scene, appearanceId: SpriteAppearanceId = 'default-male') {
    super(scene, 0, 0);
    this.appearanceId = appearanceId;

    const preferredKey = getAppearanceTextureKey(appearanceId, 'idle_south');
    const fallbackViewKey = appearanceId === 'default-female' ? 'char_female_view_south' : 'char_male_view_south';
    const initialKey = scene.textures.exists(preferredKey) ? preferredKey : fallbackViewKey;
    this.currentTextureKey = initialKey;

    this.frameImage = scene.add
      .image(0, 0, initialKey)
      .setOrigin(V3_ORIGIN_X, V3_ORIGIN_Y)
      .setScale(V3_UNIFORM_SPRITE_SCALE);

    const initialCrownKey = getMayorCrownTextureKey('south');
    this.crownImage = scene.add
      .image(0, -100, scene.textures.exists(initialCrownKey) ? initialCrownKey : initialKey)
      .setOrigin(0.5, 1)
      .setVisible(false);
    this.currentCrownTextureKey = scene.textures.exists(initialCrownKey) ? initialCrownKey : '';

    // Compact wooden reaction bubble shown beside seated idle composite for emotes without dedicated seated art
    this.emoteBubble = scene.add.container(28, -82).setVisible(false);
    const bubbleBg = scene.add.graphics();
    bubbleBg.fillStyle(0x32251a, 0.92);
    bubbleBg.fillRoundedRect(-14, -14, 28, 28, 10);
    bubbleBg.lineStyle(1.6, 0xf4ce8e, 0.96);
    bubbleBg.strokeRoundedRect(-14, -14, 28, 28, 10);
    this.emoteBubbleText = scene.add
      .text(0, 0, '', {
        fontFamily: 'Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, Inter, sans-serif',
        fontSize: '15px',
        color: '#f6d69b',
      })
      .setOrigin(0.5, 0.5);
    this.emoteBubble.add([bubbleBg, this.emoteBubbleText]);

    this.thinkMark = scene.add
      .text(0, 0, '?', {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#516b61',
        stroke: '#f8fafc',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setVisible(false);

    this.add([this.frameImage, this.crownImage, this.emoteBubble, this.thinkMark]);
  }

  public static isLoadedInScene(
    scene: Phaser.Scene,
    appearanceId: SpriteAppearanceId = 'default-male'
  ): boolean {
    return (
      scene.textures.exists(getAppearanceTextureKey(appearanceId, 'idle_south')) &&
      scene.textures.exists(getAppearanceTextureKey(appearanceId, 'walk_east_01')) &&
      scene.textures.exists(getAppearanceTextureKey(appearanceId, 'run_east_01'))
    );
  }

  public getAppearanceId(): SpriteAppearanceId {
    return this.appearanceId;
  }

  public setAppearance(appearanceId: SpriteAppearanceId): void {
    if (this.appearanceId === appearanceId) return;
    this.appearanceId = appearanceId;
    // Force immediate texture rebind to the new appearance namespace while keeping uniform scale/anchor
    this.currentTextureKey = '';
    if (this.localPointPose) {
      const gender: PointGender = appearanceId === 'default-female' ? 'female' : 'male';
      const rebound = getPointPoseByDirection(
        gender,
        this.localPointPose.posture,
        this.localPointPose.direction
      );
      this.localPointPose = rebound;
      if (rebound && this.activeCompositeSeat && this.lastSeatGroundSpec) {
        if (
          this.applyCompositeSeatedFrame(
            'point',
            pointDirToDirection8(rebound.direction),
            this.lastSeatGroundSpec
          )
        ) {
          this.activeRenderedPointPose = rebound;
          return;
        }
      }
      if (rebound && this.scene.textures.exists(rebound.textureKey)) {
        this.activeCompositeSeat = false;
        this.activeVisualTopRelY = null;
        this.applyTextureKey(rebound.textureKey, `${rebound.gender}_${rebound.posture}_${rebound.direction}`, 0);
        return;
      }
    }
    if (this.activeCompositeSeat && this.lastSeatGroundSpec) {
      if (
        this.applyCompositeSeatedFrame(
          this.activeCompositeAction,
          this.activeCompositeDirection,
          this.lastSeatGroundSpec
        )
      ) {
        return;
      }
    }
    const liftWorld = (this.lastSample?.visualLiftPx ?? 0) * V3_UNIFORM_SPRITE_SCALE;
    const frameToBind = this.scene.textures.exists(getAppearanceTextureKey(appearanceId, this.currentFrameId))
      ? this.currentFrameId
      : `idle_${this.activeDirection}`;
    this.applyFrame(frameToBind, liftWorld);
  }

  /**
   * Purely local visual override for private target selection (voting, role skill targeting,
   * or local map player selection). Never modifies Character.direction, stateMachine, or network state.
   */
  public setLocalPointPose(pose: PointPoseSelection | null, seatGroundSpec?: SeatGroundSpec | null): void {
    if (seatGroundSpec !== undefined) {
      this.lastSeatGroundSpec = seatGroundSpec;
    }
    this.localPointPose = pose;
    if (pose) {
      // DTL Seated Actions V4: seated local targeting renders the one-piece V4 point composite
      // at the exact same SEATED_VISUAL_HEIGHT & ground origin (zero size jump, zero separate stool!).
      if (
        pose.posture === 'seated' &&
        this.lastSeatGroundSpec &&
        this.applyCompositeSeatedFrame(
          'point',
          pointDirToDirection8(pose.direction),
          this.lastSeatGroundSpec
        )
      ) {
        this.activeRenderedPointPose = pose;
        this.setSeatedEmoteBubble(null);
        this.thinkMark.setVisible(false);
        return;
      }
      if (this.scene.textures.exists(pose.textureKey)) {
        this.activeCompositeSeat = false;
        this.activeVisualTopRelY = null;
        this.activeRenderedPointPose = pose;
        this.setSeatedEmoteBubble(null);
        this.thinkMark.setVisible(false);
        this.applyTextureKey(pose.textureKey, `${pose.gender}_${pose.posture}_${pose.direction}`, 0);
        return;
      }
    } else {
      this.activeRenderedPointPose = null;
      this.currentTextureKey = '';
      // Ensure seated characters restore directly to their V4 composite chair pose (never flashing crouch frame 0)
      if (this.activeAction === 'chair' || this.activeAction === 'floor') {
        this.clipElapsedMs = Math.max(this.clipElapsedMs, SEATED_HOLD_MS);
      }
      if (
        this.lastSeatGroundSpec &&
        this.applyCompositeSeatedFrame('idle', this.lastDirection8, this.lastSeatGroundSpec)
      ) {
        return;
      }
      this.activeCompositeSeat = false;
      this.activeVisualTopRelY = null;
      const restoreBase =
        this.activeAction === 'chair'
          ? `chair_${this.activeDirection === 'west' ? 'west' : 'east'}`
          : this.activeAction === 'floor'
            ? `floor_${this.activeDirection === 'west' ? 'west' : 'east'}`
            : `idle_${this.activeDirection}`;
      const frameToRestore = this.scene.textures.exists(
        getAppearanceTextureKey(this.appearanceId, restoreBase)
      )
        ? restoreBase
        : `idle_${this.activeDirection}`;
      this.applyFrame(frameToRestore, 0);
    }
  }

  public getLocalPointPose(): PointPoseSelection | null {
    return this.localPointPose;
  }

  public getActiveRenderedPointPose(): PointPoseSelection | null {
    return this.activeRenderedPointPose;
  }

  public syncElapsedMs(elapsedMs: number): void {
    this.clipElapsedMs = Math.max(0, elapsedMs);
  }

  public setPreviewOverride(partial: Partial<SpriteV3PreviewConfig> & { restart?: boolean }): void {
    const prevAction = this.previewConfig.action;
    if (partial.action && (prevAction === 'chair' || prevAction === 'floor') && partial.action !== prevAction) {
      this.previewConfig.lastSit = prevAction;
    }
    this.previewConfig = { ...this.previewConfig, ...partial };
    if (partial.restart || (partial.action && partial.action !== prevAction)) {
      this.clipElapsedMs = 0;
      this.clipInstanceId++;
      this.lastFiredEventClipId = -1;
    }
  }

  public getPreviewConfig(): Readonly<SpriteV3PreviewConfig> {
    return { ...this.previewConfig };
  }

  public isPreviewOverrideActive(): boolean {
    return this.previewConfig.active;
  }

  public restartClip(): void {
    this.clipElapsedMs = 0;
    this.clipInstanceId++;
    this.lastFiredEventClipId = -1;
  }

  public reset(direction8: Direction8): void {
    this.activeAction = 'idle';
    this.activeDirection = resolveV3Direction('idle', direction8, 'east');
    this.lastDirection8 = direction8;
    this.activeCompositeSeat = false;
    this.activeVisualTopRelY = null;
    this.clipElapsedMs = 0;
    this.clipInstanceId++;
    this.lastFiredEventClipId = -1;
    this.applyFrame('idle_' + this.activeDirection, 0);
    this.thinkMark.setVisible(false);
  }

  /**
   * Advances the V3 animation sampler and updates the single full-body sprite texture + visual lift.
   * Returns visualLiftPx in world pixels so Character can scale the ground shadow cleanly.
   */
  public step(params: SpriteV3UpdateParams): { visualLiftWorldPx: number; visualLiftPx: number; sample: V3SampleResult } {
    this.lastDirection8 = params.direction8;
    this.lastHorizontalDir = params.lastHorizontal;
    this.lastSeatGroundSpec = params.seatedOnStool ? (params.seatGroundSpec ?? null) : null;
    let targetAction: V3ActionName;
    let targetDir: V3Direction4;
    let previewLoop = false;
    let stepDeltaMs = params.paused ? 0 : params.dtMs;

    // Dev-only Point Target V1 8-direction preview override
    if (this.previewConfig.active && this.previewConfig.pointTargetOverride) {
      const gender: PointGender = this.appearanceId === 'default-female' ? 'female' : 'male';
      const ov = this.previewConfig.pointTargetOverride;
      const pose = getPointPoseByDirection(gender, ov.posture, ov.direction);
      if (pose && this.scene.textures.exists(pose.textureKey)) {
        this.activeCompositeSeat = false;
        this.activeVisualTopRelY = null;
        this.activeAction = 'point';
        this.activeDirection =
          ov.direction.includes('west') ? 'west' : ov.direction.includes('east') ? 'east' : ov.direction === 'north' ? 'north' : 'south';
        this.activeRenderedPointPose = pose;
        this.thinkMark.setVisible(false);
        const frameId = `${pose.gender}_${pose.posture}_${pose.direction}`;
        this.applyTextureKey(pose.textureKey, frameId, 0);
        const sample: V3SampleResult = {
          frame: frameId,
          frameIndex: 0,
          frameCount: 1,
          totalMs: 1000,
          elapsedInClipMs: 0,
          progress: 0,
          visualLiftPx: 0,
          finished: false,
          next: null,
        };
        this.lastSample = sample;
        return { visualLiftWorldPx: 0, visualLiftPx: 0, sample };
      }
    }

    // Purely local directional point target override (private voting / skill selection / map target pick)
    if (!this.previewConfig.active && this.localPointPose) {
      // Keep underlying base action & elapsed clock synchronized so clearing returns seamlessly to held pose
      const baseAction = mapGameToV3Action(params.state, params.animation, params.lastSitMode);
      this.activeAction = params.seatedOnStool && (baseAction === 'idle' || baseAction === 'floor') ? 'chair' : baseAction;
      this.clipElapsedMs += Math.max(0, stepDeltaMs);

      const expectedGender: PointGender = this.appearanceId === 'default-female' ? 'female' : 'male';
      const pose =
        this.localPointPose.gender === expectedGender
          ? this.localPointPose
          : getPointPoseByDirection(expectedGender, this.localPointPose.posture, this.localPointPose.direction);
      if (pose) {
        this.localPointPose = pose;
        this.activeRenderedPointPose = pose;
        this.thinkMark.setVisible(false);
        this.setSeatedEmoteBubble(null);

        // Seated local targeting -> DTL V4 one-piece composite point sprite (same height & stool origin!)
        if (
          params.seatedOnStool &&
          params.seatGroundSpec &&
          params.state !== 'STAND_UP' &&
          this.applyCompositeSeatedFrame(
            'point',
            pointDirToDirection8(pose.direction),
            params.seatGroundSpec
          )
        ) {
          const sample: V3SampleResult = {
            frame: this.currentFrameId,
            frameIndex: 0,
            frameCount: 1,
            totalMs: 1000,
            elapsedInClipMs: 0,
            progress: 0,
            visualLiftPx: 0,
            finished: false,
            next: null,
          };
          this.lastSample = sample;
          return { visualLiftWorldPx: 0, visualLiftPx: 0, sample };
        }

        if (this.scene.textures.exists(pose.textureKey)) {
          this.activeCompositeSeat = false;
          this.activeVisualTopRelY = null;
          const frameId = `${pose.gender}_${pose.posture}_${pose.direction}`;
          this.applyTextureKey(pose.textureKey, frameId, 0);
          const sample: V3SampleResult = {
            frame: frameId,
            frameIndex: 0,
            frameCount: 1,
            totalMs: 1000,
            elapsedInClipMs: 0,
            progress: 0,
            visualLiftPx: 0,
            finished: false,
            next: null,
          };
          this.lastSample = sample;
          return { visualLiftWorldPx: 0, visualLiftPx: 0, sample };
        }
      }
    }

    this.activeRenderedPointPose = null;

    if (this.previewConfig.active) {
      const uiAct = this.previewConfig.action;
      targetAction =
        uiAct === 'stand'
          ? this.previewConfig.lastSit === 'floor'
            ? 'standFromFloor'
            : 'standFromChair'
          : uiAct;

      const isFocused = uiAct === 'heart' || uiAct === 'point';
      const rawDir: V3Direction4 = isFocused ? this.previewConfig.targetSide : this.previewConfig.direction;
      targetDir = resolveV3Direction(
        targetAction,
        rawDir,
        this.previewConfig.direction === 'west' ? 'west' : 'east',
        isFocused ? (this.previewConfig.targetSide === 'east' ? 100 : -100) : null
      );
      previewLoop =
        this.previewConfig.repeat && !['chair', 'floor', 'stand'].includes(uiAct);
      stepDeltaMs = this.previewConfig.paused ? 0 : params.dtMs * this.previewConfig.speed;
    } else {
      targetAction = mapGameToV3Action(params.state, params.animation, params.lastSitMode);
      // There are no seated dialogue or sleep variants in the V3 package.
      if(params.seatedOnStool && (targetAction==='idle' || targetAction==='floor' || params.animation==='waking_up')) {
        targetAction='chair';
      }
      const targetDx = params.targetWorldPos ? params.targetWorldPos.x - params.worldX : null;
      targetDir = resolveV3Direction(targetAction, params.direction8, params.lastHorizontal, targetDx);

      // Synchronize locomotion gait cadence with actual movement speed (normalized per mode so walk isn't half-speed!)
      if (targetAction === 'walk') {
        const walkNorm = params.speedRatio > 0.05 ? params.speedRatio / 0.51 : 1;
        stepDeltaMs *= Math.max(0.78, Math.min(1.38, walkNorm)) * V3_INGAME_PLAYBACK_RATE;
      } else if (targetAction === 'run') {
        const runNorm = params.speedRatio > 0.05 ? params.speedRatio : 1;
        stepDeltaMs *= Math.max(0.85, Math.min(1.32, runNorm)) * V3_INGAME_PLAYBACK_RATE;
      } else if (targetAction !== 'idle') {
        stepDeltaMs *= V3_INGAME_PLAYBACK_RATE;
      }
    }

    // Restart clip clock whenever logical action changes (or non-locomotion direction changes)
    const actionChanged = targetAction !== this.activeAction;
    const isLoco = targetAction === 'walk' || targetAction === 'run' || targetAction === 'idle';
    if (actionChanged || (!isLoco && targetDir !== this.activeDirection)) {
      this.activeAction = targetAction;
      this.activeDirection = targetDir;
      this.clipElapsedMs = 0;
      this.clipInstanceId++;
      this.lastFiredEventClipId = -1;
    } else {
      this.activeDirection = targetDir;
      this.clipElapsedMs += Math.max(0, stepDeltaMs);
    }
    // Only sitting down crouches; back from an emote the character is simply seated again
    if (!this.previewConfig.active && params.seatedOnStool && this.activeAction === 'chair' && params.state !== 'SIT_DOWN') {
      this.clipElapsedMs = Math.max(this.clipElapsedMs, SEATED_HOLD_MS);
    }

    const { clip, resolvedDirection } = getV3Clip(this.activeAction, this.activeDirection, this.appearanceId);
    this.activeDirection = resolvedDirection;
    const manifest = getManifestForAppearance(this.appearanceId);

    // Reset one-shot event guard across preview loop wrap-arounds
    const totalMs = clip.durationsMs.reduce((a, b) => a + b, 0);
    if ((clip.loop || previewLoop) && totalMs > 0) {
      const cycleIndex = Math.floor(this.clipElapsedMs / totalMs);
      const expectedInstance = this.clipInstanceId * 10000 + cycleIndex;
      if (this.lastFiredEventClipId !== expectedInstance && this.lastFiredEventClipId >= this.clipInstanceId * 10000) {
        // New loop cycle in preview -> allow event to fire once per cycle
      }
    }

    let sample = sampleV3Clip(clip, this.clipElapsedMs, previewLoop);

    // Match preview.js: when one-shot finishes with next === 'idle', display idle in resolved direction
    if (sample.finished && clip.next === 'idle' && !clip.holdLast) {
      const idleId = `idle_${resolvedDirection}`;
      if (manifest.frames[idleId]) {
        sample = { ...sample, frame: idleId, visualLiftPx: 0 };
      }
    }

    // Fire one-shot clip event (e.g. heartProjectile at 450ms) strictly ONCE per clip instance/loop
    if (clip.event && params.onEvent) {
      const cycleIndex = (clip.loop || previewLoop) && totalMs > 0 ? Math.floor(this.clipElapsedMs / totalMs) : 0;
      const eventToken = this.clipInstanceId * 10000 + cycleIndex;
      if (sample.elapsedInClipMs >= clip.event.atMs && this.lastFiredEventClipId !== eventToken) {
        this.lastFiredEventClipId = eventToken;
        const sign = resolvedDirection === 'east' ? 1 : -1;
        const handOriginX = params.worldX + sign * 40 * V3_UNIFORM_SPRITE_SCALE;
        const handOriginY = params.worldY - 197 * V3_UNIFORM_SPRITE_SCALE;
        params.onEvent(clip.event.name, handOriginX, handOriginY, resolvedDirection);
      }
    }

    // DTL Seated Actions V4: ANY alive seated state on a stool (idle, pointing, like, AND every
    // other emote — heart, dislike, thinking, waving, clapping, laughing, crying, shocked, jump, etc.)
    // stays strictly on the unified one-piece V4 composite at SEATED_VISUAL_HEIGHT * depthScale.
    // Never switches to a standing sprite, never changes size, never re-shows a duplicate stool!
    if (
      !this.previewConfig.active &&
      params.seatedOnStool &&
      params.seatGroundSpec &&
      params.state !== 'STAND_UP'
    ) {
      let socialPointDir: Direction8 | null = null;
      if (params.animation === 'pointing') {
        if (params.targetWorldPos) {
          const gender: PointGender = this.appearanceId === 'default-female' ? 'female' : 'male';
          const cam = this.scene.cameras?.main;
          const srcScreen = projectWorldPointToScreen({ x: params.worldX, y: params.worldY }, cam);
          const tgtScreen = projectWorldPointToScreen(params.targetWorldPos, cam);
          const pose = selectPointPose(gender, 'seated', srcScreen, tgtScreen, this.lastSocialPointDir);
          if (pose) {
            this.lastSocialPointDir = pose.direction;
            this.activeRenderedPointPose = pose;
            socialPointDir = pointDirToDirection8(pose.direction);
          }
        }
      } else {
        this.lastSocialPointDir = null;
      }

      const resolved = resolveSeatedV4Pose({
        state: params.state,
        animation: params.animation,
        seatFacing: params.direction8,
        socialPointDirection: socialPointDir,
      });

      if (this.applyCompositeSeatedFrame(resolved.action, resolved.direction, params.seatGroundSpec)) {
        this.lastSample = sample;
        this.thinkMark.setVisible(false);
        this.setSeatedEmoteBubble(resolved.bubbleIcon);
        return { visualLiftWorldPx: 0, visualLiftPx: 0, sample };
      }
    }

    // Standing public intentional social `point` emote (not seated on a stool)
    if (
      !this.previewConfig.active &&
      this.activeAction === 'point' &&
      params.targetWorldPos &&
      (sample.frame.endsWith('_hold') || sample.frame.endsWith('_prepare'))
    ) {
      const gender: PointGender = this.appearanceId === 'default-female' ? 'female' : 'male';
      const cam = this.scene.cameras?.main;
      const srcScreen = projectWorldPointToScreen({ x: params.worldX, y: params.worldY }, cam);
      const tgtScreen = projectWorldPointToScreen(params.targetWorldPos, cam);
      const pose = selectPointPose(gender, 'standing', srcScreen, tgtScreen, this.lastSocialPointDir);
      if (pose && this.scene.textures.exists(pose.textureKey)) {
        this.activeCompositeSeat = false;
        this.activeVisualTopRelY = null;
        this.lastSocialPointDir = pose.direction;
        this.activeRenderedPointPose = pose;
        this.lastSample = sample;
        this.thinkMark.setVisible(false);
        this.setSeatedEmoteBubble(null);
        const visualLiftWorldPx = sample.visualLiftPx * V3_UNIFORM_SPRITE_SCALE;
        this.applyTextureKey(
          pose.textureKey,
          `${pose.gender}_${pose.posture}_${pose.direction}`,
          visualLiftWorldPx
        );
        return { visualLiftWorldPx, visualLiftPx: sample.visualLiftPx, sample };
      }
    } else if (this.activeAction !== 'point') {
      this.lastSocialPointDir = null;
    }

    this.activeCompositeSeat = false;
    this.activeVisualTopRelY = null;
    this.setSeatedEmoteBubble(null);
    this.lastSample = sample;
    const visualLiftWorldPx = sample.visualLiftPx * V3_UNIFORM_SPRITE_SCALE;
    this.applyFrame(sample.frame, visualLiftWorldPx);

    // Subtle '?' glyph during standing think_*_hold (matching preview.js)
    const showThink = this.activeAction === 'think' && sample.frame.endsWith('_hold');
    this.thinkMark.setVisible(showThink);
    if (showThink) {
      const sign = resolvedDirection === 'east' ? 1 : -1;
      this.thinkMark.setPosition(sign * 52 * V3_UNIFORM_SPRITE_SCALE, -253 * V3_UNIFORM_SPRITE_SCALE);
    }

    return { visualLiftWorldPx, visualLiftPx: sample.visualLiftPx, sample };
  }

  private setSeatedEmoteBubble(icon: string | null): void {
    this.activeSeatedBubbleIcon = icon;
    if (!icon || !this.activeCompositeSeat || this.activeVisualTopRelY === null) {
      this.emoteBubble.setVisible(false);
      return;
    }
    if (this.emoteBubbleText.text !== icon) {
      this.emoteBubbleText.setText(icon);
    }
    const bob = Math.sin((this.scene.time?.now ?? 0) / 260) * 2.2;
    this.emoteBubble
      .setPosition(28, Math.round(this.activeVisualTopRelY + 20 + bob))
      .setVisible(true);
  }

  private applyCompositeSeatedFrame(
    action: SeatedV4Action,
    direction8: Direction8,
    seatSpec: SeatGroundSpec
  ): boolean {
    let resolvedAction: SeatedV4Action = action;
    let frameId = seatedV4FrameId(resolvedAction, direction8);
    let texKey = getAppearanceTextureKey(this.appearanceId, frameId);

    // Missing texture guard: ALWAYS fall back to loaded seated idle composite at same seat anchor,
    // NEVER to a standing sprite or duplicate stool!
    if (!this.scene.textures.exists(texKey)) {
      resolvedAction = 'idle';
      frameId = seatedV4FrameId('idle', direction8);
      texKey = getAppearanceTextureKey(this.appearanceId, frameId);
      if (!this.scene.textures.exists(texKey)) {
        this.activeCompositeSeat = false;
        this.activeVisualTopRelY = null;
        return false;
      }
    }

    if (frameId !== this.currentFrameId || texKey !== this.currentTextureKey) {
      this.frameImage.setTexture(texKey);
      this.currentFrameId = frameId;
      this.currentTextureKey = texKey;
    }

    const srcImg = this.frameImage.frame;
    const tr = computeSeatedV4Transform(
      this.appearanceId,
      resolvedAction,
      direction8,
      seatSpec,
      srcImg?.realWidth || srcImg?.width,
      srcImg?.realHeight || srcImg?.height
    );

    this.frameImage
      .setOrigin(tr.originX, tr.originY)
      .setScale(tr.scale)
      .setPosition(tr.offsetX, tr.offsetY);
    this.activeCompositeSeat = true;
    this.activeCompositeAction = resolvedAction;
    this.activeCompositeDirection = direction8;
    this.lastSeatTransform = tr;
    this.lastVisualLiftWorldPx = 0;
    this.activeVisualTopRelY = tr.visualTopRelY;
    this.updateMayorCrown();
    return true;
  }

  /**
   * Synchronizes composite seat rendering atomically on the same frame if direction,
   * local pointing, or seated status changed after `step()` ran.
   */
  public syncCompositeSeatImmediate(
    seatSpec: SeatGroundSpec | null,
    direction8: Direction8,
    seatedOnStool: boolean,
    animation?: AnimationName
  ): void {
    this.lastDirection8 = direction8;
    this.lastSeatGroundSpec = seatSpec;
    if (this.previewConfig.active || !seatSpec || !seatedOnStool) {
      if (this.activeCompositeSeat) {
        this.activeCompositeSeat = false;
        this.lastSeatTransform = null;
        this.activeVisualTopRelY = null;
      }
      this.setSeatedEmoteBubble(null);
      this.updateMayorCrown();
      return;
    }

    if (this.localPointPose) {
      this.applyCompositeSeatedFrame('point', pointDirToDirection8(this.localPointPose.direction), seatSpec);
      this.setSeatedEmoteBubble(null);
      return;
    }

    const resolved = animation
      ? resolveSeatedV4Pose({
          state: 'EMOTE',
          animation,
          seatFacing: direction8,
          socialPointDirection: this.activeCompositeAction === 'point' ? this.activeCompositeDirection : direction8,
        })
      : { action: 'idle' as SeatedV4Action, direction: direction8, bubbleIcon: this.activeSeatedBubbleIcon };

    this.applyCompositeSeatedFrame(resolved.action, resolved.direction, seatSpec);
    this.setSeatedEmoteBubble(resolved.bubbleIcon);
  }

  private applyTextureKey(texKey: string, frameId: string, visualLiftWorldPx: number): void {
    if ((frameId !== this.currentFrameId || texKey !== this.currentTextureKey) && this.scene.textures.exists(texKey)) {
      this.frameImage.setTexture(texKey);
      this.currentFrameId = frameId;
      this.currentTextureKey = texKey;
    }
    // Enforce constant uniform scale & exact anchor — apply visual lift ONLY to sprite Y!
    this.frameImage.setOrigin(V3_ORIGIN_X, V3_ORIGIN_Y);
    this.frameImage.setScale(V3_UNIFORM_SPRITE_SCALE);
    this.frameImage.setPosition(0, -visualLiftWorldPx);
    this.lastSeatTransform = null;
    this.lastVisualLiftWorldPx = visualLiftWorldPx;
    this.updateMayorCrown();
  }

  private applyFrame(frameId: string, visualLiftWorldPx: number): void {
    const texKey = getAppearanceTextureKey(this.appearanceId, frameId);
    this.applyTextureKey(texKey, frameId, visualLiftWorldPx);
  }

  /** Shows or hides the 8-direction golden Mayor crown attached strictly to the avatar's head socket. */
  public setMayorCrownVisible(visible: boolean): void {
    if (this.mayorCrownVisible === visible && this.crownImage.visible === visible) return;
    this.mayorCrownVisible = visible;
    this.updateMayorCrown();
  }

  public isMayorCrownVisible(): boolean {
    return this.mayorCrownVisible && this.crownImage.visible;
  }

  public getCrownPlacement(): CrownPlacement | null {
    return this.mayorCrownVisible ? this.activeCrownPlacement : null;
  }

  private resolveCrownDirection8(): Direction8 {
    if (this.activeCompositeSeat) {
      return this.activeCompositeDirection;
    }
    if (this.activeRenderedPointPose) {
      return pointDirToDirection8(this.activeRenderedPointPose.direction);
    }
    return this.activeDirection;
  }

  private updateMayorCrown(): void {
    if (!this.mayorCrownVisible) {
      this.crownImage.setVisible(false);
      this.activeCrownPlacement = null;
      return;
    }

    const dir = this.resolveCrownDirection8();
    const placement =
      this.activeCompositeSeat && this.lastSeatTransform
        ? computeSeatedV4CrownPlacement(
            this.appearanceId,
            this.activeCompositeAction,
            dir,
            this.lastSeatTransform
          )
        : computeSpriteV3FrameCrownPlacement({
            appearanceId: this.appearanceId,
            frameId: this.currentFrameId,
            direction: dir,
            visualLiftWorldPx: this.lastVisualLiftWorldPx,
            isPointFrame: Boolean(this.activeRenderedPointPose),
          });

    if (!this.scene.textures.exists(placement.textureKey)) {
      this.crownImage.setVisible(false);
      this.activeCrownPlacement = null;
      return;
    }

    if (this.currentCrownTextureKey !== placement.textureKey) {
      this.crownImage.setTexture(placement.textureKey);
      this.currentCrownTextureKey = placement.textureKey;
    }

    this.crownImage
      .setOrigin(0.5, 1)
      .setPosition(placement.bottomCenterX, placement.bottomCenterY)
      .setDisplaySize(placement.drawW, placement.drawH)
      .setVisible(true);
    this.activeCrownPlacement = placement;
  }

  /** True while this body renders the one-piece Seating V3 composite (character + stool). */
  public isUsingCompositeSeat(): boolean {
    return this.activeCompositeSeat;
  }

  /**
   * Visual top Y relative to the Character container — includes the Mayor crown when worn
   * so overhead nameplates, vote badges, and selection indicators never collide with hair or crown.
   */
  public getVisualTopRelY(): number | null {
    const crownTop = this.mayorCrownVisible ? (this.activeCrownPlacement?.topRelY ?? null) : null;
    if (this.activeCompositeSeat && this.activeVisualTopRelY !== null) {
      return crownTop !== null ? Math.min(this.activeVisualTopRelY, crownTop) : this.activeVisualTopRelY;
    }
    return crownTop;
  }

  public setBodyTint(color: number): void {
    this.frameImage.setTint(color);
    this.crownImage.setTint(color);
  }

  public getTelemetry(): SpriteV3Telemetry {
    const s = this.lastSample;
    const pt = this.activeRenderedPointPose;
    return {
      appearanceId: this.appearanceId,
      textureKey: this.currentTextureKey,
      action: this.localPointPose ? 'point' : this.activeAction,
      direction: this.activeDirection,
      pointDirection8: pt?.direction ?? null,
      pointPosture: pt?.posture ?? null,
      isLocalPointOverride: Boolean(this.localPointPose),
      compositeSeat: this.activeCompositeSeat,
      compositeAction: this.activeCompositeSeat ? this.activeCompositeAction : null,
      compositeDirection: this.activeCompositeSeat ? this.activeCompositeDirection : null,
      compositeDrawHeight: this.activeCompositeSeat ? (this.lastSeatTransform?.drawH ?? null) : null,
      seatedBubbleIcon: this.activeSeatedBubbleIcon,
      frameId: this.activeCompositeSeat
        ? this.currentFrameId
        : pt
          ? `${pt.gender}_${pt.posture}_${pt.direction}`
          : (s?.frame ?? this.currentFrameId),
      frameIndex: s?.frameIndex ?? 0,
      frameCount: s?.frameCount ?? 1,
      visualLiftPx: s?.visualLiftPx ?? 0,
      elapsedMs: Math.round(this.clipElapsedMs),
      totalMs: s?.totalMs ?? 1000,
      finished: s?.finished ?? false,
    };
  }
}

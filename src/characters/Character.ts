import { vectorToDirection8 } from './MovementMath';
import Phaser from 'phaser';
import {
  AnimationName,
  CharacterId,
  CharacterStateName,
  Direction8,
  EmoteName,
  PlayerStateSnapshot,
  SpriteAppearanceId,
  appearanceIdToCharacterId,
  characterIdToAppearanceId,
} from '@/multiplayer/PlayerState';
import { ANIMATION_DURATIONS_MS, CharacterAnimator } from './CharacterAnimator';
import { getCatalogEntry } from './AnimationCatalog';
import { CharacterCustomization } from './CharacterCustomization';
import { getCharacterDefinition } from './CharacterRegistry';
import { CharacterStateMachine } from './CharacterStateMachine';
import { UNIVERSAL_MODE_ONLY } from './UniversalAnimationLibrary';
import { directions } from './PuppetMotion';
import { PuppetBody } from './PuppetBody';
import { getDtlBadgeInfo } from '@/auth/dtlBadges';
import { getMayorCrownAsset } from './MayorCrownV1';
import { SeatGroundSpec } from './SeatedSpritesV3';
import { SpriteV3Body } from './SpriteV3Body';
import { PointPoseSelection, PointPosture } from './PointTargetRuntime';
import {
  getSpriteAppearanceForCharacter,
  getV3InGameDurationMs,
  mapGameToV3Action,
  V3Direction4,
  V3HorizontalDirection,
} from './SpriteV3Runtime';
import { ENV_DEPTH } from '@/world/EnvironmentLayers';

export interface CharacterConfig {
  playerId: string;
  characterId: CharacterId;
  x: number;
  y: number;
  displayName?: string;
  isSimulated?: boolean;
  scale?: number;
  density?: number;
}

export interface CharacterDebugOptions {
  showAnchor: boolean;
  showCollision: boolean;
  showJoints: boolean;
  showBounds: boolean;
}

export interface CharacterLayerVisibility {
  shadow: boolean;
  selectionRing: boolean;
  sprite: boolean;
  overheadUI: boolean;
}

/** Shared character identity, gameplay state, and an articulated artwork skeleton. */
export class Character extends Phaser.GameObjects.Container {
  public readonly playerId: string;
  public readonly isSimulated: boolean;
  public readonly stateMachine: CharacterStateMachine;
  public readonly animator: CharacterAnimator;
  public readonly customization: CharacterCustomization;

  public characterId: CharacterId;
  public direction: Direction8 = 'south';
  public displayName: string;
  public seatId: string | null = null;
  public emoteStartTimestamp: number | null = null;
  public actionStartTimestamp: number | null = null;
  public targetPlayerId: string | null = null;
  public collisionRadius: number;

  private lastEmoteTriggeredAt = 0;
  private readonly emoteCooldownMs = 1200;

  // Vertical jump simulation (independent of ground Y)
  public jumpZ = 0;
  private jumpVelocityZ = 0;
  private readonly jumpGravity = 1350;
  private readonly jumpImpulse = 430;
  private wasInAir = false;

  // Animation playback control (for Character Inspector)
  public animationPaused = false;

  // Callbacks for VFXManager hooks
  public onLandCallback?: (x: number, y: number) => void;
  public onJumpTakeoffCallback?: (x: number, y: number) => void;
  public onEmoteTriggeredCallback?: (emote: EmoteName, x: number, y: number) => void;
  public onSpriteEventCallback?: (
    eventName: string,
    originX: number,
    originY: number,
    direction: V3Direction4,
    targetPos: { x: number; y: number } | null
  ) => void;
  public resolveInteractionTargetCallback?: (actor: Character) => { x: number; y: number } | null;
  public resolveSeatSpecCallback?: (seatId: string) => SeatGroundSpec | null;

  // Scene graph layers
  public readonly groundVfxLayer: Phaser.GameObjects.Container;
  public readonly bodyVfxLayer: Phaser.GameObjects.Container;
  private selectionRing: Phaser.GameObjects.Ellipse;
  private groundShadow: Phaser.GameObjects.Ellipse;
  private visualRoot: Phaser.GameObjects.Container;
  private bodyPivot: Phaser.GameObjects.Container;
  private sprite: PuppetBody;
  private v3Body: SpriteV3Body;
  private appearanceId: SpriteAppearanceId | null = null;
  private useSpriteV3 = false;
  private lastAppliedRemoteActionTs: number | null = null;
  private lastAppliedRemoteAnim: AnimationName | null = null;
  private lastSitMode: 'chair' | 'floor' = 'chair';
  private lastHorizontalDir: V3HorizontalDirection = 'east';
  private v3JumpLandFired = false;
  private alignment?: { x: number; y: number; onArrive: () => void };
  public get isAligningSeat(): boolean { return !!this.alignment; }
  public cancelSeatAlignment(): void { this.alignment = undefined; }
  public previewLocomotion = false;
  private lookTarget: { x: number; y: number } | null = null;
  private visualRecoilX = 0;
  private visualRecoilY = 0;
  private turnDirection = 1;
  private turnRemaining = 0;
  private debugGfx: Phaser.GameObjects.Graphics;
  private voiceGroundGfx: Phaser.GameObjects.Graphics;
  /** How much larger than usual names are drawn; above 1 only on phones. */
  public static labelScale = 1;
  private nameplateWidth = 36;
  private overheadUI: Phaser.GameObjects.Container;
  private isPublicMayor = false;
  private puppetCrownImage?: Phaser.GameObjects.Image;
  private mayorTooltip: Phaser.GameObjects.Container;
  private mayorTooltipVisible = false;
  public nameplateHitZone: Phaser.GameObjects.Zone;
  private nameplateBg: Phaser.GameObjects.Graphics;
  private waveBarsGfx: Phaser.GameObjects.Graphics;
  private badgeId: string | null = null;
  private badgeImage?: Phaser.GameObjects.Image;
  private nameLabel: Phaser.GameObjects.Text;
  private speakingRing: Phaser.GameObjects.Arc;
  private isLocalSelf = false;
  private voiceVisualActive = false;
  private voiceVisualLevel = 0;
  private voiceReducedMotion = false;

  private baseScale: number;
  private debugOptions: CharacterDebugOptions = {
    showAnchor: false,
    showCollision: false,
    showJoints: false,
    showBounds: false,
  };
  private layerVisibility: CharacterLayerVisibility = {
    shadow: true,
    selectionRing: false,
    sprite: true,
    overheadUI: true,
  };

  constructor(scene: Phaser.Scene, config: CharacterConfig) {
    super(scene, config.x, config.y);

    const def = getCharacterDefinition(config.characterId);
    this.playerId = config.playerId;
    this.characterId = config.characterId;
    this.displayName = config.displayName ?? config.playerId;
    this.isSimulated = config.isSimulated ?? false;
    this.baseScale = config.scale ?? def.scale;
    this.collisionRadius = def.collisionRadius;

    this.stateMachine = new CharacterStateMachine();
    this.animator = new CharacterAnimator();
    this.customization = new CharacterCustomization(config.characterId === 'female' ? 'female' : 'male');

    // 1. Ground VFX container & low-intensity voice speaking ground ring (behind sprite)
    this.groundVfxLayer = scene.add.container(0, 0);
    this.voiceGroundGfx = scene.add.graphics();
    this.groundVfxLayer.add(this.voiceGroundGfx);
    this.add(this.groundVfxLayer);

    // 2. Selection ring centered on exact ground anchor (0, 0)
    this.selectionRing = scene.add.ellipse(0, 0, 66, 26, def.primaryVfxColor, 0.22);
    this.selectionRing.setStrokeStyle(2.5, def.primaryVfxColor, 0.92);
    this.selectionRing.setVisible(false);
    this.add(this.selectionRing);

    // 3. Dynamic ground shadow centered at feet midpoint
    this.groundShadow = scene.add.ellipse(0, 2, 54, 20, 0x1b1512, 0.34);
    this.add(this.groundShadow);

    // 4. Shared body scale and independent illustrated puppet.
    this.visualRoot = scene.add.container(0, 0);
    this.add(this.visualRoot);

    this.bodyPivot = scene.add.container(0, 0);
    this.bodyPivot.setScale(this.baseScale);
    this.visualRoot.add(this.bodyPivot);

    this.sprite = new PuppetBody(scene, this.characterId, config.density);
    this.bodyPivot.add(this.sprite);

    // Approved full-body pre-cut PNG sprite renderer for Default Male V3 & Default Female V1 (single uniform scale)
    this.appearanceId = getSpriteAppearanceForCharacter(this.characterId);
    this.v3Body = new SpriteV3Body(scene, this.appearanceId ?? 'default-male');
    this.visualRoot.add(this.v3Body);
    this.useSpriteV3 = this.appearanceId !== null && SpriteV3Body.isLoadedInScene(scene, this.appearanceId);
    this.v3Body.setVisible(this.useSpriteV3);
    this.sprite.setVisible(!this.useSpriteV3);

    // 5. Body VFX container
    this.bodyVfxLayer = scene.add.container(0, 0);
    this.add(this.bodyVfxLayer);

    // 6. Developer Debug Overlay
    this.debugGfx = scene.add.graphics();
    this.add(this.debugGfx);

    // 7. Overhead UI (standardized height above head — HUD/nameplate layer only, never alters sprite!)
    this.overheadUI = scene.add.container(0, -134);
    this.add(this.overheadUI);

    this.nameplateBg = scene.add.graphics();
    this.waveBarsGfx = scene.add.graphics();

    const labelText = this.isSimulated ? `[SIM] ${this.displayName}` : this.displayName;
    this.nameLabel = scene.add
      .text(0, -11, labelText, {
        fontFamily: '"DTL UI", system-ui, sans-serif',
        fontSize: '12.5px',
        fontStyle: '800',
        color: this.isSimulated ? '#fef3c7' : '#fff5da',
        // The map is drawn larger than its own size on big screens
        resolution: 3,
      })
      .setOrigin(0.5, 0.5);

    this.speakingRing = scene.add.arc(0, -8, 6, 0, 360, false, 0x22c55e, 0.95);
    this.speakingRing.setVisible(false);

    // Compact hover/tap tooltip ("Trưởng Làng") shown strictly on the Mayor's NameTag — never a permanent floating banner!
    this.mayorTooltip = scene.add.container(0, -34).setVisible(false);
    const tipText = scene.add
      .text(0, 0, 'Trưởng Làng', {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '10.5px',
        fontStyle: 'bold',
        color: '#fff1c1',
      })
      .setOrigin(0.5, 0.5);
    const tipW = Math.ceil(tipText.width) + 14;
    const tipBg = scene.add.graphics();
    tipBg.fillStyle(0x473114, 0.96);
    tipBg.fillRoundedRect(-tipW * 0.5, -10, tipW, 20, 6);
    tipBg.lineStyle(1.4, 0xf7d78b, 0.96);
    tipBg.strokeRoundedRect(-tipW * 0.5, -10, tipW, 20, 6);
    this.mayorTooltip.add([tipBg, tipText]);

    this.nameplateHitZone = scene.add
      .zone(0, -11, 56, 24)
      .setOrigin(0.5, 0.5)
      .setInteractive({ useHandCursor: false });
    this.nameplateHitZone.on('pointerover', () => {
      if (this.isPublicMayor) this.setMayorTooltipVisible(true);
    });
    this.nameplateHitZone.on('pointerout', () => {
      this.setMayorTooltipVisible(false);
    });
    this.nameplateHitZone.on('pointerdown', () => {
      if (this.isPublicMayor) this.setMayorTooltipVisible(!this.mayorTooltipVisible);
    });

    this.overheadUI.add([
      this.nameplateBg,
      this.nameLabel,
      this.waveBarsGfx,
      this.speakingRing,
      this.nameplateHitZone,
      this.mayorTooltip,
    ]);
    this.redrawNameplateAndVoice(0);

    // State changes restart the shared body clock and transition from the visible pose.
    this.stateMachine.onStateChange((ev) => {
      this.actionStartTimestamp = Date.now();
      this.animator.setAnimation(ev.animation, true);
    });

    scene.add.existing(this);
    this.setDirection('south');
    this.setDepth(ENV_DEPTH.Y_SORT_OFFSET + this.y);
  }

  /**
   * Cleanly switches to another registered character:
   * - Updates textures, scale, collision radius, selection ring color
   * - Resets residual animation transforms
   * - Preserves player position (x, y) and seated status if seated
   */
  public setCharacter(characterId: CharacterId): void {
    if (this.characterId === characterId) return;
    this.characterId = characterId;
    const def = getCharacterDefinition(characterId);

    this.baseScale = this.isSimulated ? def.scale * 0.96 : def.scale;
    this.collisionRadius = def.collisionRadius;
    this.selectionRing.setFillStyle(def.primaryVfxColor, 0.22);
    this.selectionRing.setStrokeStyle(2.5, def.primaryVfxColor, 0.92);
    this.customization.resetToDefault(characterId === 'female' ? 'female' : 'male');

    // Reset residual emote/animation state cleanly while preserving chair or floor sitting posture
    this.emoteStartTimestamp = null;

    if (this.stateMachine.isSeated) {
      this.stateMachine.transition('SITTING', { animation: 'seated_idle', force: true });
    } else if (this.stateMachine.isOnFloor) {
      this.stateMachine.transition('SIT_FLOOR', { animation: 'sit_cross_legged', force: true });
    } else {
      this.stateMachine.transition('IDLE', { animation: 'idle', force: true });
    }
    this.animator.resetPose();

    // Rebind the new character's approved full-body sprite pack (default-male / default-female) or puppet fallback.
    this.appearanceId = getSpriteAppearanceForCharacter(characterId);
    this.useSpriteV3 = this.appearanceId !== null && SpriteV3Body.isLoadedInScene(this.scene, this.appearanceId);
    if (this.appearanceId) {
      this.v3Body.setAppearance(this.appearanceId);
    }
    this.v3Body.setPreviewOverride({ active: false });
    this.v3Body.setVisible(this.useSpriteV3 && this.layerVisibility.sprite);
    this.sprite.setVisible(!this.useSpriteV3 && this.layerVisibility.sprite);
    this.sprite.setArtwork(characterId);
    this.sprite.reset(this.direction);
    if (this.useSpriteV3 && !this.stateMachine.isSeated && !this.stateMachine.isOnFloor) {
      this.v3Body.reset(this.direction);
    }
    this.redrawDebugOverlay();
  }

  public setDisplayName(name: string): void {
    this.displayName = name;
    const labelText = this.isSimulated ? `[SIM] ${name}` : name;
    this.nameLabel.setText(labelText);
    this.redrawNameplateAndVoice(this.scene?.time?.now ?? 0);
  }

  /** Equips or clears a cosmetic badge icon displayed right next to this character's name. */
  public setBadge(badgeId: string | null): void {
    const next = getDtlBadgeInfo(badgeId)?.id ?? null;
    if (this.badgeId === next) return;
    this.badgeId = next;
    this.redrawNameplateAndVoice(this.scene?.time?.now ?? 0);
  }

  public getBadge(): string | null {
    return this.badgeId;
  }

  /**
   * Equips or removes the 8-direction golden Village Chief crown on this character's head
   * and updates the NameTag border to soft gold (with "Trưởng Làng" hover/tap tooltip).
   */
  public setMayorCrown(visible: boolean): void {
    const changed = this.isPublicMayor !== visible;
    this.isPublicMayor = visible;
    this.v3Body.setMayorCrownVisible(visible && this.useSpriteV3);
    this.syncPuppetCrownFallback();
    if (!visible) {
      this.setMayorTooltipVisible(false);
    }
    if (this.nameplateHitZone.input) {
      this.nameplateHitZone.input.cursor = visible ? 'help' : 'default';
    }
    if (changed) {
      this.redrawNameplateAndVoice(this.scene?.time?.now ?? 0);
      this.overheadUI.setY(this.getOverheadBaseRelY());
    }
  }

  public hasMayorCrown(): boolean {
    return this.isPublicMayor && (this.useSpriteV3 ? this.v3Body.isMayorCrownVisible() : Boolean(this.puppetCrownImage?.visible));
  }

  public isMayorTooltipVisible(): boolean {
    return this.mayorTooltipVisible;
  }

  private setMayorTooltipVisible(visible: boolean): void {
    this.mayorTooltipVisible = visible && this.isPublicMayor;
    this.mayorTooltip.setVisible(this.mayorTooltipVisible);
  }

  private syncPuppetCrownFallback(): void {
    if (!this.isPublicMayor || this.useSpriteV3) {
      this.puppetCrownImage?.setVisible(false);
      return;
    }
    const asset = getMayorCrownAsset(this.direction);
    if (!this.scene.textures.exists(asset.textureKey)) {
      this.puppetCrownImage?.setVisible(false);
      return;
    }
    if (!this.puppetCrownImage) {
      this.puppetCrownImage = this.scene.add.image(0, 0, asset.textureKey).setOrigin(0.5, 1);
      this.bodyPivot.add(this.puppetCrownImage);
    } else if (this.puppetCrownImage.texture.key !== asset.textureKey) {
      this.puppetCrownImage.setTexture(asset.textureKey);
    }
    const sk = this.sprite.renderedSkeleton ?? this.animator.skeleton;
    const crownW = 68;
    const crownH = crownW * (asset.height / asset.width);
    this.puppetCrownImage
      .setPosition(sk.neck.x, sk.neck.y - 54)
      .setDisplaySize(crownW, crownH)
      .setVisible(true);
  }

  public setLocalSelfHighlight(isSelf: boolean): void {
    if (this.isLocalSelf === isSelf) return;
    this.isLocalSelf = isSelf;
    this.redrawNameplateAndVoice(this.scene?.time?.now ?? 0);
  }

  /**
   * Drives the AGROU Chat & Voice V1 speaking indicator strictly on the overhead nameplate
   * and ground ring layers (green pill border, 5 waveform bars, soft mint-green ground ring).
   * Never mutates character sprites, scale, or collider.
   */
  public setVoiceSpeakingVisual(active: boolean, level = 0, reducedMotion = false): void {
    const nextLevel = active ? Phaser.Math.Clamp(level, 0.12, 1) : 0;
    const changed =
      this.voiceVisualActive !== active ||
      this.voiceReducedMotion !== reducedMotion ||
      Math.abs(this.voiceVisualLevel - nextLevel) > 0.04;
    this.voiceVisualActive = active;
    this.voiceVisualLevel = nextLevel;
    this.voiceReducedMotion = reducedMotion;
    if (changed) {
      this.redrawNameplateAndVoice(this.scene?.time?.now ?? 0);
      this.overheadUI.setY(this.getOverheadBaseRelY());
    }
  }

  public isVoiceSpeakingVisualActive(): boolean {
    return this.voiceVisualActive;
  }

  /** Long names grow less, so that neighbours at the fire do not cover each other. */
  public getLabelScale(): number {
    return Math.max(1, Math.min(Character.labelScale, 185 / this.nameplateWidth));
  }

  private redrawNameplateAndVoice(timeMs: number): void {
    if (!this.nameplateBg || !this.waveBarsGfx || !this.voiceGroundGfx) return;

    const speaking = this.voiceVisualActive;
    const badgeInfo = getDtlBadgeInfo(this.badgeId);
    const hasBadgeTexture = Boolean(badgeInfo && this.scene?.textures?.exists(badgeInfo.textureKey));
    const badgeSize = hasBadgeTexture ? 17 : 0;
    const badgeGap = hasBadgeTexture ? 4 : 0;
    const badgeBlockW = badgeSize + badgeGap;
    const waveBlockW = speaking ? 38 : 0;
    const padX = 8;
    const pillH = 22;
    const contentW = badgeBlockW + Math.ceil(this.nameLabel.width) + waveBlockW;
    const pillW = Math.max(36, contentW + padX * 2);
    this.nameplateWidth = pillW;
    const pillX = -pillW * 0.5;
    const pillY = -pillH;
    const centerY = pillY + pillH * 0.5;

    if (hasBadgeTexture && badgeInfo) {
      if (!this.badgeImage) {
        this.badgeImage = this.scene.add.image(0, centerY, badgeInfo.textureKey).setOrigin(0.5, 0.5);
        this.overheadUI.addAt(this.badgeImage, 1);
      } else if (this.badgeImage.texture.key !== badgeInfo.textureKey) {
        this.badgeImage.setTexture(badgeInfo.textureKey);
      }
      const startX = -contentW * 0.5;
      this.badgeImage
        .setPosition(startX + badgeSize * 0.5, centerY)
        .setDisplaySize(badgeSize, badgeSize)
        .setVisible(true);
      this.nameLabel.setPosition(startX + badgeBlockW + this.nameLabel.width * 0.5, centerY);
    } else {
      this.badgeImage?.setVisible(false);
      // Position text slightly left when 5 waveform bars appear on the right inside the pill
      this.nameLabel.setPosition(speaking ? -waveBlockW * 0.5 + 1 : 0, centerY);
    }

    this.nameLabel.setColor(
      this.isPublicMayor && !speaking ? '#fff0be' : this.isSimulated ? '#fef3c7' : '#fff5da'
    );
    if (this.nameplateHitZone) {
      this.nameplateHitZone.setPosition(0, centerY).setSize(pillW, pillH + 4);
    }

    this.nameplateBg.clear();
    const fillCol = speaking
      ? 0x244b35
      : this.isPublicMayor
        ? 0x5b411e
        : this.isSimulated
          ? 0x5c2d0e
          : 0x25251d;
    const fillAlpha = speaking ? 0.96 : this.isPublicMayor ? 0.94 : 0.88;
    const strokeCol = speaking
      ? 0x94ebb0
      : this.isPublicMayor
        ? 0xf7d78b
        : this.isLocalSelf
          ? 0xf3ca79
          : 0x937b4f;
    const strokeW = speaking ? 1.8 : this.isPublicMayor ? 2.1 : 1.25;

    this.nameplateBg.fillStyle(fillCol, fillAlpha);
    this.nameplateBg.fillRoundedRect(pillX, pillY, pillW, pillH, 7);
    this.nameplateBg.lineStyle(strokeW, strokeCol, 0.96);
    this.nameplateBg.strokeRoundedRect(pillX, pillY, pillW, pillH, 7);

    // 5 small vertical waveform bars inside the speaking nameplate pill
    this.waveBarsGfx.clear();
    if (speaking) {
      const staticPattern = [0.4, 0.8, 1.0, 0.65, 0.4];
      const baseBarX = pillX + pillW - 23;
      const centerY = pillY + pillH * 0.5;
      const lvl = Math.max(0.2, this.voiceVisualLevel);
      this.waveBarsGfx.fillStyle(0xb4f8ba, 0.98);
      // A small microphone between the name and the bars
      const micX = baseBarX - 9;
      this.waveBarsGfx.fillRoundedRect(micX - 2.2, centerY - 6.5, 4.4, 8, 2.2);
      this.waveBarsGfx.lineStyle(1.3, 0xb4f8ba, 0.98);
      this.waveBarsGfx.beginPath();
      this.waveBarsGfx.arc(micX, centerY - 1.2, 4.3, 0, Math.PI);
      this.waveBarsGfx.strokePath();
      this.waveBarsGfx.lineBetween(micX, centerY + 3.1, micX, centerY + 5.8);
      this.waveBarsGfx.lineBetween(micX - 2.4, centerY + 5.8, micX + 2.4, centerY + 5.8);
      for (let i = 0; i < 5; i++) {
        const wave = this.voiceReducedMotion
          ? staticPattern[i]
          : 0.42 + 0.58 * Math.abs(Math.sin(timeMs / 185 + i * 1.15));
        const h = Math.max(3.5, Math.min(13.5, 4 + 9.5 * lvl * wave));
        this.waveBarsGfx.fillRoundedRect(baseBarX + i * 4.1, centerY - h * 0.5, 2.4, h, 1.2);
      }
    }

    // Subtle low-intensity ground ring under speaking character's feet (or subtle gold self halo)
    this.voiceGroundGfx.clear();
    if (speaking) {
      const pulse = this.voiceReducedMotion ? 0 : Math.sin(timeMs / 220) * 2.2;
      const rx = 68 + pulse * 2;
      const ry = 22 + pulse * 0.7;
      this.voiceGroundGfx.lineStyle(5, 0xa6f8b5, 0.2);
      this.voiceGroundGfx.strokeEllipse(0, 2, rx + 5, ry + 3);
      this.voiceGroundGfx.lineStyle(2.3, 0xa6f8b5, 0.92);
      this.voiceGroundGfx.strokeEllipse(0, 2, rx, ry);
    }
  }

  public setVisualRecoil(dx: number, dy: number): void {
    this.visualRecoilX = dx;
    this.visualRecoilY = dy;
  }

  public setEffectVisualAlpha(alpha: number): void {
    const clamped = Phaser.Math.Clamp(alpha, 0.12, 1);
    this.visualRoot.setAlpha(clamped);
    this.groundShadow.setAlpha(0.34 * clamped);
  }

  public setSelectionVisible(visible: boolean): void {
    this.layerVisibility.selectionRing = visible;
    this.selectionRing.setVisible(visible && !this.isSimulated);
  }

  public setDebugOptions(opts: Partial<CharacterDebugOptions>): void {
    this.debugOptions = { ...this.debugOptions, ...opts };
    this.redrawDebugOverlay();
  }

  public getDebugOptions(): Readonly<CharacterDebugOptions> {
    return { ...this.debugOptions };
  }

  public setLayerVisibility(vis: Partial<CharacterLayerVisibility>): void {
    this.layerVisibility = { ...this.layerVisibility, ...vis };
    this.groundShadow.setVisible(this.layerVisibility.shadow);
    this.selectionRing.setVisible(this.layerVisibility.selectionRing && !this.isSimulated);
    this.sprite.setVisible(this.layerVisibility.sprite && !this.useSpriteV3);
    this.v3Body.setVisible(this.layerVisibility.sprite && this.useSpriteV3);
    this.overheadUI.setVisible(this.layerVisibility.overheadUI);
  }

  public setDirection(dir: Direction8): void {
    const prev = this.direction;
    this.direction = dir;
    if (dir === 'east' || dir === 'north-east' || dir === 'south-east') {
      this.lastHorizontalDir = 'east';
    } else if (dir === 'west' || dir === 'north-west' || dir === 'south-west') {
      this.lastHorizontalDir = 'west';
    }
    if (prev !== dir) {
      const directions: Direction8[] = ['south', 'south-west', 'west', 'north-west', 'north', 'north-east', 'east', 'south-east'];
      const delta = (directions.indexOf(dir) - directions.indexOf(prev) + 12) % 8 - 4;
      this.turnDirection = Math.sign(delta) || 1;
      this.turnRemaining = 0.56;
      this.animator.triggerTurnPulse();
    }
  }

  public getEmoteCooldownRemainingMs(): number {
    const elapsed = Date.now() - this.lastEmoteTriggeredAt;
    return Math.max(0, this.emoteCooldownMs - elapsed);
  }

  public triggerSignatureEmote(ignoreCooldown = false, onComplete?: () => void): boolean {
    if (UNIVERSAL_MODE_ONLY) return false;
    const def = getCharacterDefinition(this.characterId);
    return this.triggerEmote(def.signatureEmote, onComplete, ignoreCooldown);
  }

  public triggerSecondaryAction(ignoreCooldown = false): boolean {
    if (UNIVERSAL_MODE_ONLY) return false;
    const def = getCharacterDefinition(this.characterId);
    return this.triggerEmote(def.secondaryAction, undefined, ignoreCooldown);
  }

  public triggerTertiaryAction(ignoreCooldown = false): boolean {
    if (UNIVERSAL_MODE_ONLY) return false;
    const def = getCharacterDefinition(this.characterId);
    return this.triggerEmote(def.tertiaryAction, undefined, ignoreCooldown);
  }

  public isFootballCharacter(): boolean {
    return Boolean(getCharacterDefinition(this.characterId).isFootballLegend);
  }

  public triggerFootballFreestyle(ignoreCooldown = false): boolean {
    return this.triggerSecondaryAction(ignoreCooldown);
  }

  public triggerFootballShot(ignoreCooldown = false): boolean {
    return this.triggerTertiaryAction(ignoreCooldown);
  }

  public startJump(): boolean {
    if (this.alignment) return false;
    if (!this.stateMachine.canJump() || this.jumpZ > 0) return false;
    if (this.useSpriteV3) {
      const jumpDurationMs = getV3InGameDurationMs(
        'jump',
        this.lastHorizontalDir,
        this.appearanceId ?? 'default-male'
      );
      if (!this.stateMachine.transition('JUMP', { animation: 'jumping', durationMs: jumpDurationMs })) {
        return false;
      }
      this.v3JumpLandFired = false;
      this.onJumpTakeoffCallback?.(this.x, this.y);
      return true;
    }
    if (!this.stateMachine.transition('JUMP', { animation: 'jumping' })) return false;
    this.jumpVelocityZ = this.jumpImpulse;
    this.wasInAir = true;
    this.onJumpTakeoffCallback?.(this.x, this.y);
    return true;
  }

  public triggerEmote(emote: EmoteName, onComplete?: () => void, ignoreCooldown = false): boolean {
    if (!ignoreCooldown && !this.isSimulated && this.getEmoteCooldownRemainingMs() > 0) {
      return false;
    }
    const duration = this.useSpriteV3
      ? getV3InGameDurationMs(
          mapGameToV3Action('EMOTE', emote, this.lastSitMode),
          this.lastHorizontalDir,
          this.appearanceId ?? 'default-male'
        )
      : (ANIMATION_DURATIONS_MS[emote] ?? 1800);
    const ok = this.stateMachine.transition('EMOTE', {
      animation: emote,
      emote,
      durationMs: duration,
      onComplete: () => {
        this.emoteStartTimestamp = null;
        onComplete?.();
      },
    });
    if (ok) {
      this.lastEmoteTriggeredAt = Date.now();
      this.emoteStartTimestamp = this.lastEmoteTriggeredAt;
      this.onEmoteTriggeredCallback?.(emote, this.x, this.y);
    }
    return ok;
  }

  public triggerInteraction(anim: 'playing_cards' | 'picking_up', onComplete?: () => void): boolean {
    const duration = ANIMATION_DURATIONS_MS[anim] ?? 1200;
    return this.stateMachine.transition('INTERACT', {
      animation: anim,
      durationMs: duration,
      onComplete,
    });
  }

  public setSpeaking(speaking: boolean): void {
    this.stateMachine.setSpeakingOverlay(speaking);
    this.animator.setSpeakingOverlay(speaking);
    this.speakingRing.setVisible(false);
  }

  public lookAtPlayer(target: Character | null): void {
    this.lookTarget = target;
  }

  public getRenderedBody(): PuppetBody {
    this.sprite.inspectSurface = true;
    return this.sprite;
  }

  public setBodyTint(color:number) {
    this.sprite.setTint(color);
    this.v3Body.setBodyTint(color);
    this.puppetCrownImage?.setTint(color);
  }

  public getV3Body(): SpriteV3Body { return this.v3Body; }

  public getAppearanceId(): SpriteAppearanceId | null { return this.appearanceId; }

  public isUsingSpriteV3(): boolean { return this.useSpriteV3; }

  public getLastSitMode(): 'chair' | 'floor' { return this.lastSitMode; }

  public getPointPosture(): PointPosture {
    return this.stateMachine.isSeated || Boolean(this.seatId) ? 'seated' : 'standing';
  }

  /**
   * Applies or clears a purely local pointing pose override (private target selection).
   * Never modifies Character.direction, stateMachine, seatId, collider, or multiplayer snapshot.
   */
  public setLocalPointPose(pose: PointPoseSelection | null): void {
    const seatSpec = this.seatId && this.stateMachine.isSeated ? (this.resolveSeatSpecCallback?.(this.seatId) ?? null) : null;
    this.v3Body.setLocalPointPose(pose, seatSpec);
  }

  public clearLocalPointPose(): void {
    const seatSpec = this.seatId && this.stateMachine.isSeated ? (this.resolveSeatSpecCallback?.(this.seatId) ?? null) : null;
    this.v3Body.setLocalPointPose(null, seatSpec);
  }

  public getLocalPointPose(): PointPoseSelection | null {
    return this.v3Body.getLocalPointPose();
  }

  public getActiveRenderedPointPose(): PointPoseSelection | null {
    return this.v3Body.getActiveRenderedPointPose();
  }

  public sitInSeat(seatId: string, seatX: number, seatY: number, facing: Direction8): boolean {
    if (this.stateMachine.isSeated || this.stateMachine.isOnFloor || this.alignment) return false;
    if (!this.stateMachine.canTransitionTo('SIT_DOWN')) return false;
    this.seatId = seatId;
    this.lastSitMode = 'chair';
    this.previewLocomotion = false;
    const sitDuration = this.useSpriteV3 ? 155 : ANIMATION_DURATIONS_MS.sitting_down;
    this.alignment = { x: seatX, y: seatY, onArrive: () => {
      this.setDirection(facing);
      this.stateMachine.transition('SIT_DOWN', { animation: 'sitting_down', durationMs: sitDuration });
    } };
    return true;
  }

  public sitOnFloor(facing?: Direction8): boolean {
    if (this.stateMachine.isSeated || this.stateMachine.isOnFloor || this.alignment) return false;
    if (!this.stateMachine.canTransitionTo('SIT_FLOOR')) return false;
    this.seatId = null;
    this.lastSitMode = 'floor';
    this.previewLocomotion = false;
    if (facing) this.setDirection(facing);
    return this.stateMachine.transition('SIT_FLOOR', { animation: 'sit_cross_legged' });
  }

  public standUp(standX: number, standY: number, onComplete?: () => void): boolean {
    if (!this.stateMachine.isSeated) return false;
    this.seatId = null;
    this.lastSitMode = 'chair';
    const standDuration = this.useSpriteV3
      ? getV3InGameDurationMs('standFromChair', this.lastHorizontalDir, this.appearanceId ?? 'default-male')
      : ANIMATION_DURATIONS_MS.standing_up;
    return this.stateMachine.transition('STAND_UP', {
      animation: 'standing_up',
      durationMs: standDuration,
      onComplete: () => {
        this.alignment = { x: standX, y: standY, onArrive: () => { this.stateMachine.transition('IDLE'); onComplete?.(); } };
      },
    });
  }

  public standUpFromFloor(onComplete?: () => void): boolean {
    if (!this.stateMachine.isOnFloor) return false;
    this.seatId = null;
    this.lastSitMode = 'floor';
    const standDuration = this.useSpriteV3
      ? getV3InGameDurationMs('standFromFloor', this.lastHorizontalDir, this.appearanceId ?? 'default-male')
      : ANIMATION_DURATIONS_MS.standing_up;
    return this.stateMachine.transition('STAND_UP', {
      animation: 'standing_up',
      durationMs: standDuration,
      onComplete: () => {
        this.stateMachine.transition('IDLE', { force: true });
        onComplete?.();
      },
    });
  }

  public cancelEmote(): boolean {
    const ok = this.stateMachine.cancelInterruptible();
    if (ok) {
      this.emoteStartTimestamp = null;
    }
    return ok;
  }

  public setPlaybackSpeed(speed: number): void {
    this.animator.setPlaybackSpeed(speed);
  }

  public playDirectAnimation(anim: AnimationName): void {
    this.previewLocomotion = anim === 'walking' || anim === 'running' || anim === 'werewolf_prowl';
    if (anim === 'jumping') {
      this.startJump();
      return;
    }
    if(anim==='turning')this.setDirection(directions[(directions.indexOf(this.direction)+4)%8]);
    if(anim.startsWith('role_')){
      this.stateMachine.transition('EMOTE',{animation:anim,durationMs:ANIMATION_DURATIONS_MS[anim],force:true});
      return;
    }
    const entry = getCatalogEntry(anim);
    if (entry) {
      const durationMs = entry.durationMs ?? ANIMATION_DURATIONS_MS[anim];
      const ok = this.stateMachine.transition(entry.state, {
        animation: anim,
        emote:
          entry.state === 'EMOTE' ||
          entry.state === 'GESTURE' ||
          entry.state === 'SOCIAL_INTERACTION' ||
          entry.state === 'BOARD_GAME_INTERACTION' ||
          entry.state === 'SIGNATURE_ANIMATION'
            ? (anim as EmoteName)
            : null,
        durationMs,
        force: true,
      });
      if (ok && entry.state !== 'IDLE' && entry.state !== 'WALK' && entry.state !== 'RUN') {
        this.emoteStartTimestamp = Date.now();
        this.onEmoteTriggeredCallback?.(anim as EmoteName, this.x, this.y);
      }
      return;
    }
    this.triggerEmote(anim as EmoteName, undefined, true);
  }

  /**
   * Step a single animation frame (used by Character Inspector when paused).
   */
  public stepAnimationFrame(stepMs = 33.3): void {
    const wasPaused = this.animationPaused;
    this.animationPaused = false;
    this.updateCharacter(stepMs, 0.8);
    this.animationPaused = wasPaused;
  }

  public updateCharacter(deltaMs: number, speedRatio = 0): void {
    const dt = Math.min(deltaMs, 50) / 1000 * this.animator.getPlaybackSpeed();
    if (this.alignment && !this.animationPaused) {
      const dx = this.alignment.x - this.x, dy = this.alignment.y - this.y;
      const distance = Math.hypot(dx, dy);
      const step = Math.min(distance,86*dt*distance/Math.max(.001,Math.hypot(dx,dy/.46)));
      if(distance>1)this.setDirection(vectorToDirection8(dx,dy/.46,this.direction));
      if (distance > 0.1) {
        this.setPosition(this.x + dx / distance * step, this.y + dy / distance * step);
        this.stateMachine.transition('WALK', { force: false });
        speedRatio = 0.5;
      }
      if (distance <= step + 0.1) {
        this.setPosition(this.alignment.x,this.alignment.y);
        const arrived = this.alignment.onArrive;
        this.alignment = undefined; arrived();
      }
    }

    // 1. Update jump vertical arc
    if (!this.animationPaused && (this.jumpZ > 0 || this.jumpVelocityZ > 0)) {
      this.jumpZ += this.jumpVelocityZ * dt;
      this.jumpVelocityZ -= this.jumpGravity * dt;
      if (this.jumpZ <= 0) {
        this.jumpZ = 0;
        this.jumpVelocityZ = 0;
        if (this.wasInAir) {
          this.wasInAir = false;
          this.stateMachine.transition('LAND', {
            animation: 'landing',
            durationMs: ANIMATION_DURATIONS_MS.landing,
          });
          this.onLandCallback?.(this.x, this.y);
        }
      }
    }

    // Animation time and state completion use the same clamped, scaled clock.
    const animationDelta = Math.min(deltaMs, 50) * this.animator.getPlaybackSpeed();
    const attentionDx = this.lookTarget ? this.lookTarget.x - this.x : 0;
    const attentionDy = this.lookTarget ? this.lookTarget.y - this.y : 0;
    if (!this.animationPaused) this.turnRemaining = Math.max(0, this.turnRemaining - animationDelta / 1000);
    this.animator.setMotionContext({
      x: this.x, y: this.y, scale: this.baseScale,
      preview: this.previewLocomotion, seated: this.stateMachine.isSeated,
      facingX: this.direction.includes('east') ? 1 : this.direction.includes('west') ? -1 : 0,
      lookX: Math.max(-1, Math.min(1, attentionDx / 100)),
      lookY: Math.max(-1, Math.min(1, attentionDy / 100)),
      turn: this.stateMachine.animation === 'turning' ? this.turnDirection : Math.sin(this.turnRemaining / 0.56 * Math.PI) * this.turnDirection,
    });
    if (!this.animationPaused) {
      this.stateMachine.update(animationDelta);
    }
    const pose = this.animationPaused
      ? this.animator.getCurrentPose()
      : this.animator.update(deltaMs, this.previewLocomotion ? (this.stateMachine.animation === 'running' ? 1 : 0.65) : speedRatio);

    const animation = this.stateMachine.animation;
    let effectiveLiftPx = this.jumpZ * this.baseScale;

    const activeSeatSpec =
      this.seatId && this.stateMachine.isSeated
        ? (this.resolveSeatSpecCallback?.(this.seatId) ?? null)
        : null;

    if (this.useSpriteV3) {
      this.visualRoot.setPosition(this.visualRecoilX, this.visualRecoilY);
      const targetPos = this.lookTarget ?? this.resolveInteractionTargetCallback?.(this) ?? null;
      const v3Step = this.v3Body.step({
        dtMs: animationDelta,
        seatedOnStool: Boolean(this.seatId && this.stateMachine.isSeated),
        seatGroundSpec: activeSeatSpec,
        state: this.stateMachine.state,
        animation,
        direction8: this.direction,
        lastHorizontal: this.lastHorizontalDir,
        lastSitMode: this.lastSitMode,
        speedRatio: this.previewLocomotion ? (animation === 'running' ? 1 : 0.72) : speedRatio,
        worldX: this.x,
        worldY: this.y,
        targetWorldPos: targetPos,
        paused: this.animationPaused,
        onEvent: (eventName, ox, oy, dir) => {
          this.onSpriteEventCallback?.(eventName, ox, oy, dir, targetPos);
        },
      });
      effectiveLiftPx = v3Step.visualLiftWorldPx;

      // Trigger landing dust once when V3 jump enters crouch-landing frame (frameIndex === 2)
      if (this.stateMachine.state === 'JUMP' && v3Step.sample.frameIndex >= 2 && !this.v3JumpLandFired) {
        this.v3JumpLandFired = true;
        this.onLandCallback?.(this.x, this.y);
      }
    } else {
      this.visualRoot.setPosition(this.visualRecoilX, -this.jumpZ * this.baseScale + this.visualRecoilY);
      const seatedCompactFactor = this.seatId && this.stateMachine.isSeated ? 0.82 : 1;
      this.bodyPivot.setScale(this.baseScale * seatedCompactFactor);
    }
    // Retain joint telemetry for role attachments and the animation inspector.
    // Only the full-body V3 sprite is visible for the default male.
    if(!this.animationPaused||!this.sprite.drawing) this.sprite.act({
        animation, legacy:this.animator.skeleton, dt, time:this.stateMachine.stateElapsedMs/1000,
        duration:(this.stateMachine.durationMs ?? ANIMATION_DURATIONS_MS[animation] ?? 2400)/1000,
        direction:this.direction, seated:this.stateMachine.isSeated,speaking:this.stateMachine.isSpeaking,
        preview:this.previewLocomotion, x:this.x,y:this.y,scale:this.baseScale,
        lookX:Phaser.Math.Clamp(attentionDx/100,-1,1),lookY:Phaser.Math.Clamp(attentionDy/100,-1,1),
      });

    const compositeSeat = this.isUsingCompositeSeat() && activeSeatSpec !== null;
    const seatGroundRelY = compositeSeat && activeSeatSpec ? activeSeatSpec.spriteBottomY - activeSeatSpec.sitY : 0;

    // 4. Ground shadow stays on floor; suppressed when Seating V3 composite sits over the world stool shadow
    const heightRatio = Math.min(1, effectiveLiftPx / 65);
    const seatedScale = this.stateMachine.isSeated || this.stateMachine.isOnFloor ? 0.88 : 1.0;
    this.groundShadow.setVisible(this.layerVisibility.shadow && !compositeSeat);
    this.groundShadow.setScale((1 - heightRatio * 0.44) * seatedScale, (1 - heightRatio * 0.36) * seatedScale);
    this.groundShadow.setAlpha(0.32 * (1 - heightRatio * 0.55));

    // 5. Selection & voice ground rings align cleanly to stool base when seated with composite V3
    this.selectionRing.setPosition(0, seatGroundRelY);
    this.groundVfxLayer.setPosition(0, seatGroundRelY);
    if (this.selectionRing.visible) {
      const pulse = 1 + Math.sin(this.scene.time.now * 0.005) * 0.04;
      this.selectionRing.setScale(pulse, pulse);
    }

    // 6. Overhead UI tracks visual top cleanly (composite bounding box & Mayor crown clearance)
    this.syncPuppetCrownFallback();
    const labelBaseY = this.getOverheadBaseRelY();
    this.overheadUI.setY(
      labelBaseY -
        (this.useSpriteV3 && this.v3Body.getVisualTopRelY() !== null ? 0 : effectiveLiftPx) +
        (this.useSpriteV3 ? 0 : pose.rootY * this.baseScale * 0.35)
    );
    this.overheadUI.setScale(this.getLabelScale());
    if (this.voiceVisualActive && !this.voiceReducedMotion) {
      this.redrawNameplateAndVoice(this.scene.time.now);
    }

    if (this.debugOptions.showJoints) this.redrawDebugOverlay();

    // 8. Depth sorting strictly by seatGroundY when composite-seated, else character ground Y
    const depthY = compositeSeat && activeSeatSpec ? activeSeatSpec.spriteBottomY : this.y;
    this.setDepth(ENV_DEPTH.Y_SORT_OFFSET + depthY);
  }

  private redrawDebugOverlay(): void {
    const g = this.debugGfx;
    g.clear();
    const o = this.debugOptions;
    if (!o.showAnchor && !o.showCollision && !o.showJoints && !o.showBounds) return;

    // 1. Collision footprint circle
    if (o.showCollision) {
      g.lineStyle(2, 0x22c55e, 0.95);
      g.fillStyle(0x22c55e, 0.14);
      g.fillCircle(0, 0, this.collisionRadius);
      g.strokeCircle(0, 0, this.collisionRadius);
    }

    // 2. Bounding box around visual character height
    if (o.showBounds) {
      const w = 110 * this.baseScale;
      const h = 216 * this.baseScale;
      g.lineStyle(1.5, 0x38bdf8, 0.9);
      g.strokeRect(-w / 2, -h, w, h);
    }

    // 3. Render the actual solved skeleton, including knees and elbows.
    if (o.showJoints) {
      const p = this.sprite.renderedSkeleton ?? this.animator.skeleton;
      const chains = [[p.pelvis, p.chest, p.neck], ...[p.leftArm, p.rightArm, p.leftLeg, p.rightLeg].map(l => [l.root, l.joint, l.end])];
      for (const chain of chains) {
        g.lineStyle(1.5, 0xfef08a, 0.95);
        for (let i = 1; i < chain.length; i++) {
          g.lineBetween(chain[i - 1].x * this.baseScale, (chain[i - 1].y - this.jumpZ) * this.baseScale, chain[i].x * this.baseScale, (chain[i].y - this.jumpZ) * this.baseScale);
        }
        for (const pt of chain) {
          g.fillStyle(0x38bdf8, 1); g.fillCircle(pt.x * this.baseScale, (pt.y - this.jumpZ) * this.baseScale, 2.3);
        }
      }
    }

    // 4. Exact ground anchor crosshair at (0, 0)
    if (o.showAnchor) {
      g.lineStyle(2, 0xef4444, 1);
      g.lineBetween(-10, 0, 10, 0);
      g.lineBetween(0, -10, 0, 10);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(0, 0, 2.5);
    }
  }

  public getState(): CharacterStateName {
    return this.stateMachine.state;
  }

  /**
   * Returns world-space coordinates of the character's articulated left hand, right hand,
   * chest, or head so role weapons/props attach 1:1 with the actual IK skeleton.
   */
  /** True while this character renders the one-piece Seating V3 composite (character + stool). */
  public isUsingCompositeSeat(): boolean {
    return (
      this.visible &&
      this.useSpriteV3 &&
      this.stateMachine.isSeated &&
      Boolean(this.seatId) &&
      this.v3Body.isUsingCompositeSeat()
    );
  }

  /** Ground-ring Y offset relative to this Character container (aligns cleanly to stool base when seated V3). */
  public getGroundRingRelY(): number {
    if (!this.isUsingCompositeSeat() || !this.seatId) return 0;
    const seatSpec = this.resolveSeatSpecCallback?.(this.seatId) ?? null;
    return seatSpec ? seatSpec.spriteBottomY - seatSpec.sitY : 0;
  }

  /** Visual top Y relative to the Character container for overhead nameplates, badges & selection markers. */
  public getOverheadBaseRelY(): number {
    const top = this.v3Body.getVisualTopRelY();
    if (top !== null) {
      return Math.round(top - 8);
    }
    const base = this.stateMachine.isSeated || this.stateMachine.isOnFloor ? -102 : -112;
    return this.isPublicMayor ? base - 16 : base;
  }

  /**
   * Synchronizes Seated Actions V4 composite pose & depth atomically on the same frame
   * across idle, pointing, like, and every seated emote (keeping the separate stool hidden).
   */
  public syncSeatComposite(seatSpec: SeatGroundSpec | null): void {
    if (!this.useSpriteV3) return;
    const st = this.stateMachine.state;
    const anim = this.stateMachine.animation;
    const onStool = Boolean(this.seatId && this.stateMachine.isSeated && st !== 'STAND_UP');
    this.v3Body.syncCompositeSeatImmediate(seatSpec, this.direction, onStool, anim);

    const composite = this.isUsingCompositeSeat() && seatSpec !== null;
    const seatGroundRelY = composite && seatSpec ? seatSpec.spriteBottomY - seatSpec.sitY : 0;
    this.groundShadow.setVisible(this.layerVisibility.shadow && !composite);
    this.selectionRing.setPosition(0, seatGroundRelY);
    this.groundVfxLayer.setPosition(0, seatGroundRelY);
    const top = this.v3Body.getVisualTopRelY();
    if (top !== null) {
      this.overheadUI.setY(Math.round(top - 8));
    }
    const depthY = composite && seatSpec ? seatSpec.spriteBottomY : this.y;
    this.setDepth(ENV_DEPTH.Y_SORT_OFFSET + depthY);
  }

  public getWorldJointPosition(joint: 'leftHand' | 'rightHand' | 'chest' | 'head'): { x: number; y: number } {
    const sk = this.sprite.renderedSkeleton ?? this.animator.skeleton;
    const pt =
      joint === 'leftHand'
        ? sk.leftArm.end
        : joint === 'rightHand'
          ? sk.rightArm.end
          : joint === 'chest'
            ? sk.chest
            : { x: sk.neck.x, y: sk.neck.y - 42 };
    return {
      x: this.x + pt.x * this.baseScale,
      y: this.y + (pt.y - this.jumpZ) * this.baseScale,
    };
  }

  public getBaseScale(): number {
    return this.baseScale;
  }

  /**
   * Synchronizes a remote multiplayer avatar from a replicated PlayerStateSnapshot:
   * - Updates appearance (`default-male` / `default-female`), world position, facing, and seat/floor state.
   * - Computes clip elapsed time deterministically from `actionStartTimestamp` instead of replicating raw frames.
   */
  public applyRemoteSnapshot(
    snapshot: PlayerStateSnapshot,
    nowMs = Date.now(),
    targetWorldPos?: { x: number; y: number } | null
  ): void {
    const resolvedCharId: CharacterId = snapshot.appearanceId
      ? appearanceIdToCharacterId(snapshot.appearanceId)
      : snapshot.characterId;

    if (resolvedCharId !== this.characterId) {
      this.setCharacter(resolvedCharId);
    }
    if (snapshot.displayName && snapshot.displayName !== this.displayName) {
      this.setDisplayName(snapshot.displayName);
    }
    if (snapshot.badge !== undefined) {
      this.setBadge(snapshot.badge ?? null);
    }

    this.setPosition(snapshot.x, snapshot.y);
    this.setDirection(snapshot.direction);
    this.seatId = snapshot.isSitting ? (snapshot.seatId ?? this.seatId) : null;
    if (snapshot.isOnFloor) {
      this.lastSitMode = 'floor';
    } else if (snapshot.isSitting) {
      this.lastSitMode = 'chair';
    }
    this.targetPlayerId = snapshot.targetPlayerId ?? null;
    this.lookTarget = targetWorldPos ?? null;
    this.setSpeaking(Boolean(snapshot.isSpeaking));

    const anim = snapshot.emote && snapshot.animation === 'idle' ? snapshot.emote : snapshot.animation;
    const actionTs = snapshot.actionStartTimestamp ?? snapshot.emoteStartTimestamp ?? null;
    const isActionChanged =
      anim !== this.lastAppliedRemoteAnim ||
      (actionTs !== null && actionTs !== this.lastAppliedRemoteActionTs);

    if (isActionChanged) {
      this.lastAppliedRemoteAnim = anim;
      this.lastAppliedRemoteActionTs = actionTs;
      this.emoteStartTimestamp = snapshot.emoteStartTimestamp ?? null;
      this.actionStartTimestamp = actionTs;

      let nextState: CharacterStateName = 'IDLE';
      let durationMs: number | undefined;

      if (snapshot.emote && anim === snapshot.emote) {
        nextState = 'EMOTE';
        durationMs = this.useSpriteV3
          ? getV3InGameDurationMs(
              mapGameToV3Action('EMOTE', anim, this.lastSitMode),
              this.lastHorizontalDir,
              this.appearanceId ?? 'default-male'
            )
          : (ANIMATION_DURATIONS_MS[anim] ?? 1800);
      } else if (anim === 'jumping') {
        nextState = 'JUMP';
        durationMs = this.useSpriteV3
          ? getV3InGameDurationMs('jump', this.lastHorizontalDir, this.appearanceId ?? 'default-male')
          : undefined;
      } else if (anim === 'standing_up') {
        nextState = 'STAND_UP';
        durationMs = this.useSpriteV3
          ? getV3InGameDurationMs(
              this.lastSitMode === 'floor' ? 'standFromFloor' : 'standFromChair',
              this.lastHorizontalDir,
              this.appearanceId ?? 'default-male'
            )
          : ANIMATION_DURATIONS_MS.standing_up;
      } else if (snapshot.isOnFloor || anim === 'sit_cross_legged') {
        nextState = 'SIT_FLOOR';
      } else if (snapshot.isSitting || anim === 'seated_idle' || anim === 'sitting_down' || anim === 'campfire_sitting') {
        nextState = anim === 'sitting_down' ? 'SIT_DOWN' : 'SITTING';
      } else if (anim === 'running') {
        nextState = 'RUN';
      } else if (anim === 'walking') {
        nextState = 'WALK';
      } else {
        const entry = getCatalogEntry(anim);
        nextState = entry?.state ?? 'IDLE';
        durationMs = entry?.durationMs ?? ANIMATION_DURATIONS_MS[anim];
      }

      const elapsedMs = actionTs !== null ? Math.max(0, nowMs - actionTs) : 0;
      const remainingDurationMs =
        durationMs !== undefined ? Math.max(16, durationMs - elapsedMs) : undefined;

      this.stateMachine.transition(nextState, {
        animation: anim,
        emote: snapshot.emote ?? null,
        durationMs: remainingDurationMs,
        force: true,
      });

      if (this.useSpriteV3 && actionTs !== null) {
        this.v3Body.syncElapsedMs(elapsedMs);
      }
    }
  }

  public toPlayerStateSnapshot(): PlayerStateSnapshot {
    return {
      playerId: this.playerId,
      characterId: this.characterId,
      characterType: this.characterId,
      appearanceId: this.appearanceId ?? characterIdToAppearanceId(this.characterId),
      x: Math.round(this.x * 100) / 100,
      y: Math.round(this.y * 100) / 100,
      direction: this.direction,
      animation: this.stateMachine.animation,
      isSitting: this.stateMachine.isSeated,
      isOnFloor: this.stateMachine.isOnFloor,
      seatId: this.seatId,
      isSpeaking: this.stateMachine.isSpeaking,
      emote: this.stateMachine.emote,
      emoteStartTimestamp: this.emoteStartTimestamp,
      actionStartTimestamp: this.actionStartTimestamp,
      targetPlayerId: this.targetPlayerId,
      displayName: this.displayName,
      isSimulated: this.isSimulated,
      timestamp: Date.now(),
    };
  }
}

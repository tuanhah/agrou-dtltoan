import { MAP_TEXT } from '@/effects/mapText';
import { PressArea } from '@/effects/PressArea';
import { safeColours } from '@/ui/PlayerPrefs';
import Phaser from 'phaser';
import { RoleEffectsAudio } from '@/audio/RoleEffectsAudio';
import { Character } from '@/characters/Character';
import { vectorToDirection8 } from '@/characters/MovementMath';
import { VFXQuality } from '@/effects/ParticleManager';
import { ENV_DEPTH } from '@/world/EnvironmentLayers';
import { RoleAnimationEvent, canClientViewAnimationEvent } from './RoleAbilitySync';
import {
  ROLE_EFFECTS_MANIFEST,
  RoleEffectItemId,
  RoleEffectSfxId,
  RoleEffectVfxId,
  RoleSkillEffectId,
  getRoleEffectItemTextureKey,
  getRoleEffectVfxTextureKey,
  mapAbilityIdToSkillEffectId,
} from './RoleEffectsManifest';

interface SoftParticle {
  sprite: Phaser.GameObjects.Image;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ageMs: number;
  lifeMs: number;
  startScale: number;
  endScale: number;
  alpha: number;
}

interface ScheduledCue {
  atMs: number;
  sound: RoleEffectSfxId;
  fired: boolean;
}

interface ActiveSkillInstance {
  id: string;
  skillId: RoleSkillEffectId;
  event: RoleAnimationEvent;
  viewerId: string;
  actor: Character;
  targets: Character[];
  elapsedMs: number;
  durationMs: number;
  cues: ScheduledCue[];
  groundGfx: Phaser.GameObjects.Graphics;
  overlayGfx: Phaser.GameObjects.Graphics;
  itemSprite?: Phaser.GameObjects.Image;
  vfxPrimary?: Phaser.GameObjects.Image;
  vfxSecondary?: Phaser.GameObjects.Image;
  vfxTertiary?: Phaser.GameObjects.Image;
  banner?: Phaser.GameObjects.Container;
  burstFlags: Set<string>;
  affectedTargets: Set<Character>;
}

interface TargetHighlightHandle {
  character: Character;
  ringGfx: Phaser.GameObjects.Graphics;
  hitZone: PressArea;
  badge?: Phaser.GameObjects.Text;
  isSelected: boolean;
  isRecommended: boolean;
  isBlocked: boolean;
}

/** Ring under a person who can be picked: blocked, picked, suggested, any other. The safe set also differs in brightness. */
const RING_COLOURS = { usual: [0xef4444, 0xfacc15, 0x4ade80, 0x38bdf8], safe: [0x7a4a00, 0xffffff, 0xf0e442, 0x56b4e9] } as const;

const MAX_ACTIVE_EFFECTS = 16;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeInOutQuad(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function bell(t: number): number {
  return Math.sin(clamp01(t) * Math.PI);
}

/**
 * Production world-space renderer for all 10 supplied agrou-role-effects-v1 skills.
 *
 * Design guarantees:
 * - Driven directly by `vendor/agrou-role-effects-v1/skill-effects-manifest.json`.
 * - Uses the supplied preloaded transparent item & VFX PNGs + supplied WAV SFX.
 * - Tracks moving/seated characters' live `(x, y)` anchor every frame without splitting
 *   or deforming character body parts, and never mutates physics `(x, y)` on recoil.
 * - Ground circles render strictly behind characters; held items, projectiles, and
 *   transparent-center shield domes render above with clean depth sorting.
 * - Enforces viewer authorization before playing audio or visuals, caps particle counts,
 *   supports Reduced Motion mode, and cleans up cleanly on phase exit or scene shutdown.
 */
export class RoleSkillEffectsEngine {
  private scene: Phaser.Scene;
  public readonly audio: RoleEffectsAudio;
  public quality: VFXQuality = 'HIGH';
  public reducedMotion = false;

  private activeEffects: ActiveSkillInstance[] = [];
  private particles: SoftParticle[] = [];
  private nextInstanceId = 1;

  // Persistent authorized Guard shield indicator (shown ONLY to authorized Guard during NIGHT)
  private persistentShield: {
    target: Character;
    dome: Phaser.GameObjects.Image;
    ring: Phaser.GameObjects.Graphics;
    elapsedMs: number;
  } | null = null;

  // Clickable in-world character targeting rings
  private targetHighlights: TargetHighlightHandle[] = [];
  private highlightClockMs = 0;

  constructor(scene: Phaser.Scene, audio: RoleEffectsAudio) {
    this.scene = scene;
    this.audio = audio;
    this.audio.preloadAll();
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.clearAll());
    scene.events.once(Phaser.Scenes.Events.DESTROY, () => this.clearAll());
  }

  public setQuality(quality: VFXQuality): void {
    this.quality = quality;
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
    if (enabled) {
      for (const eff of this.activeEffects) {
        for (const t of eff.affectedTargets) {
          if (t.active) t.setVisualRecoil(0, 0);
        }
      }
    }
  }

  public getActiveCount(): number {
    return this.activeEffects.length;
  }

  public getActiveParticleCount(): number {
    return this.particles.length;
  }

  /**
   * Plays an authoritative, viewer-authorized role skill effect from `skill-effects-manifest.json`.
   * Returns false if the viewer is unauthorized or the event does not map to a V1 skill effect.
   */
  public playFromAuthorizedEvent(
    event: RoleAnimationEvent,
    viewerId: string,
    actor: Character,
    targets: Character[]
  ): boolean {
    if (!canClientViewAnimationEvent(viewerId, event)) {
      return false;
    }

    const skillId = event.skillEffectId ?? mapAbilityIdToSkillEffectId(event.abilityId);
    if (!skillId) return false;
    const spec = ROLE_EFFECTS_MANIFEST.skills[skillId];
    if (!spec) return false;

    // Evict oldest instance if exceeding concurrent effect budget
    while (this.activeEffects.length >= MAX_ACTIVE_EFFECTS) {
      const oldest = this.activeEffects.shift();
      if (oldest) this.destroyInstance(oldest);
    }

    const resolvedTargets = targets.length > 0 ? targets : [actor];
    const primaryTarget = resolvedTargets[0];

    // Gently face the actor toward the primary target if standing (without warping seated facing).
    // Strictly suppress facing turns & public vote gestures during anonymous/private voting so
    // synchronized facing/animation never leaks who voted for whom.
    const isAnonymousVote = skillId === 'vote_commit' && event.visibility !== 'public';
    if (
      skillId !== 'public_spirit' &&
      !isAnonymousVote &&
      actor !== primaryTarget &&
      !actor.stateMachine.isSeated &&
      actor.active &&
      primaryTarget.active
    ) {
      const dx = primaryTarget.x - actor.x;
      const dy = primaryTarget.y - actor.y;
      if (Math.hypot(dx, dy) > 6) {
        actor.setDirection(vectorToDirection8(dx, dy, actor.direction));
      }
    }

    // Gentle non-destructive character gesture cue for V3/Puppet characters (never breaks limbs)
    if (skillId === 'vote_commit' && !isAnonymousVote && actor.active && !actor.stateMachine.isSeated) {
      actor.playDirectAnimation('voting');
    } else if (
      (skillId === 'witch_heal' || skillId === 'witch_poison' || skillId === 'hunter_release') &&
      actor.active &&
      !actor.stateMachine.isSeated
    ) {
      actor.playDirectAnimation('pointing');
    }

    const groundGfx = this.scene.add.graphics();
    const overlayGfx = this.scene.add.graphics();
    groundGfx.setDepth(Math.min(actor.depth, primaryTarget.depth) - 6);
    overlayGfx.setDepth(Math.max(actor.depth, primaryTarget.depth) + 18);

    const itemSprite = this.createItemSprite(spec.item, actor.x, actor.y - 54);
    if (itemSprite) itemSprite.setVisible(false);

    let vfxPrimary: Phaser.GameObjects.Image | undefined;
    let vfxSecondary: Phaser.GameObjects.Image | undefined;
    let vfxTertiary: Phaser.GameObjects.Image | undefined;

    switch (skillId) {
      case 'witch_heal':
        vfxPrimary = this.createVfxSprite('heal_aura');
        break;
      case 'witch_poison':
        vfxPrimary = this.createVfxSprite('poison_splash');
        break;
      case 'guard_cast':
        vfxPrimary = this.createVfxSprite('shield_dome');
        break;
      case 'guard_block':
        vfxPrimary = this.createVfxSprite('shield_dome');
        vfxSecondary = this.createVfxSprite('wolf_slash');
        vfxTertiary = this.createVfxSprite('shield_block');
        break;
      case 'wolf_attack':
        vfxPrimary = this.createVfxSprite('wolf_slash');
        break;
      case 'seer_inspect':
        vfxPrimary = this.createVfxSprite('seer_insight');
        break;
      case 'cupid_link':
        vfxPrimary = this.createVfxSprite('cupid_link');
        vfxSecondary = this.createVfxSprite('cupid_link');
        break;
      case 'hunter_release':
        vfxPrimary = this.createVfxSprite('hunter_trail');
        break;
      case 'public_spirit':
        vfxPrimary = this.createVfxSprite('spirit_fade');
        break;
      case 'vote_commit':
      default:
        break;
    }

    const cues: ScheduledCue[] = spec.timeline
      .filter((step): step is { atMs: number; sound: RoleEffectSfxId } => Boolean(step.sound))
      .map((step) => ({
        atMs: step.atMs,
        sound: step.sound,
        fired: false,
      }));

    // Optional authorized banner (private Seer/Guard result or sanitized public spirit announcement)
    let banner: Phaser.GameObjects.Container | undefined;
    if (event.resultTextVi && (skillId === 'seer_inspect' || skillId === 'guard_block' || skillId === 'public_spirit')) {
      banner = this.createResultBanner(primaryTarget, event.resultTextVi, skillId);
      banner.setAlpha(0);
    }

    const instance: ActiveSkillInstance = {
      id: `rfx_${this.nextInstanceId++}`,
      skillId,
      event,
      viewerId,
      actor,
      targets: resolvedTargets,
      elapsedMs: 0,
      durationMs: this.reducedMotion ? Math.round(spec.durationMs * 0.82) : spec.durationMs,
      cues,
      groundGfx,
      overlayGfx,
      itemSprite,
      vfxPrimary,
      vfxSecondary,
      vfxTertiary,
      banner,
      burstFlags: new Set(),
      affectedTargets: new Set(),
    };

    // Fire 0ms sound cues immediately if authorized
    this.processAudioCues(instance);
    this.activeEffects.push(instance);
    return true;
  }

  /**
   * Displays or clears a subtle translucent persistent Guard shield indicator around
   * the protected player — strictly intended ONLY for the authorized Guard viewer during NIGHT.
   */
  public setAuthorizedGuardShield(target: Character | null): void {
    if (this.persistentShield && this.persistentShield.target === target && target?.active) {
      return;
    }
    if (this.persistentShield) {
      this.persistentShield.dome.destroy();
      this.persistentShield.ring.destroy();
      this.persistentShield = null;
    }
    if (!target || !target.active) return;
    const texKey = getRoleEffectVfxTextureKey('shield_dome');
    if (!this.scene.textures.exists(texKey)) return;

    const ring = this.scene.add.graphics();
    ring.setDepth(target.depth - 5);
    const dome = this.scene.add
      .image(target.x, target.y - 50, texKey)
      .setOrigin(0.5, 0.5)
      .setDisplaySize(136, 134)
      .setBlendMode(Phaser.BlendModes.SCREEN)
      .setAlpha(0.58)
      .setDepth(target.depth + 14);

    this.persistentShield = { target, dome, ring, elapsedMs: 0 };
  }

  /**
   * Renders clickable in-world targeting rings under valid target characters so players can
   * click/tap characters directly on the map during skill target selection.
   */
  public setTargetSelectionHighlights(
    entries: Array<{
      character: Character;
      isSelected: boolean;
      isRecommended?: boolean;
      isBlocked?: boolean;
      label?: string;
    }>,
    onSelect: (playerId: string) => void
  ): void {
    this.clearTargetSelectionHighlights();
    for (const entry of entries) {
      if (!entry.character.active) continue;
      const ringGfx = this.scene.add.graphics();
      ringGfx.setDepth(entry.character.depth - 4);

      const hitZone = new PressArea(this.scene, entry.character, { width: 80, height: 136, up: 36, depth: ENV_DEPTH.WORLD_UI + 60 }, () => onSelect(entry.character.playerId));
      hitZone.setClickable(!entry.isBlocked);

      let badge: Phaser.GameObjects.Text | undefined;
      if (entry.label) {
        badge = this.scene.add
          .text(entry.character.x, entry.character.y + 18, entry.label, {
            ...MAP_TEXT,
            fontSize: '11.5px',
            fontStyle: 'bold',
            color: entry.isBlocked ? '#fca5a5' : entry.isSelected ? '#ffe08a' : '#fff0cf',
            backgroundColor: 'rgba(43, 31, 20, 0.92)',
            padding: { x: 5, y: 2 },
          })
          .setOrigin(0.5, 0)
          .setDepth(ENV_DEPTH.WORLD_UI + 50);
      }

      this.targetHighlights.push({
        character: entry.character,
        ringGfx,
        hitZone,
        badge,
        isSelected: entry.isSelected,
        isRecommended: Boolean(entry.isRecommended),
        isBlocked: Boolean(entry.isBlocked),
      });
    }
  }

  public clearTargetSelectionHighlights(): void {
    for (const h of this.targetHighlights) {
      h.ringGfx.destroy();
      h.hitZone.destroy();
      h.badge?.destroy();
    }
    this.targetHighlights = [];
  }

  public hasActiveTargetHighlights(): boolean {
    return this.targetHighlights.length > 0;
  }

  public update(deltaMs: number): void {
    const dt = Math.min(deltaMs, 64);

    // 1. Update active skill timelines
    for (let i = this.activeEffects.length - 1; i >= 0; i--) {
      const inst = this.activeEffects[i];
      inst.elapsedMs += dt;
      this.processAudioCues(inst);

      if (inst.elapsedMs >= inst.durationMs || !inst.actor.active) {
        this.destroyInstance(inst);
        this.activeEffects.splice(i, 1);
        continue;
      }

      this.renderInstanceFrame(inst);
    }

    // 2. Update persistent Guard shield marker
    if (this.persistentShield) {
      const ps = this.persistentShield;
      if (!ps.target.active) {
        this.setAuthorizedGuardShield(null);
      } else {
        ps.elapsedMs += dt;
        const pulse = this.reducedMotion ? 1 : 0.985 + Math.sin(ps.elapsedMs * 0.004) * 0.025;
        ps.dome.setPosition(ps.target.x, ps.target.y - 50);
        ps.dome.setDisplaySize(134 * pulse, 132 * pulse);
        ps.dome.setAlpha(0.46 + (this.reducedMotion ? 0 : Math.sin(ps.elapsedMs * 0.004) * 0.08));
        ps.dome.setDepth(ps.target.depth + 14);

        ps.ring.clear();
        ps.ring.setDepth(ps.target.depth - 5);
        ps.ring.lineStyle(2.2, 0x56d6ff, 0.65);
        ps.ring.strokeEllipse(ps.target.x, ps.target.y + 1, 74 * pulse, 26 * pulse);
        ps.ring.fillStyle(0x56d6ff, 0.12);
        ps.ring.fillEllipse(ps.target.x, ps.target.y + 1, 70 * pulse, 24 * pulse);
      }
    }

    // 3. Update clickable targeting rings
    if (this.targetHighlights.length > 0) {
      this.highlightClockMs += dt;
      const pulse = this.reducedMotion ? 1 : 1 + Math.sin(this.highlightClockMs * 0.007) * 0.06;
      for (const h of this.targetHighlights) {
        if (!h.character.active) continue;
        h.hitZone.place(h.character);
        h.badge?.setPosition(h.character.x, h.character.y + 18);
        h.ringGfx.clear();
        h.ringGfx.setDepth(h.character.depth - 4);
        const [blocked, picked, suggested, other] = safeColours() ? RING_COLOURS.safe : RING_COLOURS.usual;
        const color = h.isBlocked ? blocked : h.isSelected ? picked : h.isRecommended ? suggested : other;
        const alpha = h.isSelected ? 0.95 : h.isBlocked ? 0.55 : 0.78;
        h.ringGfx.fillStyle(color, h.isSelected ? 0.24 : 0.12);
        h.ringGfx.fillEllipse(h.character.x, h.character.y + 2, 74 * pulse, 27 * pulse);
        h.ringGfx.lineStyle(h.isSelected ? (safeColours() ? 5 : 3) : 2.2, color, alpha);
        h.ringGfx.strokeEllipse(h.character.x, h.character.y + 2, 78 * pulse, 29 * pulse);
      }
    }

    // 4. Update lightweight particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.ageMs += dt;
      if (p.ageMs >= p.lifeMs) {
        p.sprite.destroy();
        this.particles.splice(i, 1);
        continue;
      }
      const u = p.ageMs / p.lifeMs;
      p.x += (p.vx * dt) / 1000;
      p.y += (p.vy * dt) / 1000;
      p.sprite.setPosition(p.x, p.y);
      p.sprite.setScale(Phaser.Math.Linear(p.startScale, p.endScale, u));
      p.sprite.setAlpha(p.alpha * (1 - u));
    }
  }

  public clearAll(): void {
    for (const inst of this.activeEffects) {
      this.destroyInstance(inst);
    }
    this.activeEffects = [];
    for (const p of this.particles) {
      p.sprite.destroy();
    }
    this.particles = [];
    this.setAuthorizedGuardShield(null);
    this.clearTargetSelectionHighlights();
    this.audio.stopAll();
  }

  private processAudioCues(inst: ActiveSkillInstance): void {
    const timeScale = inst.durationMs / ROLE_EFFECTS_MANIFEST.skills[inst.skillId].durationMs;
    for (const cue of inst.cues) {
      if (!cue.fired && inst.elapsedMs >= cue.atMs * timeScale) {
        cue.fired = true;
        this.audio.playForAuthorizedEvent(cue.sound, inst.event, inst.viewerId);
      }
    }
  }

  private renderInstanceFrame(inst: ActiveSkillInstance): void {
    const spec = ROLE_EFFECTS_MANIFEST.skills[inst.skillId];
    // Scale elapsed into canonical manifest milliseconds for exact keyframe alignment
    const t = (inst.elapsedMs / inst.durationMs) * spec.durationMs;
    const actor = inst.actor;
    const target = inst.targets[0] ?? actor;
    const targetB = inst.targets[1] ?? target;

    const ax = actor.x;
    const ay = actor.y;
    const tx = target.x;
    const ty = target.y;
    const dirSign = tx >= ax ? 1 : -1;
    const handX = ax + dirSign * 30;
    const handY = ay - 56;
    const targetMidY = ty - 52;

    inst.groundGfx.clear();
    inst.overlayGfx.clear();
    inst.groundGfx.setDepth(Math.min(actor.depth, target.depth) - 6);
    inst.overlayGfx.setDepth(Math.max(actor.depth, target.depth) + 18);

    const frontDepth = Math.max(actor.depth, target.depth) + 16;

    switch (inst.skillId) {
      case 'witch_heal':
      case 'witch_poison': {
        const isHeal = inst.skillId === 'witch_heal';
        const ringColor = isHeal ? 0x62f2b0 : 0xc15dff;

        // Phase 1 (0-330ms): Potion raised beside hand socket
        if (t < 330 && inst.itemSprite) {
          const u = easeOutCubic(t / 330);
          inst.itemSprite
            .setVisible(true)
            .setPosition(handX, handY - 6 * u)
            .setDisplaySize(44 * (0.76 + 0.24 * u), 50 * (0.76 + 0.24 * u))
            .setRotation(-0.14 * dirSign)
            .setAlpha(u)
            .setDepth(frontDepth);
        } else if (t < 950 && inst.itemSprite) {
          // Phase 2 (330-950ms): Parabolic arc flight toward target
          const u = easeInOutQuad((t - 330) / 620);
          const arcLift = this.reducedMotion ? 34 : 96;
          const px = Phaser.Math.Linear(handX, tx, u);
          const py = Phaser.Math.Linear(handY - 6, targetMidY - 8, u) - Math.sin(u * Math.PI) * arcLift;
          inst.itemSprite
            .setVisible(true)
            .setPosition(px, py)
            .setDisplaySize(44, 50)
            .setRotation((this.reducedMotion ? 0.35 : 5.2 * u) * dirSign)
            .setAlpha(1)
            .setDepth(frontDepth + 2);

          // Soft trail dot every ~65ms
          const trailStep = `trail_${Math.floor(t / 70)}`;
          if (!inst.burstFlags.has(trailStep)) {
            inst.burstFlags.add(trailStep);
            this.spawnParticles(px, py, isHeal ? 0x86efac : 0xd8b4fe, this.reducedMotion ? 1 : 2, {
              speed: 18,
              upBias: -14,
              lifeMs: 360,
              tex: 'vfx_dust',
            });
          }
        } else if (inst.itemSprite) {
          inst.itemSprite.setVisible(false);
        }

        // Phase 3 (950-end): Ground ring + heal_aura / poison_splash + rising particles
        if (t >= 950) {
          const p = clamp01((t - 950) / (spec.durationMs - 950));
          const fade = Math.min(1, p * 4.5) * Math.min(1, (1 - p) * 2.2);
          const rx = 44 + p * 26;
          const ry = 16 + p * 10;

          inst.groundGfx.fillStyle(ringColor, fade * 0.2);
          inst.groundGfx.fillEllipse(tx, ty + 2, rx * 2, ry * 2);
          inst.groundGfx.lineStyle(3, ringColor, fade * 0.9);
          inst.groundGfx.strokeEllipse(tx, ty + 2, rx * 2, ry * 2);

          if (inst.vfxPrimary) {
            const sz = (isHeal ? 148 : 144) * (0.86 + 0.2 * easeOutCubic(p));
            inst.vfxPrimary
              .setVisible(true)
              .setPosition(tx, targetMidY - (isHeal ? 12 * p : 4 * p))
              .setDisplaySize(sz, sz)
              .setAlpha(fade * 0.95)
              .setDepth(target.depth + 16);
          }

          if (!inst.burstFlags.has('impact')) {
            inst.burstFlags.add('impact');
            this.spawnParticles(
              tx,
              targetMidY,
              isHeal ? 0x6ee7b7 : 0xc084fc,
              this.particleCount(16),
              {
                speed: isHeal ? 52 : 68,
                upBias: isHeal ? -58 : -32,
                lifeMs: 780,
                tex: isHeal ? 'vfx_spark' : 'vfx_dust',
              }
            );
          }
        }
        break;
      }

      case 'guard_cast': {
        if (t < 760 && inst.itemSprite) {
          const a = bell(t / 760);
          inst.itemSprite
            .setVisible(true)
            .setPosition(handX, handY - 8 * a)
            .setDisplaySize(48, 45)
            .setAlpha(a)
            .setDepth(frontDepth);
        } else if (inst.itemSprite) {
          inst.itemSprite.setVisible(false);
        }

        if (t >= 470) {
          const p = clamp01((t - 470) / (spec.durationMs - 470));
          const fade = Math.min(1, p * 4) * Math.min(1, (1 - p) * 2.4);
          const sc = 0.78 + 0.24 * easeOutCubic(Math.min(1, p * 2.2));

          inst.groundGfx.fillStyle(0x56d6ff, fade * 0.18);
          inst.groundGfx.fillEllipse(tx, ty + 2, 106 * sc, 38 * sc);
          inst.groundGfx.lineStyle(3, 0x56d6ff, fade * 0.92);
          inst.groundGfx.strokeEllipse(tx, ty + 2, 114 * sc, 41 * sc);

          if (inst.vfxPrimary) {
            inst.vfxPrimary
              .setVisible(true)
              .setPosition(tx, targetMidY)
              .setDisplaySize(150 * sc, 148 * sc)
              .setAlpha(fade * 0.78)
              .setDepth(target.depth + 16);
          }

          if (!inst.burstFlags.has('dome')) {
            inst.burstFlags.add('dome');
            this.spawnParticles(tx, targetMidY, 0x7dd3fc, this.particleCount(14), {
              speed: 55,
              upBias: -36,
              lifeMs: 720,
              tex: 'vfx_spark',
            });
          }
        }
        break;
      }

      case 'guard_block': {
        // Server-confirmed block ONLY: dome wraps target, wolf_slash strikes at 450ms, shield_block sparks at 680ms
        const domeAlpha = Math.min(1, t / 220) * Math.min(1, (spec.durationMs - t) / 360);
        inst.groundGfx.fillStyle(0x56d6ff, domeAlpha * 0.18);
        inst.groundGfx.fillEllipse(tx, ty + 2, 110, 40);
        inst.groundGfx.lineStyle(3, 0x56d6ff, domeAlpha * 0.9);
        inst.groundGfx.strokeEllipse(tx, ty + 2, 118, 43);

        if (inst.vfxPrimary) {
          const hitBump = t >= 680 && t <= 920 ? 1.07 : 1;
          inst.vfxPrimary
            .setVisible(true)
            .setPosition(tx, targetMidY)
            .setDisplaySize(150 * hitBump, 148 * hitBump)
            .setAlpha(domeAlpha * 0.76)
            .setDepth(target.depth + 15);
        }

        // Incoming wolf slash hitting shield edge (450-860ms)
        if (t >= 450 && t <= 860 && inst.vfxSecondary) {
          const p = (t - 450) / 410;
          inst.vfxSecondary
            .setVisible(true)
            .setPosition(tx - 16 + p * 12, targetMidY - 4)
            .setDisplaySize(128, 126)
            .setAlpha(bell(p) * 0.92)
            .setDepth(target.depth + 17);
        } else if (inst.vfxSecondary) {
          inst.vfxSecondary.setVisible(false);
        }

        // Shield deflection flash + sparks (680-1560ms)
        if (t >= 680 && t <= 1560 && inst.vfxTertiary) {
          const p = (t - 680) / 880;
          const sc = 0.8 + 0.34 * easeOutCubic(p);
          inst.vfxTertiary
            .setVisible(true)
            .setPosition(tx - 10, targetMidY - 4)
            .setDisplaySize(156 * sc, 152 * sc)
            .setAlpha(Math.min(1, p * 6) * (1 - p))
            .setDepth(target.depth + 19);

          // Tiny damped visual-only recoil (never modifies physics x/y!)
          if (!this.reducedMotion && t < 960 && target.active) {
            const recoil = Math.sin(((t - 680) / 280) * Math.PI) * 5;
            target.setVisualRecoil(recoil, 0);
            inst.affectedTargets.add(target);
          } else if (target.active) {
            target.setVisualRecoil(0, 0);
          }

          if (!inst.burstFlags.has('block_sparks')) {
            inst.burstFlags.add('block_sparks');
            this.spawnParticles(tx - 10, targetMidY - 4, 0xfde68a, this.particleCount(16), {
              speed: 95,
              upBias: -24,
              lifeMs: 560,
              tex: 'vfx_spark',
            });
            this.spawnParticles(tx - 10, targetMidY - 4, 0x38bdf8, this.particleCount(10), {
              speed: 75,
              upBias: -15,
              lifeMs: 520,
              tex: 'vfx_spark',
            });
          }
        } else if (inst.vfxTertiary) {
          inst.vfxTertiary.setVisible(false);
        }
        break;
      }

      case 'wolf_attack': {
        if (t < 760 && inst.itemSprite) {
          const a = bell(t / 760);
          inst.itemSprite
            .setVisible(true)
            .setPosition(handX, handY - 6 * a)
            .setDisplaySize(48, 46)
            .setAlpha(a)
            .setDepth(frontDepth);
        } else if (inst.itemSprite) {
          inst.itemSprite.setVisible(false);
        }

        if (t >= 330) {
          const p = clamp01((t - 330) / (spec.durationMs - 330));
          const fade = Math.min(1, p * 5) * (1 - p);

          inst.groundGfx.fillStyle(0xf87171, fade * 0.22);
          inst.groundGfx.fillEllipse(tx, ty + 2, 108, 38);
          inst.groundGfx.lineStyle(3, 0xef4444, fade * 0.92);
          inst.groundGfx.strokeEllipse(tx, ty + 2, 114 + p * 18, 40 + p * 8);

          if (inst.vfxPrimary) {
            const sc = 0.85 + 0.24 * easeOutCubic(p);
            inst.vfxPrimary
              .setVisible(true)
              .setPosition(tx, targetMidY - 2)
              .setDisplaySize(142 * sc, 140 * sc)
              .setAlpha(Math.min(1, p * 6) * Math.min(1, (1 - p) * 2.1))
              .setDepth(target.depth + 17);
          }

          // Subtle visual-only recoil (zero physics knockback)
          if (!this.reducedMotion && p < 0.36 && target.active) {
            const kick = Math.sin((p / 0.36) * Math.PI) * 6 * dirSign;
            target.setVisualRecoil(kick, 0);
            inst.affectedTargets.add(target);
          } else if (target.active) {
            target.setVisualRecoil(0, 0);
          }

          if (!inst.burstFlags.has('slash')) {
            inst.burstFlags.add('slash');
            this.spawnParticles(tx, targetMidY, 0xf87171, this.particleCount(14), {
              speed: 88,
              upBias: -18,
              lifeMs: 520,
              tex: 'vfx_spark',
            });
          }
        }
        break;
      }

      case 'seer_inspect': {
        if (t < 1150 && inst.itemSprite) {
          const a = bell(t / 1150);
          inst.itemSprite
            .setVisible(true)
            .setPosition(handX, handY - 10 * a)
            .setDisplaySize(46, 46)
            .setAlpha(a)
            .setDepth(frontDepth);
        } else if (inst.itemSprite) {
          inst.itemSprite.setVisible(false);
        }

        if (t >= 360 && t <= 1200) {
          const beamAlpha = bell((t - 360) / 840) * 0.55;
          inst.overlayGfx.lineStyle(5, 0xa78bfa, beamAlpha * 0.45);
          inst.overlayGfx.lineBetween(handX, handY - 6, tx, targetMidY - 6);
          inst.overlayGfx.lineStyle(2, 0xfef08a, beamAlpha * 0.9);
          inst.overlayGfx.lineBetween(handX, handY - 6, tx, targetMidY - 6);
        }

        if (t >= 650) {
          const p = clamp01((t - 650) / (spec.durationMs - 650));
          const fade = Math.min(1, p * 4) * Math.min(1, (1 - p) * 2.2);
          const sc = 0.82 + 0.22 * easeOutCubic(p);

          inst.groundGfx.fillStyle(0xa78bfa, fade * 0.18);
          inst.groundGfx.fillEllipse(tx, ty + 2, 108 * sc, 38 * sc);
          inst.groundGfx.lineStyle(2.8, 0xc4b5fd, fade * 0.92);
          inst.groundGfx.strokeEllipse(tx, ty + 2, 114 * sc, 40 * sc);

          if (inst.vfxPrimary) {
            inst.vfxPrimary
              .setVisible(true)
              .setPosition(tx, targetMidY - 8)
              .setDisplaySize(148 * sc, 146 * sc)
              .setAlpha(fade * 0.95)
              .setDepth(target.depth + 17);
          }

          if (!inst.burstFlags.has('insight')) {
            inst.burstFlags.add('insight');
            this.spawnParticles(tx, targetMidY - 8, 0xc4b5fd, this.particleCount(12), {
              speed: 48,
              upBias: -42,
              lifeMs: 740,
              tex: 'vfx_spark',
            });
          }
        }
        break;
      }

      case 'cupid_link': {
        if (t < 960 && inst.itemSprite) {
          const a = bell(t / 960);
          inst.itemSprite
            .setVisible(true)
            .setPosition(handX, handY - 8 * a)
            .setDisplaySize(48, 44)
            .setAlpha(a)
            .setDepth(frontDepth);
        } else if (inst.itemSprite) {
          inst.itemSprite.setVisible(false);
        }

        if (t >= 450) {
          const p = clamp01((t - 450) / (spec.durationMs - 450));
          const fade = Math.min(1, p * 4) * Math.min(1, (1 - p) * 2.3);
          const ax2 = target.x;
          const ay2 = target.y - 54;
          const bx2 = targetB.x;
          const by2 = targetB.y - 54;

          // Ground rose-gold rings under BOTH linked targets
          for (const ch of [target, targetB]) {
            inst.groundGfx.lineStyle(2.5, 0xf9a8d4, fade * 0.85);
            inst.groundGfx.strokeEllipse(ch.x, ch.y + 2, 92, 32);
          }

          // Smooth curved golden-pink ribbon connecting the ACTUAL 2 targets
          const midX = (ax2 + bx2) / 2;
          const midY = Math.min(ay2, by2) - 46;
          const curve = new Phaser.Curves.QuadraticBezier(
            new Phaser.Math.Vector2(ax2, ay2),
            new Phaser.Math.Vector2(midX, midY),
            new Phaser.Math.Vector2(bx2, by2)
          );
          const drawPct = easeOutCubic(Math.min(1, p * 2.1));
          const samples = 24;
          const pts: Phaser.Math.Vector2[] = [];
          for (let s = 0; s <= samples; s++) {
            pts.push(curve.getPoint((s / samples) * drawPct));
          }
          if (pts.length > 1) {
            inst.overlayGfx.lineStyle(7, 0xf472b6, fade * 0.35);
            inst.overlayGfx.beginPath();
            inst.overlayGfx.moveTo(pts[0].x, pts[0].y);
            for (let s = 1; s < pts.length; s++) inst.overlayGfx.lineTo(pts[s].x, pts[s].y);
            inst.overlayGfx.strokePath();

            inst.overlayGfx.lineStyle(2.8, 0xfef08a, fade * 0.95);
            inst.overlayGfx.beginPath();
            inst.overlayGfx.moveTo(pts[0].x, pts[0].y);
            for (let s = 1; s < pts.length; s++) inst.overlayGfx.lineTo(pts[s].x, pts[s].y);
            inst.overlayGfx.strokePath();
          }

          const bob = this.reducedMotion ? 0 : Math.sin(p * Math.PI * 3) * 4;
          if (inst.vfxPrimary) {
            inst.vfxPrimary
              .setVisible(true)
              .setPosition(ax2, ay2 - 36 + bob)
              .setDisplaySize(104, 102)
              .setAlpha(fade * 0.96)
              .setDepth(target.depth + 17);
          }
          if (inst.vfxSecondary && targetB !== target) {
            inst.vfxSecondary
              .setVisible(true)
              .setPosition(bx2, by2 - 36 - bob)
              .setDisplaySize(104, 102)
              .setAlpha(fade * 0.96)
              .setDepth(targetB.depth + 17);
          }

          if (!inst.burstFlags.has('cupid_hearts')) {
            inst.burstFlags.add('cupid_hearts');
            this.spawnParticles(midX, midY + 14, 0xf472b6, this.particleCount(10), {
              speed: 44,
              upBias: -36,
              lifeMs: 820,
              tex: 'vfx_heart',
            });
          }
        }
        break;
      }

      case 'hunter_release': {
        if (t < 740 && inst.itemSprite) {
          const a = bell(t / 740);
          inst.itemSprite
            .setVisible(true)
            .setPosition(handX, handY - 4)
            .setDisplaySize(48, 50)
            .setAlpha(a)
            .setDepth(frontDepth);
        } else if (inst.itemSprite) {
          inst.itemSprite.setVisible(false);
        }

        if (t >= 350) {
          const p = clamp01((t - 350) / (spec.durationMs - 350));
          const flyU = easeOutCubic(Math.min(1, p * 2.1));
          const px = Phaser.Math.Linear(handX, tx, flyU);
          const py = Phaser.Math.Linear(handY - 4, targetMidY, flyU);
          const angle = Math.atan2(targetMidY - (handY - 4), tx - handX);
          const fade = Math.min(1, p * 6) * (1 - p);

          if (inst.vfxPrimary) {
            inst.vfxPrimary
              .setVisible(true)
              .setPosition(px, py)
              .setDisplaySize(138, 134)
              .setRotation(angle)
              .setAlpha(fade * 0.98)
              .setDepth(frontDepth + 3);
          }

          if (p >= 0.44) {
            inst.groundGfx.lineStyle(3, 0xfbbf24, (1 - p) * 0.92);
            inst.groundGfx.strokeEllipse(tx, ty + 2, 108 + p * 22, 38 + p * 8);
            if (!inst.burstFlags.has('hunter_hit')) {
              inst.burstFlags.add('hunter_hit');
              this.spawnParticles(tx, targetMidY, 0xfde047, this.particleCount(16), {
                speed: 96,
                upBias: -24,
                lifeMs: 560,
                tex: 'vfx_spark',
              });
            }
          }
        }
        break;
      }

      case 'vote_commit': {
        if (t >= 180) {
          const p = clamp01((t - 180) / (spec.durationMs - 180));
          const fade = Math.min(1, p * 5.5) * Math.min(1, (1 - p) * 2.4);
          const popScale = p < 0.25 ? 0.65 + 0.45 * easeOutCubic(p / 0.25) : 1.04 - 0.04 * p;

          inst.groundGfx.fillStyle(0xfbbf24, fade * 0.18);
          inst.groundGfx.fillEllipse(tx, ty + 2, 98, 34);
          inst.groundGfx.lineStyle(3, 0xfbbf24, fade * 0.95);
          inst.groundGfx.strokeEllipse(tx, ty + 2, 104, 37);

          if (inst.itemSprite) {
            inst.itemSprite
              .setVisible(true)
              .setPosition(tx, ty - 114 - (this.reducedMotion ? 0 : (1 - easeOutCubic(Math.min(1, p * 3))) * 14))
              .setDisplaySize(44 * popScale, 48 * popScale)
              .setAlpha(fade)
              .setDepth(ENV_DEPTH.WORLD_UI + 10);
          }
        }
        break;
      }

      case 'public_spirit': {
        // Strictly neutral sanitized departure — NEVER reveals cause, attacker, or hidden role
        const p = clamp01(t / spec.durationMs);
        const ringAlpha = bell(p) * 0.85;
        inst.groundGfx.fillStyle(0x93c5fd, ringAlpha * 0.16);
        inst.groundGfx.fillEllipse(tx, ty + 2, 102 + p * 22, 36 + p * 8);
        inst.groundGfx.lineStyle(2.5, 0xbae6fd, ringAlpha * 0.9);
        inst.groundGfx.strokeEllipse(tx, ty + 2, 108 + p * 24, 39 + p * 9);

        if (t >= 350) {
          const sp = clamp01((t - 350) / (spec.durationMs - 350));
          const fade = Math.min(1, sp * 3.8) * Math.min(1, (1 - sp) * 2.0);
          const riseY = sp * (this.reducedMotion ? 26 : 64);

          if (target.active) {
            // Softly dim departing character silhouette while spirit rises
            const targetAlpha = 1 - Math.sin(Math.min(1, sp * 1.4) * Math.PI * 0.5) * 0.58;
            target.setEffectVisualAlpha(targetAlpha);
            inst.affectedTargets.add(target);
          }

          if (inst.vfxPrimary) {
            inst.vfxPrimary
              .setVisible(true)
              .setPosition(tx, targetMidY - riseY * 0.45)
              .setDisplaySize(148 * (0.9 + 0.16 * sp), 146 * (0.9 + 0.16 * sp))
              .setAlpha(fade * 0.92)
              .setDepth(target.depth + 16);
          }

          if (inst.itemSprite) {
            inst.itemSprite
              .setVisible(true)
              .setPosition(tx, ty - 74 - riseY)
              .setDisplaySize(54, 54)
              .setAlpha(fade * 0.96)
              .setDepth(target.depth + 18);
          }

          if (!inst.burstFlags.has('spirit_wisps')) {
            inst.burstFlags.add('spirit_wisps');
            this.spawnParticles(tx, targetMidY, 0xbae6fd, this.particleCount(14), {
              speed: 36,
              upBias: -56,
              lifeMs: 1150,
              tex: 'vfx_dust',
            });
          }
        }
        break;
      }
    }

    // Update optional authorized floating pill banner
    if (inst.banner && target.active) {
      const p = clamp01(inst.elapsedMs / inst.durationMs);
      const bAlpha = Math.min(1, p * 4.5) * Math.min(1, (1 - p) * 2.6);
      inst.banner.setPosition(tx, ty - 144 - (this.reducedMotion ? 0 : p * 10));
      inst.banner.setAlpha(bAlpha);
    }
  }

  private createItemSprite(
    itemId: RoleEffectItemId,
    x: number,
    y: number
  ): Phaser.GameObjects.Image | undefined {
    const key = getRoleEffectItemTextureKey(itemId);
    if (!this.scene.textures.exists(key)) return undefined;
    return this.scene.add.image(x, y, key).setOrigin(0.5, 0.5).setVisible(false);
  }

  private createVfxSprite(vfxId: RoleEffectVfxId): Phaser.GameObjects.Image | undefined {
    const key = getRoleEffectVfxTextureKey(vfxId);
    if (!this.scene.textures.exists(key)) return undefined;
    const img = this.scene.add.image(0, 0, key).setOrigin(0.5, 0.5).setVisible(false);
    // Luminous additive/screen blending keeps character faces crisp inside auras, domes, and mist
    if (
      vfxId === 'shield_dome' ||
      vfxId === 'shield_block' ||
      vfxId === 'heal_aura' ||
      vfxId === 'seer_insight' ||
      vfxId === 'cupid_link' ||
      vfxId === 'hunter_trail' ||
      vfxId === 'spirit_fade'
    ) {
      img.setBlendMode(Phaser.BlendModes.SCREEN);
    }
    return img;
  }

  private createResultBanner(
    target: Character,
    text: string,
    skillId: RoleSkillEffectId
  ): Phaser.GameObjects.Container {
    const container = this.scene.add
      .container(target.x, target.y - 144)
      .setDepth(ENV_DEPTH.WORLD_UI + 35);
    const borderHex =
      skillId === 'seer_inspect'
        ? '#a78bfa'
        : skillId === 'guard_block'
          ? '#38bdf8'
          : '#bae6fd';
    const label = this.scene.add
      .text(0, 0, text, {
        ...MAP_TEXT,
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f8fafc',
        backgroundColor: 'rgba(15, 23, 42, 0.9)',
        padding: { x: 10, y: 5 },
      })
      .setOrigin(0.5);

    const bg = this.scene.add
      .rectangle(0, 0, label.width + 6, label.height + 4, 0x0f172a, 0.2)
      .setStrokeStyle(1.8, Phaser.Display.Color.HexStringToColor(borderHex).color, 0.95);
    container.add([bg, label]);
    return container;
  }

  private particleCount(base: number): number {
    if (this.reducedMotion) return Math.max(2, Math.round(base * 0.28));
    if (this.quality === 'LOW') return Math.max(4, Math.round(base * 0.4));
    if (this.quality === 'MEDIUM') return Math.max(6, Math.round(base * 0.7));
    return base;
  }

  private spawnParticles(
    x: number,
    y: number,
    tint: number,
    count: number,
    opts: { speed: number; upBias: number; lifeMs: number; tex: string }
  ): void {
    const maxParticles = this.reducedMotion || this.quality === 'LOW' ? 28 : 90;
    const texKey = this.scene.textures.exists(opts.tex) ? opts.tex : 'vfx_dust';
    if (!this.scene.textures.exists(texKey)) return;

    for (let i = 0; i < count; i++) {
      if (this.particles.length >= maxParticles) {
        const oldest = this.particles.shift();
        oldest?.sprite.destroy();
      }
      const angle = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.55;
      const spd = opts.speed * (0.45 + Math.random() * 0.75);
      const sprite = this.scene.add
        .image(x + (Math.random() - 0.5) * 20, y + (Math.random() - 0.5) * 20, texKey)
        .setTint(tint)
        .setDepth(ENV_DEPTH.WORLD_UI + 14);
      this.particles.push({
        sprite,
        x: sprite.x,
        y: sprite.y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd + opts.upBias,
        ageMs: 0,
        lifeMs: opts.lifeMs * (0.75 + Math.random() * 0.4),
        startScale: 0.42 + Math.random() * 0.34,
        endScale: 0.1,
        alpha: 0.9,
      });
    }
  }

  private destroyInstance(inst: ActiveSkillInstance): void {
    inst.groundGfx.destroy();
    inst.overlayGfx.destroy();
    inst.itemSprite?.destroy();
    inst.vfxPrimary?.destroy();
    inst.vfxSecondary?.destroy();
    inst.vfxTertiary?.destroy();
    inst.banner?.destroy();
    for (const t of inst.affectedTargets) {
      if (t.active) {
        t.setVisualRecoil(0, 0);
        // Keep public_spirit dim state synced by live match UI, reset clean visual alpha here
        t.setEffectVisualAlpha(1);
      }
    }
    inst.affectedTargets.clear();
  }
}

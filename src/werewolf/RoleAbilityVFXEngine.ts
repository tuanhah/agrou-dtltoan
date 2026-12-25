import { MAP_TEXT } from '@/effects/mapText';
import Phaser from 'phaser';
import { SoundFXManager } from '@/audio/SoundFXManager';
import { Character } from '@/characters/Character';
import { vectorToDirection8 } from '@/characters/MovementMath';
import { ParticleManager, VFXQuality } from '@/effects/ParticleManager';
import { AnimationName } from '@/multiplayer/PlayerState';
import {
  AbilityOutcome,
  AbilityStageName,
  ROLE_ABILITY_CATALOG,
  RoleAnimationEvent,
} from './RoleAbilitySync';

export type AmbienceLightingMode = 'day' | 'night';

interface ProjectileEffect {
  physical:boolean;
  sprite: Phaser.GameObjects.Image;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  arcHeight: number;
  waveAmp: number;
  spinSpeed: number;
  orientToPath: boolean;
  trailTex?: string;
  trailTint?: number;
  trailAccumMs: number;
  elapsedMs: number;
  durationMs: number;
  onArrive?: () => void;
}

interface RibbonEffect {
  gfx: Phaser.GameObjects.Graphics;
  a: Character;
  b: Character;
  color: number;
  elapsedMs: number;
  durationMs: number;
  heartA?: Phaser.GameObjects.Image;
  heartB?: Phaser.GameObjects.Image;
}

interface BarrierEffect {
  sprite: Phaser.GameObjects.Image;
  target: Character;
  elapsedMs: number;
  durationMs: number;
  tint: number;
  pulseSpeed: number;
}

interface TransformOverlay {
  crest: Phaser.GameObjects.Image;
  aura: Phaser.GameObjects.Image;
  owner: Character;
  elapsedMs: number;
  durationMs: number;
  tint: number;
  mistTint: number;
  mistAccumMs: number;
}

interface FloatingBanner {
  container: Phaser.GameObjects.Container;
  target: Character;
  offsetY: number;
  elapsedMs: number;
  durationMs: number;
}

interface ScheduledStageAction {
  delayMs: number;
  stage: AbilityStageName;
  fired: boolean;
  run: () => void;
}

interface ActiveAbilitySequence {
  event: RoleAnimationEvent;
  actor: Character;
  targets: Character[];
  elapsedMs: number;
  totalDurationMs: number;
  actions: ScheduledStageAction[];
  onStageChange?: (stage: AbilityStageName, ev: RoleAnimationEvent) => void;
}

/**
 * Production modular Role Ability Animation & VFX Engine.
 * Coordinates real articulated character body poses with reusable subsystems:
 * - Held props locked 1:1 to IK joints
 * - Arcing projectiles (potions, arrows, heart arrows, Seer pulse, flute notes)
 * - Magical barriers & ground auras (Guard dome, Elder staff shockwave, enchanted ring)
 * - Animated Bézier ribbons (Lovers connection & broken heart)
 * - Stylized Wolf / White Wolf transformations
 * - Readable voting indicators & Village Chief crown/weight
 * - Subtle camera reactions + Daylight/Nighttime forest lighting
 * - Quality tiers (LOW / MEDIUM / HIGH) & Reduced Motion accessibility mode
 */
export class RoleAbilityVFXEngine {
  private scene: Phaser.Scene;
  private particles: ParticleManager;
  private sfx: SoundFXManager;

  public quality: VFXQuality = 'HIGH';
  public reducedMotion = false;
  public ambience: AmbienceLightingMode = 'day';

  private projectiles: ProjectileEffect[] = [];
  private ribbons: RibbonEffect[] = [];
  private barriers: BarrierEffect[] = [];
  private transforms: TransformOverlay[] = [];
  private banners: FloatingBanner[] = [];
  private sequences: ActiveAbilitySequence[] = [];

  private lightingRect: Phaser.GameObjects.Rectangle;
  private moonlightGlow: Phaser.GameObjects.Arc;
  private lightingAlpha = 0;
  private targetLightingAlpha = 0;

  constructor(scene: Phaser.Scene, particles: ParticleManager, sfx: SoundFXManager) {
    this.scene = scene;
    this.particles = particles;
    this.sfx = sfx;

    // Subtle atmospheric night tint overlay (world space, never blocks UI)
    this.lightingRect = scene.add
      .rectangle(640, 410, 1480, 980, 0x0b1530, 0)
      .setDepth(8400)
      .setBlendMode(Phaser.BlendModes.MULTIPLY);

    this.moonlightGlow = scene.add
      .arc(640, 448, 220, 0, 360, false, 0xf59e0b, 0)
      .setDepth(8401)
      .setBlendMode(Phaser.BlendModes.ADD);
  }

  public setQuality(q: VFXQuality): void {
    this.quality = q;
    this.particles.setQuality(q);
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
  }

  public setAmbience(mode: AmbienceLightingMode): void {
    this.ambience = mode;
    this.targetLightingAlpha = mode === 'night' ? 0.42 : 0;
  }

  /**
   * Executes a structured 8-stage Role Ability Sequence from an authoritative event.
   * Animations NEVER block gameplay rules — they play cleanly alongside state updates.
   */
  public playRoleAbility(
    event: RoleAnimationEvent,
    actor: Character,
    targets: Character[],
    onStageChange?: (stage: AbilityStageName, ev: RoleAnimationEvent) => void
  ): void {
    // Body stages run independently; visual effects respect the shared VFX switch.

    const meta = ROLE_ABILITY_CATALOG[event.abilityId];
    const total = meta.totalDurationMs;
    const primaryTarget = targets[0] ?? actor;

    // Face actor toward primary target naturally
    if (primaryTarget !== actor) {
      actor.lookAtPlayer(primaryTarget);
      actor.setDirection(vectorToDirection8(primaryTarget.x - actor.x, primaryTarget.y - actor.y, actor.direction));
    }

    const actions: ScheduledStageAction[] = [];
    const atStage = (stage: AbilityStageName, run: () => void, extraOffsetMs = 0) => {
      const def = meta.stages.find((s) => s.stage === stage);
      actions.push({
        delayMs: (def?.startMs ?? 0) + extraOffsetMs,
        stage,
        fired: false,
        run,
      });
    };

    const setActorAnim = (anim: AnimationName, durMs: number) => {
      actor.stateMachine.transition('EMOTE', {
        animation: anim,
        emote: anim as never,
        durationMs: durMs,
        force: true,
      });
    };

    const playTargetReaction = (t: Character, anim: AnimationName, durMs = 1400) => {
      t.stateMachine.transition('EMOTE', {
        animation: anim,
        emote: anim as never,
        durationMs: durMs,
        force: true,
      });
    };

    switch (event.abilityId) {
      case 'villager_vote': {
        atStage('preparation', () => setActorAnim('role_villager_vote', total));
        atStage('character_action', () => {
          this.sfx.playRoleAbilitySound('vote');
          this.spawnBanner(actor, `🗳️ Bỏ phiếu: ${primaryTarget.displayName}`, '#e2e8f0', '#1e293b', 1650);
        });
        atStage('target_impact', () => {
          this.spawnTargetRing(primaryTarget, 0xfbbf24, 900);
          this.spawnBanner(primaryTarget, '👆 Bị nghi ngờ (+1)', '#fef3c7', '#78350f', 1400);
        });
        break;
      }

      case 'chief_vote': {
        const w = event.voteWeight ?? 2;
        atStage('preparation', () => {
          setActorAnim('role_chief_vote', total);
        });
        atStage('character_action', () => {
          this.sfx.playRoleAbilitySound('chief_vote');
          this.spawnGroundAura(actor, 0xfacc15, 1.5, 900);
          this.triggerCameraPulse(0.004, 150);
        });
        atStage('projectile_or_magic', () => {
          if (primaryTarget !== actor) {
            this.spawnProjectile(actor, primaryTarget, 'vfx_star', 520, {
              arcHeight: 45,
              tint: 0xfacc15,
              scale: 1.15,
              trailTex: 'vfx_spark',
              trailTint: 0xfef08a,
            });
          }
        });
        atStage('target_impact', () => {
          this.spawnTargetRing(primaryTarget, 0xfacc15, 1100);
          this.spawnBanner(primaryTarget, `👑 Phiếu Trưởng Làng (×${w})`, '#fef08a', '#78350f', 1700);
        });
        break;
      }

      case 'seer_inspect': {
        atStage('preparation', () => {
          setActorAnim('role_seer_cast', total);
        });
        atStage('anticipation', () => {
          this.spawnBurst(actor.x, actor.y - 68, 'vfx_spark', 0x38bdf8, 8, 520);
        });
        atStage('projectile_or_magic', () => {
          this.sfx.playRoleAbilitySound('seer_pulse');
          this.spawnProjectile(actor, primaryTarget, 'vfx_glow', 580, {
            arcHeight: 28,
            tint: 0x38bdf8,
            scale: 0.9,
            trailTex: 'vfx_spark',
            trailTint: 0x93c5fd,
          });
        });
        atStage('target_impact', () => {
          this.spawnGroundAura(primaryTarget, 0x38bdf8, 1.3, 850);
          this.spawnBurst(primaryTarget.x, primaryTarget.y - 64, 'vfx_spark', 0x60a5fa, 10, 620);
        });
        atStage('gameplay_result', () => {
          const msg =
            event.resultTextVi ??
            (event.outcome === 'failed' ? '🔮 Không xác định được vai trò.' : `🔮 Kết quả soi: ${primaryTarget.displayName}`);
          this.spawnBanner(actor, msg, '#bae6fd', '#0c4a6e', 1800);
        });
        break;
      }

      case 'guard_protect': {
        atStage('preparation', () => {
          setActorAnim('role_guard_shield', total);
        });
        atStage('character_action', () => {
          this.sfx.playRoleAbilitySound('shield_cast');
          this.spawnGroundAura(actor, 0x38bdf8, 1.25, 700);
        });
        atStage('projectile_or_magic', () => {
          this.spawnBarrier(primaryTarget, 2200, 0x7dd3fc);
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(primaryTarget, '🛡️ Được Bảo Vệ Đêm Nay', '#bae6fd', '#0f172a', 1500);
        });
        break;
      }

      case 'guard_block': {
        atStage('preparation', () => {
          setActorAnim('role_guard_shield', total);
          this.spawnBarrier(primaryTarget, 1750, 0x7dd3fc);
        });
        atStage('target_impact', () => {
          this.sfx.playRoleAbilitySound('shield_block');
          playTargetReaction(primaryTarget, 'role_target_blocked', 1000);
          this.spawnImpactFlash(primaryTarget, 'ww_vfx_claw', 0xef4444, 380);
          this.spawnGroundAura(primaryTarget, 0x38bdf8, 1.75, 700);
          this.spawnBurst(primaryTarget.x, primaryTarget.y - 62, 'vfx_spark', 0xfef08a, 12, 520);
          this.triggerCameraPulse(0.007, 170);
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(primaryTarget, '🛡️ Khiên Đã Chặn Đòn Cắn!', '#fef08a', '#0c4a6e', 1600);
        });
        break;
      }

      case 'witch_heal': {
        atStage('preparation', () => {
          setActorAnim('role_witch_heal', total);
        });
        atStage('projectile_or_magic', () => {
          this.sfx.playRoleAbilitySound('potion_throw');
          this.spawnProjectile(actor, primaryTarget, 'ww_prop_potion_heal', 560, {
            arcHeight: 115,
            spinSpeed: 8.5,
            scale: 0.9,
            trailTex: 'vfx_spark',
            trailTint: 0x4ade80,
          });
        });
        atStage('target_impact', () => {
          this.sfx.playRoleAbilitySound('potion_heal');
          this.spawnBurst(primaryTarget.x, primaryTarget.y - 54, 'vfx_spark', 0x4ade80, 14, 780);
          this.spawnGroundAura(primaryTarget, 0x22c55e, 1.45, 950);
          playTargetReaction(primaryTarget, 'role_target_healed', 1500);
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(primaryTarget, '💚 Đã Được Phù Thủy Cứu Sống!', '#bbf7d0', '#14532d', 1650);
        });
        break;
      }

      case 'witch_poison': {
        atStage('preparation', () => {
          setActorAnim('role_witch_poison', total);
        });
        atStage('projectile_or_magic', () => {
          this.sfx.playRoleAbilitySound('potion_throw');
          this.spawnProjectile(actor, primaryTarget, 'ww_prop_potion_poison', 560, {
            arcHeight: 96,
            spinSpeed: -9.5,
            scale: 0.9,
            trailTex: 'vfx_steam',
            trailTint: 0xc084fc,
          });
        });
        atStage('target_impact', () => {
          this.sfx.playRoleAbilitySound('potion_poison');
          this.spawnBurst(primaryTarget.x, primaryTarget.y - 56, 'vfx_steam', 0xa855f7, 14, 920);
          this.spawnGroundAura(primaryTarget, 0x9333ea, 1.4, 850);
          this.triggerCameraPulse(0.005, 160);
          this.applyOutcomeReaction(primaryTarget, event.outcome, 'role_target_eliminated');
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(
            primaryTarget,
            event.outcome === 'protected' ? '🛡️ Miễn Nhiễm Độc!' : '☠️ Bị Hạ Độc!',
            '#e9d5ff',
            '#3b0764',
            1600
          );
        });
        break;
      }

      case 'hunter_shoot': {
        atStage('preparation', () => {
          setActorAnim('role_hunter_aim', total);
        });
        atStage('projectile_or_magic', () => {
          this.sfx.playRoleAbilitySound('bow_release');
          this.spawnProjectile(actor, primaryTarget, 'ww_prop_arrow', 340, {
            arcHeight: 16,
            orientToPath: true,
            scale: 0.95,
            trailTex: 'vfx_spark',
            trailTint: 0xfef3c7,
          });
        });
        atStage('target_impact', () => {
          this.sfx.playRoleAbilitySound('arrow_hit');
          this.spawnBurst(primaryTarget.x, primaryTarget.y - 62, 'vfx_spark', 0xfbbf24, 10, 480);
          this.triggerCameraPulse(0.007, 160);
          this.applyOutcomeReaction(primaryTarget, event.outcome, 'role_target_eliminated');
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(
            primaryTarget,
            event.outcome === 'protected' ? '🛡️ Đỡ Được Mũi Tên!' : '🏹 Bị Thợ Săn Kéo Theo!',
            '#fed7aa',
            '#7c2d12',
            1650
          );
        });
        break;
      }

      case 'cupid_link': {
        const loverA = targets[0] ?? primaryTarget;
        const loverB = targets[1] ?? actor;
        atStage('preparation', () => {
          setActorAnim('role_cupid_bow', total);
        });
        atStage('projectile_or_magic', () => {
          this.sfx.playRoleAbilitySound('cupid_arrow');
          this.spawnProjectile(actor, loverA, 'ww_prop_heart_arrow', 460, {
            arcHeight: 42,
            orientToPath: true,
            scale: 0.95,
            trailTex: 'vfx_heart',
            trailTint: 0xf472b6,
          });
        });
        atStage('projectile_or_magic',()=>{
            if (!actor.active || !loverB.active) return;
            this.sfx.playRoleAbilitySound('cupid_arrow');
            this.spawnProjectile(actor, loverB, 'ww_prop_heart_arrow', 460, {
              arcHeight: 42,
              orientToPath: true,
              scale: 0.95,
              trailTex: 'vfx_heart',
              trailTint: 0xfb7185,
            });
        },260);
        atStage('target_impact', () => {
          this.spawnRibbon(loverA, loverB, 0xf472b6, 2600, true);
          this.spawnBurst(loverA.x, loverA.y - 76, 'vfx_heart', 0xfb7185, 5, 760);
          this.spawnBurst(loverB.x, loverB.y - 76, 'vfx_heart', 0xfb7185, 5, 760);
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(loverA, '💘 Đã Ghép Cặp Đôi', '#fbcfe8', '#831843', 1650);
        });
        break;
      }

      case 'little_girl_peek': {
        atStage('preparation', () => setActorAnim('role_little_girl_peek', total));
        atStage('character_action', () => {
          this.sfx.playRoleAbilitySound('little_girl_peek');
          for (const suspect of targets) {
            if (suspect !== actor) this.spawnTargetRing(suspect, 0xf59e0b, 1200);
          }
        });
        atStage('gameplay_result', () => {
          const txt =
            event.resultTextVi ??
            (event.outcome === 'failed'
              ? '👀 Đàn Sói nghe thấy tiếng động!'
              : `👀 Nhìn trộm thành công: thấy bóng ${primaryTarget.displayName}`);
          this.spawnBanner(actor, txt, '#fef3c7', '#451a03', 1800);
        });
        break;
      }

      case 'elder_aura': {
        atStage('preparation', () => {
          setActorAnim('role_elder_staff', total);
        });
        atStage('character_action', () => {
          this.sfx.playRoleAbilitySound('staff_slam');
          this.spawnGroundAura(actor, 0xfacc15, 1.85, 1100);
          this.spawnBarrier(actor, 1600, 0xfde047);
          this.spawnBurst(actor.x, actor.y - 12, 'vfx_spark', 0xfef08a, 14, 720);
          this.triggerCameraPulse(0.006, 170);
        });
        atStage('gameplay_result', () => {
          const txt =
            event.resultTextVi ??
            (event.outcome === 'elder_survived'
              ? '✨ Già Làng Sống Sót (Đã tiêu hao khiên bảo hộ)'
              : '✨ Hào Quang Bảo Hộ Già Làng');
          this.spawnBanner(actor, txt, '#fef08a', '#713f12', 1850);
        });
        break;
      }

      case 'werewolf_attack':
      case 'werewolf_howl': {
        const isHowl = event.abilityId === 'werewolf_howl';
        atStage('preparation', () => {
          setActorAnim(isHowl ? 'werewolf_howl' : 'role_werewolf_transform', total);
          this.spawnTransformation(actor, 'ww_vfx_wolf_crest', 0xdc2626, 0x4b5563, total - 150);
        });
        atStage('anticipation', () => {
          this.sfx.playRoleAbilitySound('werewolf_howl');
          this.spawnGroundAura(actor, 0xdc2626, 1.5, 900);
        });
        if (!isHowl) {
          atStage('projectile_or_magic', () => {
            this.sfx.playRoleAbilitySound('werewolf_slash');
            this.spawnProjectile(actor, primaryTarget, 'ww_vfx_claw', 320, {
              arcHeight: 24,
              scale: 0.9,
              trailTex: 'vfx_steam',
              trailTint: 0x991b1b,
            });
          });
          atStage('target_impact', () => {
            this.spawnImpactFlash(primaryTarget, 'ww_vfx_claw', 0xef4444, 500);
            this.triggerCameraPulse(0.008, 190);
            this.applyOutcomeReaction(primaryTarget, event.outcome, 'role_target_eliminated');
          });
          atStage('gameplay_result', () => {
            const label =
              event.outcome === 'protected'
                ? '🛡️ Mục Tiêu Được Bảo Vệ!'
                : event.outcome === 'elder_survived'
                  ? '✨ Già Làng Chịu Được Đòn Cắn!'
                  : '🐺 Nạn Nhân Bị Đàn Sói Cắn!';
            this.spawnBanner(primaryTarget, label, '#fecaca', '#7f1d1d', 1650);
          });
        } else {
          atStage('gameplay_result', () => {
            this.spawnBanner(actor, '🌙 Ma Sói Hú Trăng!', '#fca5a5', '#450a0a', 1500);
          });
        }
        break;
      }

      case 'white_wolf_attack': {
        atStage('preparation', () => {
          setActorAnim('role_white_wolf_transform', total);
          this.spawnTransformation(actor, 'ww_vfx_white_wolf_crest', 0xbae6fd, 0xf8fafc, total - 150);
        });
        atStage('anticipation', () => {
          this.sfx.playRoleAbilitySound('werewolf_howl');
          this.spawnGroundAura(actor, 0xe0f2fe, 1.65, 950);
        });
        atStage('projectile_or_magic', () => {
          this.sfx.playRoleAbilitySound('white_wolf_slash');
          this.spawnProjectile(actor, primaryTarget, 'ww_vfx_white_claw', 310, {
            arcHeight: 18,
            scale: 1.0,
            trailTex: 'vfx_spark',
            trailTint: 0xe0f2fe,
          });
        });
        atStage('target_impact', () => {
          this.spawnImpactFlash(primaryTarget, 'ww_vfx_white_claw', 0xe0f2fe, 520);
          this.spawnBurst(primaryTarget.x, primaryTarget.y - 60, 'vfx_spark', 0xf8fafc, 12, 620);
          this.triggerCameraPulse(0.008, 190);
          this.applyOutcomeReaction(primaryTarget, event.outcome, 'role_target_eliminated');
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(primaryTarget, '❄️ Sói Trắng Cắn Đồng Đội (Đêm Chẵn)!', '#e0f2fe', '#0f172a', 1750);
        });
        break;
      }

      case 'lovers_bond': {
        atStage('preparation', () => {
          setActorAnim('role_lovers_bond', total);
          if (primaryTarget !== actor) playTargetReaction(primaryTarget, 'role_lovers_bond', total);
        });
        atStage('projectile_or_magic', () => {
          this.sfx.playRoleAbilitySound('cupid_arrow');
          this.spawnRibbon(actor, primaryTarget, 0xf472b6, 2300, true);
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(actor, '💞 Sợi Dây Cặp Đôi Kết Nối', '#fbcfe8', '#831843', 1600);
        });
        break;
      }

      case 'lovers_heartbreak': {
        atStage('preparation', () => {
          setActorAnim('crying', total);
          this.spawnRibbon(actor, primaryTarget, 0xf43f5e, 950, false);
        });
        atStage('target_impact', () => {
          this.sfx.playRoleAbilitySound('broken_heart');
          const midX = (actor.x + primaryTarget.x) * 0.5;
          const midY = (actor.y + primaryTarget.y) * 0.5 - 78;
          if(this.particles.enabled){
          const broken = this.scene.add.image(midX, midY, 'ww_vfx_broken_heart').setScale(1.25).setDepth(9000);
          this.scene.tweens.add({
            targets: broken,
            y: midY + 26,
            alpha: 0,
            scale: 1.5,
            duration: 1100,
            ease: 'Cubic.easeOut',
            onComplete: () => broken.destroy(),
          });
          }
          playTargetReaction(primaryTarget, 'role_target_eliminated', 2200);
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(primaryTarget, '💔 Chết Theo Nửa Kia', '#fecdd3', '#881337', 1750);
        });
        break;
      }

      case 'tanner_surprised': {
        atStage('preparation', () => {
          setActorAnim('role_tanner_surprised', total);
          this.sfx.playRoleAbilitySound('tanner_surprised');
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(actor, '😲 Ủa, mọi người treo cổ mình thật à?!', '#fde68a', '#581c87', 1600);
        });
        break;
      }

      case 'tanner_win': {
        atStage('preparation', () => {
          setActorAnim('role_tanner_celebrate', total);
          this.sfx.playRoleAbilitySound('tanner_celebrate');
        });
        atStage('character_action', () => {
          const colors = [0xfacc15, 0xc084fc, 0xf472b6, 0x38bdf8, 0x4ade80];
          const count = this.particles.scaleCount(this.reducedMotion ? 8 : 22);
          for (let i = 0; i < count; i++) {
            this.particles.spawn({
              texture: 'vfx_confetti',
              x: actor.x + (Math.random() - 0.5) * 40,
              y: actor.y - 96,
              vx: (Math.random() - 0.5) * 140,
              vy: -90 - Math.random() * 90,
              gravityY: 165,
              angularVelocity: (Math.random() - 0.5) * 10,
              scaleStart: 1.0,
              scaleEnd: 0.6,
              alphaStart: 1,
              alphaEnd: 0,
              tint: colors[i % colors.length],
              lifetimeMs: 1400 + Math.random() * 500,
              depth: actor.y + 80,
            });
          }
        });
        atStage('gameplay_result', () => {
          this.spawnBanner(actor, '🃏 THẰNG NGỐ CHIẾN THẮNG!', '#fef08a', '#581c87', 2300);
        });
        break;
      }

      case 'pied_piper_charm': {
        const charmTargets = targets.length > 0 ? targets : [primaryTarget];
        atStage('preparation', () => {
          setActorAnim('role_pied_piper_flute', total);
        });
        atStage('projectile_or_magic', () => {
          this.sfx.playRoleAbilitySound('flute_melody');
          charmTargets.forEach((t, idx) => {
            for (let n = 0; n < 3; n++) {
              this.scene.time.delayedCall(idx * 220 + n * 160, () => {
                if (!actor.active || !t.active) return;
                this.spawnProjectile(actor, t, 'ww_vfx_music_note', 640, {
                  arcHeight: 36,
                  waveAmp: 18,
                  scale: 0.9,
                  trailTex: 'vfx_spark',
                  trailTint: 0xc084fc,
                });
              });
            }
          });
        });
        atStage('target_impact', () => {
          charmTargets.forEach((t) => {
            this.spawnGroundAura(t, 0xa855f7, 1.35, 1200);
            this.spawnBanner(t, '🎵 Đã Bị Thôi Miên', '#e9d5ff', '#3b0764', 1550);
          });
        });
        break;
      }
    }

    // Stage 8: Return cleanly to idle / campfire pose
    atStage('return_to_idle', () => {
      if (actor.active) {
        actor.lookAtPlayer(null);
      }
    });

    this.sequences.push({
      event,
      actor,
      targets,
      elapsedMs: 0,
      totalDurationMs: total,
      actions,
      onStageChange,
    });
  }

  private applyOutcomeReaction(target: Character, outcome: AbilityOutcome, elimAnim: AnimationName): void {
    if (outcome === 'protected') {
      this.spawnBarrier(target, 950, 0x7dd3fc);
      target.stateMachine.transition('EMOTE', {
        animation: 'role_target_blocked',
        emote: 'role_target_blocked',
        durationMs: 1000,
        force: true,
      });
    } else if (outcome === 'elder_survived') {
      this.spawnGroundAura(target, 0xfacc15, 1.6, 1000);
      target.stateMachine.transition('EMOTE', {
        animation: 'role_elder_staff',
        emote: 'role_elder_staff',
        durationMs: 1400,
        force: true,
      });
    } else if (outcome === 'eliminated') {
      target.stateMachine.transition('EMOTE', {
        animation: elimAnim,
        emote: elimAnim as never,
        durationMs: 2200,
        force: true,
      });
    } else {
      target.stateMachine.transition('EMOTE', {
        animation: 'role_target_hit',
        emote: 'role_target_hit',
        durationMs: 1000,
        force: true,
      });
    }
  }

  private spawnProjectile(
    from: Character,
    to: Character,
    texture: string,
    durationMs: number,
    opts?: {
      arcHeight?: number;
      waveAmp?: number;
      spinSpeed?: number;
      orientToPath?: boolean;
      tint?: number;
      scale?: number;
      trailTex?: string;
      trailTint?: number;
      onArrive?: () => void;
    }
  ): void {
    const physical=texture.startsWith('ww_prop_');
    if (!physical && !this.particles.enabled) {
      if (opts?.onArrive) this.scene.time.delayedCall(durationMs, opts.onArrive);
      return;
    }
    const start = from.getWorldJointPosition('rightHand');
    const end = { x: to.x, y: to.y - 60 };
    const sprite = this.scene.add
      .image(start.x, start.y, texture)
      .setScale(physical?from.getBaseScale()*(texture.includes('potion')?.75:1):opts?.scale ?? 1)
      .setDepth(Math.max(from.y, to.y) + 65);
    if (opts?.tint) sprite.setTint(opts.tint);

    this.projectiles.push({
      physical,
      sprite,
      startX: start.x,
      startY: start.y,
      endX: end.x,
      endY: end.y,
      arcHeight: this.reducedMotion ? (opts?.arcHeight ?? 0) * 0.35 : (opts?.arcHeight ?? 0),
      waveAmp: this.reducedMotion ? 0 : (opts?.waveAmp ?? 0),
      spinSpeed: this.reducedMotion ? 0 : (opts?.spinSpeed ?? 0),
      orientToPath: Boolean(opts?.orientToPath),
      trailTex: opts?.trailTex,
      trailTint: opts?.trailTint,
      trailAccumMs: 0,
      elapsedMs: 0,
      durationMs,
      onArrive: opts?.onArrive,
    });
  }

  private spawnBarrier(target: Character, durationMs: number, tint: number): void {
    if (!this.particles.enabled) return;
    const sprite = this.scene.add
      .image(target.x, target.y - 62, 'ww_vfx_barrier')
      .setTint(tint)
      .setScale(0.35)
      .setAlpha(0)
      .setDepth(target.y + 48);
    this.barriers.push({ sprite, target, elapsedMs: 0, durationMs, tint, pulseSpeed: 0.008 });
  }

  private spawnRibbon(a: Character, b: Character, color: number, durationMs: number, showHearts: boolean): void {
    if (!this.particles.enabled) return;
    const gfx = this.scene.add.graphics().setDepth(Math.max(a.y, b.y) + 52);
    const heartA = showHearts
      ? this.scene.add.image(a.x, a.y - 108, 'vfx_heart').setTint(color).setScale(0.95).setDepth(a.y + 62)
      : undefined;
    const heartB = showHearts
      ? this.scene.add.image(b.x, b.y - 108, 'vfx_heart').setTint(color).setScale(0.95).setDepth(b.y + 62)
      : undefined;
    this.ribbons.push({ gfx, a, b, color, elapsedMs: 0, durationMs, heartA, heartB });
  }

  private spawnTransformation(
    owner: Character,
    crestTex: string,
    tint: number,
    mistTint: number,
    durationMs: number
  ): void {
    if (!this.particles.enabled) return;
    const head = owner.getWorldJointPosition('head');
    const crest = this.scene.add
      .image(head.x, head.y - 14, crestTex)
      .setScale(0.58)
      .setAlpha(0)
      .setDepth(owner.y + 56);
    const aura = this.scene.add
      .image(owner.x, owner.y + 2, 'ww_vfx_aura_ring')
      .setTint(tint)
      .setScale(0.55)
      .setAlpha(0)
      .setDepth(owner.y - 2);
    this.transforms.push({ crest, aura, owner, elapsedMs: 0, durationMs, tint, mistTint, mistAccumMs: 0 });
  }

  private spawnGroundAura(target: Character, tint: number, maxScale: number, durationMs: number): void {
    if (!this.particles.enabled) return;
    const ring = this.scene.add
      .image(target.x, target.y + 2, 'ww_vfx_aura_ring')
      .setTint(tint)
      .setScale(0.35)
      .setAlpha(0.92)
      .setDepth(target.y - 2);
    this.scene.tweens.add({
      targets: ring,
      scale: maxScale,
      alpha: 0,
      duration: durationMs,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  private spawnTargetRing(target: Character, color: number, durationMs: number): void {
    if (!this.particles.enabled) return;
    this.spawnGroundAura(target, color, 1.35, durationMs);
  }

  private spawnImpactFlash(target: Character, texture: string, tint: number, durationMs: number): void {
    if (!this.particles.enabled) return;
    const img = this.scene.add
      .image(target.x, target.y - 58, texture)
      .setTint(tint)
      .setScale(0.75)
      .setDepth(target.y + 72);
    this.scene.tweens.add({
      targets: img,
      scale: 1.35,
      alpha: 0,
      duration: durationMs,
      ease: 'Cubic.easeOut',
      onComplete: () => img.destroy(),
    });
  }

  private spawnBurst(
    x: number,
    y: number,
    texture: string,
    tint: number,
    baseCount: number,
    lifetimeMs: number
  ): void {
    if (!this.particles.enabled) return;
    const count = this.particles.scaleCount(this.reducedMotion ? Math.ceil(baseCount * 0.4) : baseCount);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 34 + Math.random() * 52;
      this.particles.spawn({
        texture,
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 26,
        scaleStart: 0.72,
        scaleEnd: 0.12,
        alphaStart: 0.95,
        alphaEnd: 0,
        tint,
        blendMode: 'add',
        lifetimeMs,
        depth: y + 70,
      });
    }
  }

  private spawnBanner(
    target: Character,
    text: string,
    color: string,
    bgColor: string,
    durationMs: number
  ): void {
    if (!this.particles.enabled) return;
    const container = this.scene.add.container(target.x, target.y - 148).setDepth(9200);
    const label = this.scene.add
      .text(0, 0, text, {
        ...MAP_TEXT,
        fontSize: '12px',
        fontStyle: 'bold',
        color,
        backgroundColor: bgColor,
        padding: { x: 8, y: 4 },
      })
      .setOrigin(0.5);
    container.add(label);
    this.banners.push({ container, target, offsetY: -148, elapsedMs: 0, durationMs });
  }

  private triggerCameraPulse(intensity: number, durationMs: number): void {
    if (!this.particles.enabled) return;
    if (this.reducedMotion || this.quality === 'LOW') return;
    this.scene.cameras.main.shake(durationMs, intensity);
  }

  public update(deltaMs: number): void {
    if (!this.particles.enabled) {
      this.clearVisualEffects(true);
      this.lightingAlpha = 0;
    }
    // 1. Smooth Daylight / Nighttime environment transition
    const lightingTarget = this.particles.enabled ? this.targetLightingAlpha : 0;
    this.lightingAlpha += (lightingTarget - this.lightingAlpha) * Math.min(1, deltaMs / 320);
    this.lightingRect.setAlpha(this.lightingAlpha);
    if (this.lightingAlpha > 0.02) {
      const flicker = this.reducedMotion ? 0 : Math.sin(this.scene.time.now * 0.008) * 0.025;
      this.moonlightGlow.setAlpha(this.lightingAlpha * 0.36 + flicker);
    } else {
      this.moonlightGlow.setAlpha(0);
    }

    // 2. Advance active 8-stage sequences
    for (let i = this.sequences.length - 1; i >= 0; i--) {
      const seq = this.sequences[i];
      seq.elapsedMs += deltaMs;
      for (const act of seq.actions) {
        if (!act.fired && seq.elapsedMs >= act.delayMs) {
          act.fired = true;
          seq.onStageChange?.(act.stage, seq.event);
          if (seq.actor.active) act.run();
        }
      }
      if (seq.elapsedMs >= seq.totalDurationMs + 120) {
        this.sequences.splice(i, 1);
      }
    }

    // Hands and equipment are drawn together inside the character.
    // 4. Update projectiles along curved / wavy trajectories
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.elapsedMs += deltaMs;
      const u = Math.min(1, pr.elapsedMs / pr.durationMs);
      const easeU = u;
      const baseX = pr.startX + (pr.endX - pr.startX) * easeU;
      const baseY = pr.startY + (pr.endY - pr.startY) * easeU - Math.sin(easeU * Math.PI) * pr.arcHeight;
      const wave = pr.waveAmp > 0 ? Math.sin(easeU * Math.PI * 3) * pr.waveAmp : 0;
      const prevX = pr.sprite.x;
      const prevY = pr.sprite.y;
      const nx = baseX;
      const ny = baseY + wave;
      pr.sprite.setPosition(nx, ny);

      if (pr.orientToPath && pr.elapsedMs > 12) {
        pr.sprite.setRotation(Math.atan2(ny - prevY, nx - prevX));
      } else if (pr.spinSpeed !== 0) {
        pr.sprite.rotation += (pr.spinSpeed * deltaMs) / 1000;
      }

      if (this.particles.enabled && pr.trailTex && this.quality !== 'LOW') {
        pr.trailAccumMs += deltaMs;
        const step = this.quality === 'HIGH' ? 42 : 78;
        if (pr.trailAccumMs >= step) {
          pr.trailAccumMs = 0;
          this.particles.spawn({
            texture: pr.trailTex,
            x: nx,
            y: ny,
            scaleStart: 0.48,
            scaleEnd: 0.08,
            alphaStart: 0.85,
            alphaEnd: 0,
            tint: pr.trailTint,
            blendMode: 'add',
            lifetimeMs: 320,
            depth: pr.sprite.depth - 1,
          });
        }
      }

      if (u >= 1) {
        pr.onArrive?.();
        pr.sprite.destroy();
        this.projectiles.splice(i, 1);
      }
    }

    // 5. Update magical shield barriers
    for (let i = this.barriers.length - 1; i >= 0; i--) {
      const b = this.barriers[i];
      b.elapsedMs += deltaMs;
      if (b.elapsedMs >= b.durationMs || !b.target.active) {
        b.sprite.destroy();
        this.barriers.splice(i, 1);
        continue;
      }
      const inA = Math.min(1, b.elapsedMs / 240);
      const outA = b.elapsedMs > b.durationMs - 340 ? (b.durationMs - b.elapsedMs) / 340 : 1;
      const pulse = this.reducedMotion ? 0 : Math.sin(b.elapsedMs * b.pulseSpeed) * 0.04;
      b.sprite.setPosition(b.target.x, b.target.y - 60);
      b.sprite.setScale(0.88 * inA + pulse);
      b.sprite.setAlpha(Math.max(0, inA * outA * 0.82));
      b.sprite.setDepth(b.target.y + 48);
    }

    // 6. Update Lovers Bézier ribbons
    for (let i = this.ribbons.length - 1; i >= 0; i--) {
      const r = this.ribbons[i];
      r.elapsedMs += deltaMs;
      if (r.elapsedMs >= r.durationMs || !r.a.active || !r.b.active) {
        r.gfx.destroy();
        r.heartA?.destroy();
        r.heartB?.destroy();
        this.ribbons.splice(i, 1);
        continue;
      }
      const alpha =
        Math.min(1, r.elapsedMs / 260) *
        (r.elapsedMs > r.durationMs - 360 ? (r.durationMs - r.elapsedMs) / 360 : 1);
      const ax = r.a.x;
      const ay = r.a.y - 68;
      const bx = r.b.x;
      const by = r.b.y - 68;
      const wave = this.reducedMotion ? 0 : Math.sin(r.elapsedMs * 0.007) * 14;
      const cx = (ax + bx) * 0.5;
      const cy = Math.min(ay, by) - 42 + wave;

      r.gfx.clear();
      r.gfx.lineStyle(5, r.color, alpha * 0.35);
      const curve = new Phaser.Curves.QuadraticBezier(
        new Phaser.Math.Vector2(ax, ay),
        new Phaser.Math.Vector2(cx, cy),
        new Phaser.Math.Vector2(bx, by)
      );
      curve.draw(r.gfx, 24);
      r.gfx.lineStyle(2.2, 0xfdf2f8, alpha * 0.88);
      curve.draw(r.gfx, 24);

      const hBob = Math.sin(r.elapsedMs * 0.009) * 4;
      r.heartA?.setPosition(r.a.x, r.a.y - 110 + hBob).setAlpha(alpha);
      r.heartB?.setPosition(r.b.x, r.b.y - 110 - hBob).setAlpha(alpha);
    }

    // 7. Update Werewolf & White Wolf transformation overlays
    for (let i = this.transforms.length - 1; i >= 0; i--) {
      const tr = this.transforms[i];
      tr.elapsedMs += deltaMs;
      if (tr.elapsedMs >= tr.durationMs || !tr.owner.active) {
        tr.crest.destroy();
        tr.aura.destroy();
        this.transforms.splice(i, 1);
        continue;
      }
      const alpha =
        Math.min(1, tr.elapsedMs / 280) *
        (tr.elapsedMs > tr.durationMs - 340 ? (tr.durationMs - tr.elapsedMs) / 340 : 1);
      const head = tr.owner.getWorldJointPosition('head');
      tr.crest.setPosition(head.x, head.y - 12).setAlpha(alpha).setDepth(tr.owner.y + 56);
      tr.aura.setPosition(tr.owner.x, tr.owner.y + 2).setAlpha(alpha * 0.72).setDepth(tr.owner.y - 2);

      if (this.quality !== 'LOW' && !this.reducedMotion) {
        tr.mistAccumMs += deltaMs;
        if (tr.mistAccumMs >= 110) {
          tr.mistAccumMs = 0;
          this.particles.spawn({
            texture: 'vfx_steam',
            x: tr.owner.x + (Math.random() - 0.5) * 34,
            y: tr.owner.y - 14 - Math.random() * 48,
            vy: -24,
            scaleStart: 0.55,
            scaleEnd: 0.95,
            alphaStart: 0.45 * alpha,
            alphaEnd: 0,
            tint: tr.mistTint,
            lifetimeMs: 520,
            depth: tr.owner.y + 12,
          });
        }
      }
    }

    // 9. Update floating readable result/voting banners
    for (let i = this.banners.length - 1; i >= 0; i--) {
      const b = this.banners[i];
      b.elapsedMs += deltaMs;
      if (b.elapsedMs >= b.durationMs || !b.target.active) {
        b.container.destroy();
        this.banners.splice(i, 1);
        continue;
      }
      const pop = Math.min(1, b.elapsedMs / 180);
      const fade = b.elapsedMs > b.durationMs - 300 ? (b.durationMs - b.elapsedMs) / 300 : 1;
      b.container.setPosition(b.target.x, b.target.y + b.offsetY - (1 - pop) * 8);
      b.container.setAlpha(Math.max(0, fade));
    }
  }

  public clearAll(): void {
    this.sequences = [];
    this.clearVisualEffects();
  }

  private clearVisualEffects(keepPhysical=false): void {
    this.projectiles=this.projectiles.filter(pr=>{
      if(keepPhysical&&pr.physical)return true;
      pr.sprite.destroy();return false;
    });
    for (const b of this.barriers) b.sprite.destroy();
    this.barriers = [];
    for (const r of this.ribbons) {
      r.gfx.destroy();
      r.heartA?.destroy();
      r.heartB?.destroy();
    }
    this.ribbons = [];
    for (const tr of this.transforms) {
      tr.crest.destroy();
      tr.aura.destroy();
    }
    this.transforms = [];
    for (const bn of this.banners) bn.container.destroy();
    this.banners = [];
  }
}

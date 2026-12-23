import Phaser from 'phaser';
import { SoundFXManager } from '@/audio/SoundFXManager';
import { Character } from '@/characters/Character';
import { getCharacterDefinition } from '@/characters/CharacterRegistry';
import { UNIVERSAL_MODE_ONLY } from '@/characters/UniversalAnimationLibrary';
import { EmoteName } from '@/multiplayer/PlayerState';
import { ParticleManager, VFXQuality } from './ParticleManager';
import { PropManager } from './PropManager';
import { BlazeEffect } from './signatures/BlazeEffect';
import { CR7Signature } from './signatures/CR7Signature';
import { DefaultFemaleEffect, DefaultMaleEffect } from './signatures/DefaultSignatureEffects';
import { FootballFreestyleEffect, FootballShotEffect } from './signatures/FootballActionEffects';
import { FrostEffect } from './signatures/FrostEffect';
import { M10Signature } from './signatures/M10Signature';
import { NerdyEffect } from './signatures/NerdyEffect';
import { NeymarSignature } from './signatures/NeymarSignature';
import { NovaEffect } from './signatures/NovaEffect';
import { ISignatureEffect } from './signatures/SignatureEffectBase';
import { StreamerEffect } from './signatures/StreamerEffect';
import { WonyEffect } from './signatures/WonyEffect';
import { YunaEffect } from './signatures/YunaEffect';

export type VFXType =
  | 'walking_dust'
  | 'running_dust'
  | 'jump_takeoff'
  | 'landing_dust'
  | 'spawn_particles'
  | 'selection_ring'
  | 'speaking_indicator'
  | 'floating_hearts'
  | 'celebration_confetti'
  | 'angry_steam'
  | 'crying_tears'
  | 'surprise_symbol'
  | 'thinking_bubble'
  | 'sleeping_particles'
  | 'dancing_notes'
  | 'interaction_highlight'
  | 'chat_bubble';

interface ActiveChatBubble {
  container: Phaser.GameObjects.Container;
  target: Character;
  elapsedMs: number;
  lifetimeMs: number;
}

/**
 * Reusable VFX library implementing all 18 core effects + 7 character signature themes,
 * quality settings (LOW/MEDIUM/HIGH), and character-following tracking.
 */
export class VFXManager {
  private scene: Phaser.Scene;
  public readonly particles: ParticleManager;
  public readonly props: PropManager;
  public readonly sfx: SoundFXManager;
  public vfxEnabled = false;
  private activeSignatureEffects: ISignatureEffect[] = [];
  private chatBubbles: ActiveChatBubble[] = [];
  private ambientTimers = new WeakMap<Character, number>();
  private characterTimers = new WeakMap<Character, Phaser.Time.TimerEvent[]>();

  private interactRing: Phaser.GameObjects.Ellipse;
  private interactPrompt: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.particles = new ParticleManager(scene, 520);
    this.props = new PropManager(scene);
    this.sfx = new SoundFXManager();

    this.interactRing = scene.add.ellipse(0, 0, 56, 26, 0xfbbf24, 0.22);
    this.interactRing.setStrokeStyle(2.5, 0xfbbf24, 0.95);
    this.interactRing.setVisible(false);
    this.interactRing.setDepth(50);

    this.interactPrompt = scene.add
      .text(0, 0, 'Press E to Sit', {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#fef3c7',
        backgroundColor: 'rgba(15, 23, 42, 0.85)',
        padding: { x: 7, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setDepth(9999)
      .setVisible(false);
  }

  public setQuality(quality: VFXQuality): void {
    this.particles.setQuality(quality);
  }

  public getQuality(): VFXQuality {
    return this.particles.getQuality();
  }

  /**
   * Schedule a delayed VFX step tied to a specific character so switching characters
   * or removing a bot cancels it cleanly with zero leftover effects or timer leaks.
   */
  private scheduleForChar(char: Character, delayMs: number, fn: () => void): void {
    const list = this.characterTimers.get(char) ?? [];
    const ev = this.scene.time.delayedCall(delayMs, () => {
      const cur = this.characterTimers.get(char);
      if (cur) {
        const idx = cur.indexOf(ev);
        if (idx >= 0) cur.splice(idx, 1);
      }
      if (char.active && this.vfxEnabled) fn();
    });
    list.push(ev);
    this.characterTimers.set(char, list);
  }

  /**
   * Immediately cleans up all pooled particles, chat bubbles, and pending timers
   * belonging to a character (called on character switch or destruction).
   */
  public setVFXEnabled(enabled: boolean): void {
    this.vfxEnabled = enabled;
    this.particles.enabled = enabled;
    if (!enabled) {
      this.props.clearAll();
      this.setInteractionHighlight(false);
      for (const bubble of this.chatBubbles) bubble.container.destroy();
      this.chatBubbles = [];
      this.particles.clearAll();
      for (const eff of this.activeSignatureEffects) eff.destroy();
      this.activeSignatureEffects = [];
    }
  }

  public clearCharacterEffects(char: Character): void {
    this.particles.clearForTarget(char);
    this.props.clearForTarget(char);
    for (let i = this.activeSignatureEffects.length - 1; i >= 0; i--) {
      if (this.activeSignatureEffects[i].target === char) {
        this.activeSignatureEffects[i].destroy();
        this.activeSignatureEffects.splice(i, 1);
      }
    }
    const timers = this.characterTimers.get(char);
    if (timers) {
      for (const t of timers) {
        t.remove(false);
      }
      timers.length = 0;
    }
    this.ambientTimers.set(char, 0);
    for (let i = this.chatBubbles.length - 1; i >= 0; i--) {
      if (this.chatBubbles[i].target === char) {
        this.chatBubbles[i].container.destroy();
        this.chatBubbles.splice(i, 1);
      }
    }
  }

  public update(deltaMs: number): void {
    this.particles.update(deltaMs);
    this.props.update(deltaMs);

    // Update all active custom signature effect modules
    for (let i = this.activeSignatureEffects.length - 1; i >= 0; i--) {
      const alive = this.activeSignatureEffects[i].update(deltaMs);
      if (!alive) {
        this.activeSignatureEffects.splice(i, 1);
      }
    }

    if (this.interactRing.visible) {
      const pulse = 1 + Math.sin(this.scene.time.now * 0.008) * 0.08;
      this.interactRing.setScale(pulse, pulse);
    }

    for (let i = this.chatBubbles.length - 1; i >= 0; i--) {
      const b = this.chatBubbles[i];
      b.elapsedMs += deltaMs;
      if (b.elapsedMs >= b.lifetimeMs || !b.target.active) {
        b.container.destroy();
        this.chatBubbles.splice(i, 1);
        continue;
      }

      const popT = Math.min(1, b.elapsedMs / 180);
      const fadeT = b.elapsedMs > b.lifetimeMs - 400 ? (b.lifetimeMs - b.elapsedMs) / 400 : 1;
      const scale = 0.65 + 0.35 * (1 - Math.pow(1 - popT, 3));
      b.container.setScale(scale);
      b.container.setAlpha(Math.max(0, fadeT));
      b.container.setPosition(b.target.x, b.target.y - 156 - b.target.jumpZ * 0.56);
    }
  }

  /**
   * Subtle cosmetic ambient idle VFX per character (automatically throttled & respects quality tier).
   */
  public updateCharacterAmbient(char: Character, deltaMs: number): void {
    if (!this.vfxEnabled || UNIVERSAL_MODE_ONLY) return;
    const quality = this.particles.getQuality();
    if (quality === 'LOW') return;

    const def = getCharacterDefinition(char.characterId);
    if (def.idleEffect === 'none') return;

    const interval = quality === 'HIGH' ? 420 : 760;
    const prev = (this.ambientTimers.get(char) ?? Math.random() * interval) + deltaMs;
    if (prev < interval) {
      this.ambientTimers.set(char, prev);
      return;
    }
    this.ambientTimers.set(char, 0);

    switch (def.idleEffect) {
      case 'blaze_aura':
        this.particles.spawn({
          texture: 'vfx_spark',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: (Math.random() - 0.5) * 38,
          offsetY: -12 - Math.random() * 55,
          vy: -36 - Math.random() * 24,
          scaleStart: 0.45,
          scaleEnd: 0.1,
          alphaStart: 0.78,
          alphaEnd: 0,
          tint: 0xf97316,
          tintEnd: 0xfef08a,
          blendMode: 'add',
          lifetimeMs: 650,
          depthOffset: 10,
        });
        break;

      case 'streamer_glow':
        this.particles.spawn({
          texture: 'vfx_pixel',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: (Math.random() - 0.5) * 34,
          offsetY: -86 - Math.random() * 18,
          vy: -22,
          scaleStart: 0.5,
          scaleEnd: 0.15,
          alphaStart: 0.85,
          alphaEnd: 0,
          tint: Math.random() > 0.5 ? 0x22d3ee : 0xa855f7,
          blendMode: 'add',
          lifetimeMs: 700,
          depthOffset: 40,
        });
        break;

      case 'nerdy_marks':
        if (Math.random() < 0.45) {
          this.particles.spawn({
            texture: Math.random() > 0.4 ? 'vfx_star' : 'vfx_question',
            x: char.x,
            y: char.y,
            followTarget: char,
            offsetX: (Math.random() - 0.5) * 38,
            offsetY: -98,
            vy: -20,
            scaleStart: 0.45,
            scaleEnd: 0.2,
            alphaStart: 0.85,
            alphaEnd: 0,
            tint: 0xfbbf24,
            lifetimeMs: 850,
            depthOffset: 45,
          });
        }
        break;

      case 'frost_runes':
        this.particles.spawn({
          texture: 'vfx_spark',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetY: -45,
          orbitRadiusX: 30,
          orbitRadiusY: 14,
          orbitStartAngle: Math.random() * Math.PI * 2,
          orbitSpeed: 2.6,
          scaleStart: 0.55,
          scaleEnd: 0.15,
          alphaStart: 0.85,
          alphaEnd: 0,
          tint: 0x60a5fa,
          tintEnd: 0xc084fc,
          blendMode: 'add',
          lifetimeMs: 950,
          depthOffset: 20,
        });
        break;

      case 'yuna_petals':
        this.particles.spawn({
          texture: 'vfx_petal',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: (Math.random() - 0.5) * 44,
          offsetY: -95,
          vx: (Math.random() - 0.5) * 16,
          vy: 20 + Math.random() * 14,
          swayAmp: 8,
          swayFreq: 1.5,
          angularVelocity: 1.8,
          scaleStart: 0.55,
          scaleEnd: 0.3,
          alphaStart: 0.85,
          alphaEnd: 0,
          tint: Math.random() > 0.35 ? 0xfbcfe8 : 0xfde68a,
          lifetimeMs: 1150,
          depthOffset: 30,
        });
        break;

      case 'wony_hearts':
        this.particles.spawn({
          texture: Math.random() > 0.45 ? 'vfx_heart' : 'vfx_star',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: (Math.random() - 0.5) * 40,
          offsetY: -78,
          vy: -28,
          swayAmp: 5,
          swayFreq: 1.8,
          scaleStart: 0.42,
          scaleEnd: 0.15,
          alphaStart: 0.85,
          alphaEnd: 0,
          tint: Math.random() > 0.5 ? 0xf472b6 : 0xe879f9,
          blendMode: 'add',
          lifetimeMs: 900,
          depthOffset: 35,
        });
        break;

      case 'nova_holo':
        this.particles.spawn({
          texture: 'vfx_cyber',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: (Math.random() - 0.5) * 38,
          offsetY: -22 - Math.random() * 68,
          vy: -18,
          scaleStart: 0.48,
          scaleEnd: 0.2,
          alphaStart: 0.85,
          alphaEnd: 0,
          tint: Math.random() > 0.5 ? 0x22d3ee : 0xc084fc,
          blendMode: 'add',
          lifetimeMs: 650,
          depthOffset: 30,
        });
        break;

      case 'cr7_gold':
        this.particles.spawn({
          texture: 'vfx_spark',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: (Math.random() - 0.5) * 38,
          offsetY: -18 - Math.random() * 64,
          vy: -30,
          scaleStart: 0.45,
          scaleEnd: 0.1,
          alphaStart: 0.85,
          alphaEnd: 0,
          tint: Math.random() > 0.4 ? 0xfacc15 : 0xdc2626,
          blendMode: 'add',
          lifetimeMs: 680,
          depthOffset: 25,
        });
        break;

      case 'm10_stars':
        this.particles.spawn({
          texture: 'vfx_star',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: (Math.random() - 0.5) * 40,
          offsetY: -80 - Math.random() * 20,
          vy: -22,
          scaleStart: 0.4,
          scaleEnd: 0.1,
          alphaStart: 0.85,
          alphaEnd: 0,
          tint: Math.random() > 0.45 ? 0x38bdf8 : 0xfacc15,
          blendMode: 'add',
          lifetimeMs: 800,
          depthOffset: 35,
        });
        break;

      case 'neymar_notes':
        this.particles.spawn({
          texture: Math.random() > 0.5 ? 'vfx_note' : 'vfx_spark',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: (Math.random() - 0.5) * 40,
          offsetY: -78,
          vy: -28,
          swayAmp: 6,
          swayFreq: 1.8,
          scaleStart: 0.45,
          scaleEnd: 0.12,
          alphaStart: 0.85,
          alphaEnd: 0,
          tint: Math.random() > 0.5 ? 0xfacc15 : 0x22c55e,
          lifetimeMs: 850,
          depthOffset: 35,
        });
        break;
    }
  }

  /**
   * Character-specific movement / running trail VFX.
   */
  public playCharacterFootstep(char: Character, isRunning: boolean): void {
    if (!this.vfxEnabled) return;
    if (UNIVERSAL_MODE_ONLY) {
      if (isRunning) this.playRunningDust(char.x, char.y);
      else this.playWalkingDust(char.x, char.y);
      return;
    }
    const def = getCharacterDefinition(char.characterId);
    if (def.movementEffect === 'default_dust') {
      if (isRunning) this.playRunningDust(char.x, char.y);
      else this.playWalkingDust(char.x, char.y);
      return;
    }

    const count = this.particles.scaleCount(isRunning ? 4 : 2);
    const texMap: Record<string, string> = {
      orange_trail: 'vfx_spark',
      pixel_trail: 'vfx_pixel',
      star_trail: 'vfx_star',
      frost_trail: 'vfx_spark',
      petal_trail: 'vfx_petal',
      idol_trail: 'vfx_star',
      cyber_trail: 'vfx_cyber',
      cr7_trail: 'vfx_spark',
      m10_trail: 'vfx_star',
      neymar_trail: 'vfx_note',
    };
    const tex = texMap[def.movementEffect] ?? 'vfx_dust';

    for (let i = 0; i < count; i++) {
      this.particles.spawn({
        texture: tex,
        x: char.x + (Math.random() - 0.5) * 20,
        y: char.y - (isRunning ? 10 : 4) + (Math.random() - 0.5) * 8,
        vx: (Math.random() - 0.5) * (isRunning ? 45 : 22),
        vy: -16 - Math.random() * (isRunning ? 26 : 14),
        scaleStart: isRunning ? 0.65 : 0.45,
        scaleEnd: 0.1,
        alphaStart: 0.85,
        alphaEnd: 0,
        tint: i % 2 === 0 ? def.primaryVfxColor : def.secondaryVfxColor,
        blendMode: def.movementEffect === 'petal_trail' ? 'normal' : 'add',
        lifetimeMs: isRunning ? 440 : 340,
        depth: char.y - 1,
      });
    }
  }

  /**
   * Character-specific spawn effect.
   */
  public playCharacterSpawn(char: Character): void {
    if (!this.vfxEnabled) return;
    if (UNIVERSAL_MODE_ONLY) {
      this.playSpawnParticles(char.x, char.y);
      return;
    }
    const def = getCharacterDefinition(char.characterId);
    if (def.spawnEffect === 'default') {
      this.playSpawnParticles(char.x, char.y);
      return;
    }

    // Expanding themed ground ring
    this.particles.spawn({
      texture: def.spawnEffect === 'frost_burst' ? 'vfx_rune' : 'vfx_ring',
      x: char.x,
      y: char.y,
      followTarget: char,
      offsetY: 0,
      scaleStart: 0.3,
      scaleEnd: 1.9,
      alphaStart: 0.95,
      alphaEnd: 0,
      tint: def.primaryVfxColor,
      blendMode: 'add',
      lifetimeMs: 560,
      depthOffset: -2,
    });

    const tex =
      def.spawnEffect === 'pixel_pop' || def.spawnEffect === 'pixel_dissolve'
        ? 'vfx_pixel'
        : def.spawnEffect === 'petal_bloom'
          ? 'vfx_petal'
          : def.spawnEffect === 'idol_stage'
            ? 'vfx_star'
            : 'vfx_spark';

    const count = this.particles.scaleCount(16);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      this.particles.spawn({
        texture: tex,
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetX: Math.cos(a) * 16,
        offsetY: -36 + Math.sin(a) * 16,
        vx: Math.cos(a) * (48 + Math.random() * 44),
        vy: -55 - Math.random() * 65,
        gravityY: 95,
        scaleStart: 0.85,
        scaleEnd: 0.1,
        alphaStart: 1,
        alphaEnd: 0,
        tint: i % 2 === 0 ? def.primaryVfxColor : def.secondaryVfxColor,
        blendMode: 'add',
        lifetimeMs: 650 + Math.random() * 240,
        depthOffset: 35,
      });
    }
  }

  /**
   * Landing effect (with Blaze's signature golden energy ring).
   */
  public playCharacterLanding(char: Character): void {
    if (!this.vfxEnabled) return;
    this.playLandingDust(char.x, char.y);
    if (!UNIVERSAL_MODE_ONLY && char.characterId === 'blaze') {
      this.particles.spawn({
        texture: 'vfx_ring',
        x: char.x,
        y: char.y + 2,
        scaleStart: 0.4,
        scaleEnd: 2.1,
        alphaStart: 0.95,
        alphaEnd: 0,
        tint: 0xf97316,
        tintEnd: 0xfacc15,
        blendMode: 'add',
        lifetimeMs: 420,
        depth: char.y + 2,
      });
    }
  }

  // =========================================================================
  // 7 SIGNATURE CHARACTER EMOTE CHOREOGRAPHIES (follow character cleanly!)
  // =========================================================================

  public playEnergyChargeVFX(char: Character): void {
    // Stage 1 (0–900ms): Golden particles gather inward toward body
    const gatherCount = this.particles.scaleCount(16);
    for (let i = 0; i < gatherCount; i++) {
      const a = (i / gatherCount) * Math.PI * 2;
      const dist = 58 + Math.random() * 20;
      this.particles.spawn({
        texture: 'vfx_spark',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetX: Math.cos(a) * dist,
        offsetY: -48 + Math.sin(a) * 32,
        vx: -Math.cos(a) * 65,
        vy: -Math.sin(a) * 35,
        scaleStart: 0.75,
        scaleEnd: 0.25,
        alphaStart: 0.95,
        alphaEnd: 0.1,
        tint: 0xfacc15,
        tintEnd: 0xf97316,
        blendMode: 'add',
        lifetimeMs: 880,
        depthOffset: 25,
      });
    }

    // Stage 2 (500ms): Golden-orange rising wind aura
    this.scheduleForChar(char, 450, () => {
      this.particles.spawn({
        texture: 'vfx_glow',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetY: -50,
        scaleStart: 0.7,
        scaleEnd: 2.1,
        alphaStart: 0.8,
        alphaEnd: 0,
        tint: 0xf97316,
        tintEnd: 0xfef08a,
        blendMode: 'add',
        lifetimeMs: 1350,
        depthOffset: -5,
      });
      const windCount = this.particles.scaleCount(12);
      for (let i = 0; i < windCount; i++) {
        this.particles.spawn({
          texture: 'vfx_spark',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetY: -18 - i * 4,
          orbitRadiusX: 34,
          orbitRadiusY: 14,
          orbitStartAngle: (i / windCount) * Math.PI * 2,
          orbitSpeed: 7.5,
          vy: -42,
          scaleStart: 0.75,
          scaleEnd: 0.15,
          alphaStart: 0.95,
          alphaEnd: 0,
          tint: 0xfacc15,
          blendMode: 'add',
          lifetimeMs: 1100,
          depthOffset: 20,
        });
      }
    });

    // Stage 3 (1450ms): Expanding circular shockwave!
    this.scheduleForChar(char, 1450, () => {
      this.particles.spawn({
        texture: 'vfx_ring',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetY: 0,
        scaleStart: 0.4,
        scaleEnd: 2.8,
        alphaStart: 1,
        alphaEnd: 0,
        tint: 0xfacc15,
        tintEnd: 0xf97316,
        blendMode: 'add',
        lifetimeMs: 650,
        depthOffset: 5,
      });
    });
  }

  public playStreamerHypeVFX(char: Character): void {
    // Headphone cyan glow
    this.particles.spawn({
      texture: 'vfx_glow',
      x: char.x,
      y: char.y,
      followTarget: char,
      offsetY: -86,
      scaleStart: 0.6,
      scaleEnd: 1.5,
      alphaStart: 0.85,
      alphaEnd: 0,
      tint: 0x06b6d4,
      tintEnd: 0xa855f7,
      blendMode: 'add',
      lifetimeMs: 1200,
      depthOffset: 40,
    });

    // Chat bubble & gaming pixels
    this.showChatBubble(char, 'GG! LET’S GOOO! 🎮🔥', 2100);
    const pixCount = this.particles.scaleCount(14);
    for (let i = 0; i < pixCount; i++) {
      this.particles.spawn({
        texture: 'vfx_pixel',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetX: (Math.random() - 0.5) * 56,
        offsetY: -78 - Math.random() * 25,
        vx: (Math.random() - 0.5) * 40,
        vy: -55 - Math.random() * 40,
        scaleStart: 0.75,
        scaleEnd: 0.2,
        alphaStart: 1,
        alphaEnd: 0,
        tint: i % 2 === 0 ? 0x22d3ee : 0xc084fc,
        blendMode: 'add',
        lifetimeMs: 1000 + Math.random() * 400,
        depthOffset: 55,
      });
    }

    // Celebration confetti at peak
    this.scheduleForChar(char, 950, () => {
      this.playCelebrationConfetti(char.x, char.y);
    });
  }

  public playBrilliantIdeaVFX(char: Character): void {
    // Stage 1: Floating question mark
    this.particles.spawn({
      texture: 'vfx_question',
      x: char.x,
      y: char.y,
      followTarget: char,
      offsetX: 24,
      offsetY: -124,
      vy: -12,
      scaleStart: 0.55,
      scaleEnd: 1.0,
      alphaStart: 1,
      alphaEnd: 0,
      lifetimeMs: 650,
      depthOffset: 100,
    });

    // Stage 2 (650ms): Glasses shine flash
    this.scheduleForChar(char, 620, () => {
      this.particles.spawn({
        texture: 'vfx_spark',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetX: 8,
        offsetY: -88,
        scaleStart: 0.3,
        scaleEnd: 1.3,
        alphaStart: 1,
        alphaEnd: 0,
        tint: 0xffffff,
        blendMode: 'add',
        lifetimeMs: 360,
        depthOffset: 110,
      });
    });

    // Stage 3 (850ms): Glowing lightbulb + expanding stars!
    this.scheduleForChar(char, 820, () => {
      this.particles.spawn({
        texture: 'vfx_bulb',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetY: -136,
        vy: -10,
        scaleStart: 0.45,
        scaleEnd: 1.15,
        alphaStart: 1,
        alphaEnd: 0,
        lifetimeMs: 1150,
        depthOffset: 120,
      });
      const stars = this.particles.scaleCount(10);
      for (let i = 0; i < stars; i++) {
        const a = (i / stars) * Math.PI * 2;
        this.particles.spawn({
          texture: 'vfx_star',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetY: -128,
          vx: Math.cos(a) * 58,
          vy: Math.sin(a) * 44,
          scaleStart: 0.7,
          scaleEnd: 0.15,
          alphaStart: 1,
          alphaEnd: 0,
          tint: i % 2 === 0 ? 0xfbbf24 : 0x38bdf8,
          blendMode: 'add',
          lifetimeMs: 850,
          depthOffset: 115,
        });
      }
    });
  }

  public playArcaneOrbVFX(char: Character): void {
    // Circular magical rune on ground
    this.particles.spawn({
      texture: 'vfx_rune',
      x: char.x,
      y: char.y,
      followTarget: char,
      offsetY: 2,
      scaleStart: 0.5,
      scaleEnd: 1.75,
      alphaStart: 0.9,
      alphaEnd: 0,
      angularVelocity: 1.8,
      tint: 0x60a5fa,
      tintEnd: 0xa78bfa,
      blendMode: 'add',
      lifetimeMs: 2500,
      depthOffset: -4,
    });

    // Stage 1: Blue-purple particles gather above hand
    const gather = this.particles.scaleCount(14);
    for (let i = 0; i < gather; i++) {
      const a = (i / gather) * Math.PI * 2;
      this.particles.spawn({
        texture: 'vfx_spark',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetX: 22 + Math.cos(a) * 44,
        offsetY: -96 + Math.sin(a) * 32,
        vx: -Math.cos(a) * 52,
        vy: -Math.sin(a) * 38,
        scaleStart: 0.65,
        scaleEnd: 0.2,
        alphaStart: 0.95,
        alphaEnd: 0,
        tint: 0x60a5fa,
        tintEnd: 0xc084fc,
        blendMode: 'add',
        lifetimeMs: 850,
        depthOffset: 70,
      });
    }

    // Stage 2 (650ms): Glowing Arcane Orb forms + orbiting particles
    this.scheduleForChar(char, 650, () => {
      this.particles.spawn({
        texture: 'vfx_orb',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetX: 22,
        offsetY: -98,
        scaleStart: 0.35,
        scaleEnd: 1.15,
        alphaStart: 0.98,
        alphaEnd: 0.15,
        tint: 0x93c5fd,
        tintEnd: 0xc084fc,
        blendMode: 'add',
        lifetimeMs: 1750,
        depthOffset: 85,
      });

      const orbiters = this.particles.scaleCount(8);
      for (let i = 0; i < orbiters; i++) {
        this.particles.spawn({
          texture: 'vfx_spark',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: 22,
          offsetY: -98,
          orbitRadiusX: 24,
          orbitRadiusY: 16,
          orbitStartAngle: (i / orbiters) * Math.PI * 2,
          orbitSpeed: 5.5,
          scaleStart: 0.65,
          scaleEnd: 0.2,
          alphaStart: 1,
          alphaEnd: 0,
          tint: i % 2 === 0 ? 0x60a5fa : 0xe879f9,
          blendMode: 'add',
          lifetimeMs: 1750,
          depthOffset: 90,
        });
      }
    });

    // Stage 3 (2350ms): Orb dissolves into sparkles
    this.scheduleForChar(char, 2350, () => {
      const burst = this.particles.scaleCount(12);
      for (let i = 0; i < burst; i++) {
        const a = (i / burst) * Math.PI * 2;
        this.particles.spawn({
          texture: 'vfx_spark',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: 22,
          offsetY: -98,
          vx: Math.cos(a) * 65,
          vy: Math.sin(a) * 55,
          scaleStart: 0.75,
          scaleEnd: 0.1,
          alphaStart: 1,
          alphaEnd: 0,
          tint: 0xbfdbfe,
          blendMode: 'add',
          lifetimeMs: 650,
          depthOffset: 95,
        });
      }
    });
  }

  public playFlowerDanceVFX(char: Character): void {
    // Circling flower petals around Yuna
    const petals = this.particles.scaleCount(18);
    for (let i = 0; i < petals; i++) {
      this.particles.spawn({
        texture: 'vfx_petal',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetY: -24 - (i % 6) * 14,
        orbitRadiusX: 40,
        orbitRadiusY: 18,
        orbitRadiusEndScale: 1.9,
        orbitStartAngle: (i / petals) * Math.PI * 2,
        orbitSpeed: 3.4,
        vy: -14,
        angularVelocity: 2.2,
        scaleStart: 0.72,
        scaleEnd: 0.35,
        alphaStart: 0.95,
        alphaEnd: 0,
        tint: i % 3 === 0 ? 0xfde68a : 0xf9a8d4,
        lifetimeMs: 2600,
        depthOffset: 30,
      });
    }

    // Warm golden sparkles
    const sparkles = this.particles.scaleCount(12);
    for (let i = 0; i < sparkles; i++) {
      this.particles.spawn({
        texture: 'vfx_spark',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetX: (Math.random() - 0.5) * 64,
        offsetY: -20 - Math.random() * 85,
        vy: -24 - Math.random() * 20,
        scaleStart: 0.65,
        scaleEnd: 0.15,
        alphaStart: 0.95,
        alphaEnd: 0,
        tint: 0xfef08a,
        blendMode: 'add',
        lifetimeMs: 1800 + Math.random() * 700,
        depthOffset: 45,
      });
    }
  }

  public playIdolPerformanceVFX(char: Character): void {
    // Stage-light glow
    this.particles.spawn({
      texture: 'vfx_glow',
      x: char.x,
      y: char.y,
      followTarget: char,
      offsetY: -42,
      scaleStart: 0.9,
      scaleEnd: 2.0,
      alphaStart: 0.72,
      alphaEnd: 0,
      tint: 0xe879f9,
      tintEnd: 0xf472b6,
      blendMode: 'add',
      lifetimeMs: 2600,
      depthOffset: -6,
    });

    // Musical notes during dance
    this.playDancingNotes(char.x, char.y);

    // Rising pink hearts on heart gesture (900ms)
    this.scheduleForChar(char, 900, () => {
      const hearts = this.particles.scaleCount(10);
      for (let i = 0; i < hearts; i++) {
        this.particles.spawn({
          texture: 'vfx_heart',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetX: (Math.random() - 0.5) * 48,
          offsetY: -80,
          vy: -42 - Math.random() * 25,
          swayAmp: 7,
          swayFreq: 2,
          scaleStart: 0.65,
          scaleEnd: 0.95,
          alphaStart: 1,
          alphaEnd: 0,
          tint: i % 2 === 0 ? 0xf472b6 : 0xfb7185,
          blendMode: 'add',
          lifetimeMs: 1300,
          depthOffset: 75,
        });
      }
    });

    // Star-shaped confetti on finishing pose (1950ms)
    this.scheduleForChar(char, 1950, () => {
      const stars = this.particles.scaleCount(16);
      const colors = [0xf472b6, 0xe879f9, 0xfacc15, 0x38bdf8];
      for (let i = 0; i < stars; i++) {
        const a = (i / stars) * Math.PI * 2;
        this.particles.spawn({
          texture: 'vfx_star',
          x: char.x,
          y: char.y,
          followTarget: char,
          offsetY: -65,
          vx: Math.cos(a) * (65 + Math.random() * 45),
          vy: Math.sin(a) * 55 - 40,
          gravityY: 140,
          scaleStart: 0.8,
          scaleEnd: 0.2,
          alphaStart: 1,
          alphaEnd: 0,
          tint: colors[i % colors.length],
          blendMode: 'add',
          lifetimeMs: 950,
          depthOffset: 80,
        });
      }
    });
  }

  public playCyberScanVFX(char: Character): void {
    // Holographic outline glow
    this.particles.spawn({
      texture: 'vfx_glow',
      x: char.x,
      y: char.y,
      followTarget: char,
      offsetY: -54,
      scaleStart: 0.85,
      scaleEnd: 1.5,
      alphaStart: 0.78,
      alphaEnd: 0,
      tint: 0x22d3ee,
      tintEnd: 0xc084fc,
      blendMode: 'add',
      lifetimeMs: 2200,
      depthOffset: -5,
    });

    // Scanning ring sweeping upward then downward around Nova's body
    this.particles.spawn({
      texture: 'vfx_ring',
      x: char.x,
      y: char.y,
      followTarget: char,
      offsetY: -6,
      vy: -98,
      scaleStart: 1.2,
      scaleEnd: 1.25,
      alphaStart: 0.95,
      alphaEnd: 0.1,
      tint: 0x22d3ee,
      blendMode: 'add',
      lifetimeMs: 1100,
      depthOffset: 70,
    });

    this.scheduleForChar(char, 1050, () => {
      this.particles.spawn({
        texture: 'vfx_ring',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetY: -115,
        vy: 98,
        scaleStart: 1.25,
        scaleEnd: 1.2,
        alphaStart: 0.95,
        alphaEnd: 0,
        tint: 0xc084fc,
        blendMode: 'add',
        lifetimeMs: 1100,
        depthOffset: 70,
      });
    });

    // Digital symbols & neon glitch pixels
    const symbols = this.particles.scaleCount(16);
    for (let i = 0; i < symbols; i++) {
      this.particles.spawn({
        texture: i % 2 === 0 ? 'vfx_cyber' : 'vfx_pixel',
        x: char.x,
        y: char.y,
        followTarget: char,
        offsetX: (Math.random() - 0.5) * 62,
        offsetY: -20 - Math.random() * 90,
        vy: -25 - Math.random() * 20,
        scaleStart: 0.7,
        scaleEnd: 0.15,
        alphaStart: 0.95,
        alphaEnd: 0,
        tint: i % 2 === 0 ? 0x22d3ee : 0xc084fc,
        blendMode: 'add',
        lifetimeMs: 1200 + Math.random() * 700,
        depthOffset: 80,
      });
    }
  }

  // =========================================================================
  // CORE 18 SHARED VFX EFFECTS
  // =========================================================================

  public playWalkingDust(x: number, y: number): void {
    const count = this.particles.scaleCount(3);
    for (let i = 0; i < count; i++) {
      this.particles.spawn({
        texture: 'vfx_dust',
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 28,
        vy: -12 - Math.random() * 18,
        drag: 2.5,
        scaleStart: 0.45 + Math.random() * 0.25,
        scaleEnd: 0.1,
        alphaStart: 0.65,
        alphaEnd: 0,
        tint: 0xe7d8c5,
        lifetimeMs: 360 + Math.random() * 160,
        depth: y - 1,
      });
    }
  }

  public playRunningDust(x: number, y: number): void {
    const tints = [0xf1e4d1, 0xdcc7ab, 0xffffff];
    const count = this.particles.scaleCount(5);
    for (let i = 0; i < count; i++) {
      this.particles.spawn({
        texture: 'vfx_dust',
        x: x + (Math.random() - 0.5) * 22,
        y: y + (Math.random() - 0.5) * 8,
        vx: (Math.random() - 0.5) * 52,
        vy: -20 - Math.random() * 28,
        drag: 2.2,
        scaleStart: 0.65 + Math.random() * 0.3,
        scaleEnd: 0.15,
        alphaStart: 0.78,
        alphaEnd: 0,
        tint: tints[i % tints.length],
        lifetimeMs: 420 + Math.random() * 200,
        depth: y - 1,
      });
    }
  }

  public playJumpTakeoff(x: number, y: number): void {
    this.particles.spawn({
      texture: 'vfx_ring',
      x,
      y: y + 2,
      scaleStart: 0.35,
      scaleEnd: 1.25,
      alphaStart: 0.75,
      alphaEnd: 0,
      tint: 0xfef3c7,
      lifetimeMs: 320,
      depth: y - 2,
    });
    const count = this.particles.scaleCount(6);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      this.particles.spawn({
        texture: 'vfx_dust',
        x: x + Math.cos(a) * 10,
        y: y + Math.sin(a) * 4,
        vx: Math.cos(a) * 55,
        vy: Math.sin(a) * 18 - 10,
        drag: 3,
        scaleStart: 0.55,
        scaleEnd: 0.1,
        alphaStart: 0.75,
        alphaEnd: 0,
        tint: 0xefe3d0,
        lifetimeMs: 380,
        depth: y - 1,
      });
    }
  }

  public playLandingDust(x: number, y: number): void {
    this.particles.spawn({
      texture: 'vfx_ring',
      x,
      y: y + 2,
      scaleStart: 0.45,
      scaleEnd: 1.5,
      alphaStart: 0.7,
      alphaEnd: 0,
      tint: 0xe7d8c5,
      lifetimeMs: 360,
      depth: y - 2,
    });
    const count = this.particles.scaleCount(8);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      this.particles.spawn({
        texture: 'vfx_dust',
        x: x + Math.cos(a) * 12,
        y: y + Math.sin(a) * 5,
        vx: Math.cos(a) * 75,
        vy: Math.sin(a) * 24 - 16,
        drag: 3.2,
        scaleStart: 0.65,
        scaleEnd: 0.12,
        alphaStart: 0.8,
        alphaEnd: 0,
        tint: 0xe5d3bc,
        lifetimeMs: 420 + Math.random() * 140,
        depth: y + 1,
      });
    }
  }

  public playSpawnParticles(x: number, y: number): void {
    const colors = [0x38bdf8, 0xfbbf24, 0x34d399, 0xf472b6, 0xffffff];
    this.particles.spawn({
      texture: 'vfx_ring',
      x,
      y,
      scaleStart: 0.25,
      scaleEnd: 1.8,
      alphaStart: 0.9,
      alphaEnd: 0,
      tint: 0x38bdf8,
      lifetimeMs: 520,
      depth: y + 5,
    });
    const count = this.particles.scaleCount(16);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      this.particles.spawn({
        texture: 'vfx_spark',
        x: x + Math.cos(a) * 14,
        y: y - 24 + Math.sin(a) * 10,
        vx: Math.cos(a) * (50 + Math.random() * 45),
        vy: -55 - Math.random() * 75,
        gravityY: 110,
        scaleStart: 0.85,
        scaleEnd: 0.1,
        alphaStart: 1,
        alphaEnd: 0,
        tint: colors[i % colors.length],
        lifetimeMs: 650 + Math.random() * 250,
        depth: y + 30,
      });
    }
  }

  public playSpeakingWave(x: number, y: number): void {
    for (let i = 0; i < 2; i++) {
      this.particles.spawn({
        texture: 'vfx_ring',
        x,
        y: y - 102,
        scaleStart: 0.35 + i * 0.2,
        scaleEnd: 1.2 + i * 0.3,
        alphaStart: 0.75,
        alphaEnd: 0,
        tint: 0x4ade80,
        lifetimeMs: 520 + i * 160,
        depth: y + 200,
      });
    }
  }

  public playFloatingHearts(x: number, y: number): void {
    const tints = [0xf43f5e, 0xfb7185, 0xfda4af];
    const count = this.particles.scaleCount(6);
    for (let i = 0; i < count; i++) {
      this.particles.spawn({
        texture: 'vfx_heart',
        x: x + (Math.random() - 0.5) * 44,
        y: y - 92 - Math.random() * 22,
        vx: (Math.random() - 0.5) * 16,
        vy: -38 - Math.random() * 26,
        swayAmp: 7,
        swayFreq: 2,
        scaleStart: 0.5 + Math.random() * 0.35,
        scaleEnd: 0.95,
        alphaStart: 1,
        alphaEnd: 0,
        tint: tints[i % tints.length],
        lifetimeMs: 950 + Math.random() * 450,
        depth: y + 200,
      });
    }
  }

  public playCelebrationConfetti(x: number, y: number): void {
    const colors = [0xf43f5e, 0xfbbf24, 0x34d399, 0x38bdf8, 0xa78bfa, 0xfb923c];
    const count = this.particles.scaleCount(24);
    for (let i = 0; i < count; i++) {
      this.particles.spawn({
        texture: 'vfx_confetti',
        x: x + (Math.random() - 0.5) * 32,
        y: y - 105,
        vx: (Math.random() - 0.5) * 185,
        vy: -140 - Math.random() * 120,
        gravityY: 260,
        drag: 1.1,
        rotation: Math.random() * Math.PI * 2,
        angularVelocity: (Math.random() - 0.5) * 12,
        scaleStart: 0.8 + Math.random() * 0.4,
        scaleEnd: 0.5,
        alphaStart: 1,
        alphaEnd: 0,
        tint: colors[i % colors.length],
        lifetimeMs: 1100 + Math.random() * 500,
        depth: y + 250,
      });
    }
  }

  public playAngrySteam(x: number, y: number): void {
    const count = this.particles.scaleCount(8);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.particles.spawn({
        texture: 'vfx_steam',
        x: x + side * (16 + Math.random() * 10),
        y: y - 106 - Math.random() * 10,
        vx: side * (22 + Math.random() * 20),
        vy: -42 - Math.random() * 28,
        scaleStart: 0.55,
        scaleEnd: 1.15,
        alphaStart: 0.9,
        alphaEnd: 0,
        tint: i % 3 === 0 ? 0xfca5a5 : 0xfef2f2,
        lifetimeMs: 650 + Math.random() * 300,
        depth: y + 210,
      });
    }
  }

  public playCryingTears(x: number, y: number): void {
    const count = this.particles.scaleCount(8);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.particles.spawn({
        texture: 'vfx_tear',
        x: x + side * 8,
        y: y - 92,
        vx: side * (26 + Math.random() * 24),
        vy: -18 - Math.random() * 18,
        gravityY: 240,
        scaleStart: 0.75,
        scaleEnd: 0.4,
        alphaStart: 0.95,
        alphaEnd: 0,
        tint: 0x60a5fa,
        lifetimeMs: 620 + Math.random() * 220,
        depth: y + 210,
      });
    }
  }

  public playSurpriseSymbol(x: number, y: number): void {
    this.particles.spawn({
      texture: 'vfx_exclaim',
      x,
      y: y - 135,
      vy: -24,
      drag: 3.5,
      scaleStart: 0.4,
      scaleEnd: 1.15,
      alphaStart: 1,
      alphaEnd: 0,
      lifetimeMs: 950,
      depth: y + 260,
      easing: 'easeOut',
    });
  }

  public playThinkingBubble(x: number, y: number): void {
    this.particles.spawn({
      texture: 'vfx_thought',
      x: x + 28,
      y: y - 132,
      vy: -12,
      swayAmp: 3,
      swayFreq: 1.5,
      scaleStart: 0.55,
      scaleEnd: 1.05,
      alphaStart: 1,
      alphaEnd: 0,
      lifetimeMs: 1450,
      depth: y + 260,
    });
  }

  public playSleepingZzz(x: number, y: number): void {
    for (let i = 0; i < 3; i++) {
      this.particles.spawn({
        texture: 'vfx_zzz',
        x: x + 16 + i * 8,
        y: y - 110 - i * 14,
        vx: 10 + i * 3,
        vy: -22 - i * 4,
        swayAmp: 5,
        swayFreq: 1.8,
        scaleStart: 0.5 + i * 0.16,
        scaleEnd: 0.85 + i * 0.18,
        alphaStart: 0.95,
        alphaEnd: 0,
        tint: 0xbfdbfe,
        lifetimeMs: 1200 + i * 280,
        depth: y + 240,
      });
    }
  }

  public playDancingNotes(x: number, y: number): void {
    const colors = [0xf472b6, 0x38bdf8, 0xfbbf24, 0xa78bfa];
    const count = this.particles.scaleCount(6);
    for (let i = 0; i < count; i++) {
      this.particles.spawn({
        texture: 'vfx_note',
        x: x + (Math.random() - 0.5) * 48,
        y: y - 95 - Math.random() * 24,
        vx: (Math.random() - 0.5) * 28,
        vy: -40 - Math.random() * 26,
        swayAmp: 9,
        swayFreq: 2.2,
        scaleStart: 0.65,
        scaleEnd: 1.0,
        alphaStart: 1,
        alphaEnd: 0,
        tint: colors[i % colors.length],
        lifetimeMs: 1050 + Math.random() * 350,
        depth: y + 230,
      });
    }
  }

  public setInteractionHighlight(visible: boolean, x = 0, y = 0, label = 'Press E to Sit'): void {
    if (!this.vfxEnabled) visible = false;
    this.interactRing.setVisible(visible);
    this.interactPrompt.setVisible(visible);
    if (visible) {
      this.interactRing.setPosition(x, y + 4);
      this.interactPrompt.setPosition(x, y - 34);
      this.interactPrompt.setText(label);
    }
  }

  public showChatBubble(target: Character, text: string, durationMs = 2800): void {
    if (!this.vfxEnabled) return;
    for (let i = this.chatBubbles.length - 1; i >= 0; i--) {
      if (this.chatBubbles[i].target === target) {
        this.chatBubbles[i].container.destroy();
        this.chatBubbles.splice(i, 1);
      }
    }

    const container = this.scene.add.container(target.x, target.y - 156);
    container.setDepth(9500);

    const txt = this.scene.add
      .text(0, 0, text, {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#1e293b',
        wordWrap: { width: 170 },
        align: 'center',
      })
      .setOrigin(0.5, 0.5);

    const padX = 12;
    const padY = 7;
    const w = Math.max(48, txt.width + padX * 2);
    const h = Math.max(26, txt.height + padY * 2);

    const bg = this.scene.add.graphics();
    bg.fillStyle(0xffffff, 0.96);
    bg.lineStyle(2, 0x334155, 0.9);
    bg.fillRoundedRect(-w / 2, -h / 2, w, h, 10);
    bg.strokeRoundedRect(-w / 2, -h / 2, w, h, 10);
    bg.fillStyle(0xffffff, 0.96);
    bg.fillTriangle(-5, h / 2 - 1, 5, h / 2 - 1, 0, h / 2 + 7);
    bg.lineBetween(-5, h / 2, 0, h / 2 + 7);
    bg.lineBetween(5, h / 2, 0, h / 2 + 7);

    container.add([bg, txt]);
    this.chatBubbles.push({
      container,
      target,
      elapsedMs: 0,
      lifetimeMs: durationMs,
    });
  }

  private spawnSignatureEffect(effect: ISignatureEffect, playAudio = true): void {
    // Replace any currently running signature effect on the same character
    for (let i = this.activeSignatureEffects.length - 1; i >= 0; i--) {
      if (this.activeSignatureEffects[i].target === effect.target) {
        this.activeSignatureEffects[i].destroy();
        this.activeSignatureEffects.splice(i, 1);
      }
    }
    this.activeSignatureEffects.push(effect);
    if (playAudio && !effect.target.isSimulated) {
      this.sfx.playSignatureSound(effect.target.characterId);
    }
  }

  public playVFXForEmote(emote: EmoteName, target: Character): void {
    // Always attach physical cosmetic props even if particles/VFX are toggled OFF in Animation Lab!
    if (emote === 'm10_trophy_celebration') {
      this.props.spawnHeldProp(target, 'trophy', 'overhead', 3200, { bobAmp: 4 });
      if (this.vfxEnabled) this.playCelebrationConfetti(target.x, target.y);
      return;
    }
    if (emote === 'nerdy_read_book') {
      this.props.spawnHeldProp(target, 'book', 'front_hands', 3000, { bobAmp: 2 });
      return;
    }
    if (emote === 'streamer_adjust_mic') {
      this.props.spawnHeldProp(target, 'mic', 'hand_right', 2200, { bobAmp: 2.5 });
      return;
    }
    if (emote === 'holding_cards' || emote === 'examining_cards' || emote === 'playing_cards') {
      this.props.spawnHeldProp(target, 'cards', 'front_hands', 2400, { bobAmp: 2 });
      return;
    }
    if (emote === 'rolling_dice') {
      this.props.spawnHeldProp(target, 'dice', 'hand_right', 1800, { spinSpeed: 7, bobAmp: 5 });
      return;
    }

    if (!this.vfxEnabled) return;

    const topY = target.isUsingCompositeSeat() ? target.getOverheadBaseRelY() : -106;
    switch (emote) {
      case 'neymar_rainbow_flick':
      case 'neymar_stepover_combo':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new FootballFreestyleEffect(this.scene, this.particles, target), false);
        if (!target.isSimulated) this.sfx.playBallKick(0.9);
        break;
      case 'energy_charge':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new BlazeEffect(this.scene, this.particles, target));
        break;
      case 'streamer_hype':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new StreamerEffect(this.scene, this.particles, target));
        break;
      case 'brilliant_idea':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new NerdyEffect(this.scene, this.particles, target));
        break;
      case 'arcane_orb':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new FrostEffect(this.scene, this.particles, target));
        break;
      case 'flower_dance':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new YunaEffect(this.scene, this.particles, target));
        break;
      case 'idol_performance':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new WonyEffect(this.scene, this.particles, target));
        break;
      case 'cyber_scan':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new NovaEffect(this.scene, this.particles, target));
        break;
      case 'siuuu_celebration':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new CR7Signature(this.scene, this.particles, target));
        break;
      case 'skyward_tribute':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new M10Signature(this.scene, this.particles, target));
        break;
      case 'samba_showtime':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new NeymarSignature(this.scene, this.particles, target));
        break;
      case 'football_freestyle':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new FootballFreestyleEffect(this.scene, this.particles, target), false);
        if (!target.isSimulated) this.sfx.playBallKick(0.85);
        break;
      case 'football_shot':
        if (UNIVERSAL_MODE_ONLY) break;
        this.spawnSignatureEffect(new FootballShotEffect(this.scene, this.particles, target), false);
        if (!target.isSimulated) this.sfx.playBallKick(1.25);
        break;
      case 'waving':
        if (UNIVERSAL_MODE_ONLY) {
          // 2-3 small sparkles near the waving hand
          for (let i = 0; i < 3; i++) {
            this.scheduleForChar(target, 450 + i * 220, () => {
              this.particles.spawn({
                texture: 'vfx_spark',
                x: target.x,
                y: target.y,
                followTarget: target,
                offsetX: 26 + (i - 1) * 9,
                offsetY: topY + 14 - (i % 2) * 8,
                vy: -22,
                scaleStart: 0.55,
                scaleEnd: 0.1,
                alphaStart: 0.95,
                alphaEnd: 0,
                tint: 0xfef08a,
                blendMode: 'add',
                lifetimeMs: 520,
                depthOffset: 45,
              });
            });
          }
        } else if (target.characterId === 'male') {
          this.spawnSignatureEffect(new DefaultMaleEffect(this.scene, this.particles, target));
        } else {
          this.playFloatingHearts(target.x, target.y);
        }
        break;
      case 'hand_heart':
        // 3 small pink hearts floating upward and fading
        for (let i = 0; i < 3; i++) {
          this.scheduleForChar(target, 750 + i * 200, () => {
            this.particles.spawn({
              texture: 'vfx_heart',
              x: target.x,
              y: target.y,
              followTarget: target,
              offsetX: (i - 1) * 14,
              offsetY: topY + 22,
              vy: -34 - i * 4,
              swayAmp: 5,
              swayFreq: 2.2,
              scaleStart: 0.62,
              scaleEnd: 0.25,
              alphaStart: 0.95,
              alphaEnd: 0,
              tint: 0xfb7185,
              lifetimeMs: 900,
              depthOffset: 50,
            });
          });
        }
        break;
      case 'thumbs_up':
        this.scheduleForChar(target, 380, () => {
          this.particles.spawn({
            texture: 'vfx_thumbs_up',
            x: target.x,
            y: target.y,
            followTarget: target,
            offsetX: 32,
            offsetY: topY + 24,
            vy: -16,
            scaleStart: 0.68,
            scaleEnd: 0.8,
            alphaStart: 0.95,
            alphaEnd: 0,
            lifetimeMs: 750,
            depthOffset: 55,
          });
        });
        break;
      case 'thumbs_down':
        this.scheduleForChar(target, 380, () => {
          this.particles.spawn({
            texture: 'vfx_thumbs_down',
            x: target.x,
            y: target.y,
            followTarget: target,
            offsetX: 32,
            offsetY: topY + 30,
            vy: 10,
            scaleStart: 0.68,
            scaleEnd: 0.8,
            alphaStart: 0.95,
            alphaEnd: 0,
            lifetimeMs: 750,
            depthOffset: 55,
          });
        });
        break;
      case 'clapping':
        // Small sparkle at each of the 4 palm-to-palm contacts (clapping audio handled by DtlAudioEngine)
        for (const ms of [450, 750, 1050, 1350]) {
          this.scheduleForChar(target, ms, () => {
            this.particles.spawn({
              texture: 'vfx_spark',
              x: target.x,
              y: target.y,
              followTarget: target,
              offsetX: 0,
              offsetY: topY + 36,
              vy: -18,
              scaleStart: 0.62,
              scaleEnd: 0.1,
              alphaStart: 0.95,
              alphaEnd: 0,
              tint: 0xfef08a,
              blendMode: 'add',
              lifetimeMs: 280,
              depthOffset: 55,
            });
          });
        }
        break;
      case 'laughing':
        this.scheduleForChar(target, 420, () => {
          this.particles.spawn({
            texture: 'vfx_laugh_emoji',
            x: target.x,
            y: target.y,
            followTarget: target,
            offsetX: 20,
            offsetY: topY - 4,
            vy: -18,
            scaleStart: 0.72,
            scaleEnd: 0.86,
            alphaStart: 0.95,
            alphaEnd: 0,
            lifetimeMs: 1100,
            depthOffset: 55,
          });
        });
        break;
      case 'happy':
        if (!UNIVERSAL_MODE_ONLY && target.characterId === 'female') {
          this.spawnSignatureEffect(new DefaultFemaleEffect(this.scene, this.particles, target));
        } else {
          this.playFloatingHearts(target.x, target.y);
        }
        break;
      case 'celebrating':
        this.playCelebrationConfetti(target.x, target.y);
        break;
      case 'angry':
        this.playAngrySteam(target.x, target.y);
        break;
      case 'crying':
        // Subtle small tears falling from eyes (not excessive)
        for (let i = 0; i < 4; i++) {
          this.scheduleForChar(target, 650 + i * 380, () => {
            this.particles.spawn({
              texture: 'vfx_tear',
              x: target.x,
              y: target.y,
              followTarget: target,
              offsetX: i % 2 === 0 ? -8 : 8,
              offsetY: topY + 26,
              vy: 28,
              gravityY: 60,
              scaleStart: 0.45,
              scaleEnd: 0.3,
              alphaStart: 0.85,
              alphaEnd: 0,
              tint: 0x7dd3fc,
              lifetimeMs: 560,
              depthOffset: 45,
            });
          });
        }
        break;
      case 'shocked':
        this.playSurpriseSymbol(target.x, target.y);
        break;
      case 'thinking':
        this.playThinkingBubble(target.x, target.y);
        this.scheduleForChar(target, 820, () => {
          this.particles.spawn({
            texture: 'vfx_question',
            x: target.x,
            y: target.y,
            followTarget: target,
            offsetX: 26,
            offsetY: topY - 2,
            vy: -14,
            scaleStart: 0.68,
            scaleEnd: 0.82,
            alphaStart: 0.95,
            alphaEnd: 0,
            lifetimeMs: 950,
            depthOffset: 55,
          });
        });
        break;
      case 'sleeping':
        this.playSleepingZzz(target.x, target.y);
        break;
      case 'dancing':
        this.playDancingNotes(target.x, target.y);
        break;
      default:
        break;
    }
  }

  public triggerByName(vfx: VFXType, target: Character): void {
    if (!this.vfxEnabled) return;
    switch (vfx) {
      case 'walking_dust':
        this.playWalkingDust(target.x, target.y);
        break;
      case 'running_dust':
        this.playRunningDust(target.x, target.y);
        break;
      case 'jump_takeoff':
        this.playJumpTakeoff(target.x, target.y);
        break;
      case 'landing_dust':
        this.playLandingDust(target.x, target.y);
        break;
      case 'spawn_particles':
        this.playCharacterSpawn(target);
        break;
      case 'selection_ring':
        target.setSelectionVisible(true);
        break;
      case 'speaking_indicator':
        target.setSpeaking(true);
        this.playSpeakingWave(target.x, target.y);
        this.scene.time.delayedCall(2200, () => target.setSpeaking(false));
        break;
      case 'floating_hearts':
        this.playFloatingHearts(target.x, target.y);
        break;
      case 'celebration_confetti':
        this.playCelebrationConfetti(target.x, target.y);
        break;
      case 'angry_steam':
        this.playAngrySteam(target.x, target.y);
        break;
      case 'crying_tears':
        this.playCryingTears(target.x, target.y);
        break;
      case 'surprise_symbol':
        this.playSurpriseSymbol(target.x, target.y);
        break;
      case 'thinking_bubble':
        this.playThinkingBubble(target.x, target.y);
        break;
      case 'sleeping_particles':
        this.playSleepingZzz(target.x, target.y);
        break;
      case 'dancing_notes':
        this.playDancingNotes(target.x, target.y);
        break;
      case 'interaction_highlight':
        this.setInteractionHighlight(true, target.x, target.y, 'Highlight Preview');
        this.scene.time.delayedCall(1800, () => this.setInteractionHighlight(false));
        break;
      case 'chat_bubble':
        this.showChatBubble(target, 'Ready for the board game! 🎲');
        break;
    }
  }

  public clearAll(): void {
    this.particles.clearAll();
    for (const b of this.chatBubbles) {
      b.container.destroy();
    }
    this.chatBubbles = [];
    this.setInteractionHighlight(false);
  }
}

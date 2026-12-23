import { Character } from '@/characters/Character';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

/**
 * DEFAULT MALE — Friendly Wave with charming star pops (1.8s)
 */
export class DefaultMaleEffect extends BaseSignatureEffect {
  private popped = false;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 1800);
  }

  protected onUpdate(t: number): void {
    if (t >= 0.2 && !this.popped) {
      this.popped = true;
      const count = this.particles.scaleCount(7);
      for (let i = 0; i < count; i++) {
        const a = -Math.PI * 0.85 + (i / Math.max(1, count - 1)) * Math.PI * 0.7;
        this.particles.spawn({
          texture: 'vfx_star',
          x: this.target.x,
          y: this.target.y,
          followTarget: this.target,
          offsetY: -102,
          vx: Math.cos(a) * 46,
          vy: Math.sin(a) * 42 - 12,
          drag: 2.2,
          scaleStart: 0.6,
          scaleEnd: 0.12,
          alphaStart: 1,
          alphaEnd: 0,
          tint: i % 2 === 0 ? 0xfacc15 : 0x38bdf8,
          blendMode: 'add',
          lifetimeMs: 950,
          depthOffset: 50,
        });
      }
    }
  }
}

/**
 * DEFAULT FEMALE — Charming Heart Gesture with floating pink hearts (2.0s)
 */
export class DefaultFemaleEffect extends BaseSignatureEffect {
  private emitAcc = 0;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 2000);
  }

  protected onUpdate(t: number, deltaMs: number): void {
    if (t > 1.4) return;
    this.emitAcc += deltaMs;
    if (this.emitAcc >= 220) {
      this.emitAcc = 0;
      this.particles.spawn({
        texture: 'vfx_heart',
        x: this.target.x,
        y: this.target.y,
        followTarget: this.target,
        offsetX: (Math.random() - 0.5) * 44,
        offsetY: -94,
        vy: -42 - Math.random() * 18,
        swayAmp: 7,
        swayFreq: 2,
        scaleStart: 0.55,
        scaleEnd: 0.92,
        alphaStart: 1,
        alphaEnd: 0,
        tint: Math.random() > 0.4 ? 0xf472b6 : 0xfb7185,
        lifetimeMs: 950,
        depthOffset: 55,
      });
    }
  }
}

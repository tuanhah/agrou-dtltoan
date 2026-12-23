import { Character } from '@/characters/Character';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

/**
 * BLAZE — ENERGY AWAKENING (3.0s)
 * 0.0-0.5s: Crouch anticipation, subtle ground tension.
 * 0.5-1.3s: Upward energy streaks + rising vertical golden flame tongues.
 * 1.3-2.0s: Intensity surge, outward ground dust, crackling procedural lightning arcs.
 * 2.0-2.4s: Powerful double-ring floor shockwave expands across the ground.
 * 2.4-3.0s: Flame aura dissolves into rising glowing embers.
 */
export class BlazeEffect extends BaseSignatureEffect {
  private emitAccMs = 0;
  private dustAccMs = 0;
  private shockwaveFired = false;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 3000);
    if (this.quality !== 'LOW') {
      this.fgGfx.setBlendMode(Phaser.BlendModes.ADD);
    }
  }

  protected onUpdate(t: number, deltaMs: number): void {
    const x = this.target.x;
    const y = this.target.y;

    // 1. Vertical Flame-Like Energy Aura (0.45s -> 2.55s)
    if (t >= 0.45 && t <= 2.65) {
      const rampIn = Math.min(1, (t - 0.45) / 0.55);
      const surge = t >= 1.3 && t <= 2.2 ? 1.35 : 1.0;
      const fadeOut = t > 2.25 ? Math.max(0, 1 - (t - 2.25) / 0.4) : 1;
      const power = rampIn * surge * fadeOut;

      // Draw 5 animated overlapping flame tongues behind character
      const tongues = this.quality === 'LOW' ? 3 : 5;
      for (let i = 0; i < tongues; i++) {
        const offsetFrac = (i - (tongues - 1) / 2) / Math.max(1, tongues / 2);
        const baseW = (20 + (1 - Math.abs(offsetFrac)) * 18) * power;
        const height = (68 + (1 - Math.abs(offsetFrac)) * 58 + Math.sin(t * 20 + i * 1.9) * 14) * power;
        const bx = x + offsetFrac * 24;
        const sway = Math.sin(t * 16 + i * 2.3) * 8 * power;

        // Outer orange flame
        this.bgGfx.fillStyle(0xf97316, 0.34 * fadeOut);
        this.bgGfx.beginPath();
        this.bgGfx.moveTo(bx - baseW, y + 4);
        this.bgGfx.lineTo(bx + sway, y - height);
        this.bgGfx.lineTo(bx + baseW, y + 4);
        this.bgGfx.closePath();
        this.bgGfx.fillPath();

        // Inner golden-yellow core
        this.bgGfx.fillStyle(0xfef08a, 0.42 * fadeOut);
        this.bgGfx.beginPath();
        this.bgGfx.moveTo(bx - baseW * 0.55, y + 2);
        this.bgGfx.lineTo(bx + sway * 0.7, y - height * 0.78);
        this.bgGfx.lineTo(bx + baseW * 0.55, y + 2);
        this.bgGfx.closePath();
        this.bgGfx.fillPath();
      }
    }

    // 2. Procedural Crackling Lightning Arcs (1.1s -> 2.3s)
    if (t >= 1.1 && t <= 2.3 && this.quality !== 'LOW') {
      const bolts = t >= 1.45 ? 3 : 2;
      for (let b = 0; b < bolts; b++) {
        const seed = Math.floor(t * 18) + b * 17;
        const side = b % 2 === 0 ? -1 : 1;
        let px = x + side * (14 + ((seed * 13) % 18));
        let py = y - 10 - ((seed * 23) % 25);

        this.fgGfx.lineStyle(2.2, 0xfef08a, 0.9);
        this.fgGfx.beginPath();
        this.fgGfx.moveTo(px, py);
        for (let seg = 0; seg < 4; seg++) {
          px += ((Math.sin(seed * 3.1 + seg * 5.7) * 18) + side * 4);
          py -= 18 + (seg * 3);
          this.fgGfx.lineTo(px, py);
        }
        this.fgGfx.strokePath();
      }
    }

    // 3. Upward Energy Streaks (0.5s -> 2.1s) & Dissolving Rising Embers (2.4s -> 3.0s)
    this.emitAccMs += deltaMs;
    const emitEvery = this.quality === 'LOW' ? 140 : 65;
    if (this.emitAccMs >= emitEvery) {
      this.emitAccMs = 0;
      if (t >= 0.5 && t <= 2.1) {
        this.particles.spawn({
          texture: 'vfx_spark',
          x,
          y,
          followTarget: this.target,
          offsetX: (Math.random() - 0.5) * 56,
          offsetY: 0,
          vy: -135 - Math.random() * 85,
          scaleStart: 0.7,
          scaleEnd: 0.12,
          alphaStart: 0.95,
          alphaEnd: 0,
          tint: 0xfacc15,
          tintEnd: 0xf97316,
          blendMode: 'add',
          lifetimeMs: 520,
          depthOffset: 15,
        });
      } else if (t >= 2.35) {
        this.particles.spawn({
          texture: 'vfx_spark',
          x: x + (Math.random() - 0.5) * 60,
          y: y - 15 - Math.random() * 75,
          vx: (Math.random() - 0.5) * 24,
          vy: -48 - Math.random() * 40,
          swayAmp: 6,
          swayFreq: 2,
          scaleStart: 0.5,
          scaleEnd: 0.08,
          alphaStart: 0.9,
          alphaEnd: 0,
          tint: 0xfb923c,
          tintEnd: 0xfef08a,
          blendMode: 'add',
          lifetimeMs: 700,
          depth: y + 25,
        });
      }
    }

    // 4. Outward Ground Dust During Intensity Surge (1.3s -> 2.0s)
    if (t >= 1.3 && t <= 2.05) {
      this.dustAccMs += deltaMs;
      if (this.dustAccMs >= 110) {
        this.dustAccMs = 0;
        const side = Math.random() > 0.5 ? 1 : -1;
        this.particles.spawn({
          texture: 'vfx_dust',
          x: x + side * 16,
          y: y + 2,
          vx: side * (85 + Math.random() * 45),
          vy: -12 - Math.random() * 14,
          drag: 2.5,
          scaleStart: 0.65,
          scaleEnd: 0.15,
          alphaStart: 0.75,
          alphaEnd: 0,
          tint: 0xfde68a,
          lifetimeMs: 420,
          depth: y - 1,
        });
      }
    }

    // 5. Powerful Double-Ring Floor Shockwave (2.0s -> 2.45s)
    if (t >= 2.0 && t <= 2.5) {
      const k = (t - 2.0) / 0.5;
      const ease = 1 - Math.pow(1 - k, 3);
      const rx1 = 22 + ease * 118;
      const ry1 = 10 + ease * 52;
      const alpha = (1 - k) * 0.95;

      this.bgGfx.lineStyle(5 * (1 - k * 0.6), 0xfacc15, alpha);
      this.bgGfx.strokeEllipse(x, y + 2, rx1 * 2, ry1 * 2);

      this.bgGfx.lineStyle(2.5, 0xf97316, alpha * 0.8);
      this.bgGfx.strokeEllipse(x, y + 2, rx1 * 1.45, ry1 * 1.45);

      if (!this.shockwaveFired) {
        this.shockwaveFired = true;
        const burst = this.particles.scaleCount(12);
        for (let i = 0; i < burst; i++) {
          const a = (i / burst) * Math.PI * 2;
          this.particles.spawn({
            texture: 'vfx_dust',
            x: x + Math.cos(a) * 18,
            y: y + Math.sin(a) * 8,
            vx: Math.cos(a) * 135,
            vy: Math.sin(a) * 58 - 10,
            drag: 3.2,
            scaleStart: 0.75,
            scaleEnd: 0.15,
            alphaStart: 0.85,
            alphaEnd: 0,
            tint: 0xfde68a,
            lifetimeMs: 460,
            depth: y - 2,
          });
        }
      }
    }
  }
}

import { Character } from '@/characters/Character';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

/**
 * FROST — ARCANE ORBIT (4.0s)
 * NO Blaze aura or shockwave. Controlled celestial geometry:
 * - Two counter-rotating hexagonal/circular magic rings on floor
 * - Central glowing Arcane Orb forms above raised hand
 * - 4 blue-purple energy spheres orbit on distinct tilted 3D orbital planes with curved trails
 * - At 2.9s: spheres converge into central orb -> dissolves into crystalline light fragments
 */
export class FrostEffect extends BaseSignatureEffect {
  private trailAccMs = 0;
  private dissolved = false;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 4000);
    if (this.quality !== 'LOW') {
      this.fgGfx.setBlendMode(Phaser.BlendModes.ADD);
    }
  }

  protected onUpdate(t: number, deltaMs: number): void {
    const x = this.target.x;
    const y = this.target.y;

    const fadeAll = t < 0.35 ? t / 0.35 : t > 3.5 ? Math.max(0, (4.0 - t) / 0.5) : 1;

    // 1. Two Counter-Rotating Magical Rings on Ground
    const drawMagicRing = (rx: number, ry: number, rot: number, sides: number, color: number, alpha: number) => {
      this.bgGfx.lineStyle(2, color, alpha);
      this.bgGfx.strokeEllipse(x, y + 2, rx * 2, ry * 2);
      this.bgGfx.beginPath();
      for (let i = 0; i <= sides; i++) {
        const a = rot + (i / sides) * Math.PI * 2;
        const px = x + Math.cos(a) * rx;
        const py = y + 2 + Math.sin(a) * ry;
        if (i === 0) this.bgGfx.moveTo(px, py);
        else this.bgGfx.lineTo(px, py);
      }
      this.bgGfx.strokePath();
    };

    drawMagicRing(58, 25, t * 1.15, 6, 0x60a5fa, 0.78 * fadeAll);
    drawMagicRing(40, 17, -t * 1.85, 4, 0xc084fc, 0.85 * fadeAll);

    // 2. Central Arcane Orb above hand (gently sways with hand motion)
    const orbX = x + 22 + Math.sin(t * 2.1) * 5;
    const orbY = y - 106 + Math.cos(t * 2.6) * 4;

    if (t >= 0.3 && t <= 3.45) {
      const orbGrow = Math.min(1, (t - 0.3) / 0.65);
      const convergeBoost = t >= 2.9 ? 1 + ((t - 2.9) / 0.5) * 0.55 : 1;
      const r = 11 * orbGrow * convergeBoost;

      this.fgGfx.fillStyle(0x60a5fa, 0.32 * fadeAll);
      this.fgGfx.fillCircle(orbX, orbY, r * 2.1);
      this.fgGfx.fillStyle(0xa78bfa, 0.68 * fadeAll);
      this.fgGfx.fillCircle(orbX, orbY, r * 1.25);
      this.fgGfx.fillStyle(0xe0f2fe, 0.95 * fadeAll);
      this.fgGfx.fillCircle(orbX, orbY, r * 0.65);
    }

    // 3. Four Energy Spheres on Distinct Tilted Orbital Planes (0.6s -> 3.35s)
    if (t >= 0.6 && t <= 3.38) {
      const planes = [
        { tilt: 0.35, rx: 36, ry: 14, speed: 3.4, phase: 0, color: 0x60a5fa },
        { tilt: -0.45, rx: 32, ry: 16, speed: -3.9, phase: 1.5, color: 0xc084fc },
        { tilt: 1.05, rx: 38, ry: 12, speed: 4.3, phase: 3.1, color: 0x38bdf8 },
        { tilt: -1.1, rx: 30, ry: 15, speed: -3.2, phase: 4.6, color: 0x818cf8 },
      ];

      // Converge inward from 2.85s -> 3.35s
      const convergeT = t > 2.85 ? Math.min(1, (t - 2.85) / 0.5) : 0;
      const radiusFactor = 1 - convergeT * convergeT;
      const sphereCount = this.quality === 'LOW' ? 2 : planes.length;

      this.trailAccMs += deltaMs;
      const emitTrail = this.trailAccMs >= (this.quality === 'LOW' ? 160 : 75);
      if (emitTrail) this.trailAccMs = 0;

      for (let i = 0; i < sphereCount; i++) {
        const pl = planes[i];
        const a = t * pl.speed + pl.phase;
        const lx = Math.cos(a) * pl.rx * radiusFactor;
        const ly = Math.sin(a) * pl.ry * radiusFactor;
        const cosT = Math.cos(pl.tilt);
        const sinT = Math.sin(pl.tilt);
        const sx = orbX + lx * cosT - ly * sinT;
        const sy = orbY + lx * sinT + ly * cosT;

        // Draw faint orbital path ring
        this.fgGfx.lineStyle(1, pl.color, 0.22 * radiusFactor * fadeAll);
        this.fgGfx.beginPath();
        for (let step = 0; step <= 24; step++) {
          const pa = (step / 24) * Math.PI * 2;
          const ox = Math.cos(pa) * pl.rx * radiusFactor;
          const oy = Math.sin(pa) * pl.ry * radiusFactor;
          const wx = orbX + ox * cosT - oy * sinT;
          const wy = orbY + ox * sinT + oy * cosT;
          if (step === 0) this.fgGfx.moveTo(wx, wy);
          else this.fgGfx.lineTo(wx, wy);
        }
        this.fgGfx.strokePath();

        // Draw glowing energy sphere
        this.fgGfx.fillStyle(pl.color, 0.9);
        this.fgGfx.fillCircle(sx, sy, 4.8);
        this.fgGfx.fillStyle(0xffffff, 0.95);
        this.fgGfx.fillCircle(sx, sy, 2.2);

        // Curved sparkle trail
        if (emitTrail) {
          this.particles.spawn({
            texture: 'vfx_spark',
            x: sx,
            y: sy,
            scaleStart: 0.42,
            scaleEnd: 0.05,
            alphaStart: 0.8,
            alphaEnd: 0,
            tint: pl.color,
            blendMode: 'add',
            lifetimeMs: 360,
            depth: y + 60,
          });
        }
      }
    }

    // 4. Orb Dissolves into Crystalline Light Fragments (3.4s -> 4.0s)
    if (t >= 3.4 && !this.dissolved) {
      this.dissolved = true;
      const frags = this.particles.scaleCount(18);
      for (let i = 0; i < frags; i++) {
        const a = (i / frags) * Math.PI * 2;
        const sp = 35 + Math.random() * 55;
        this.particles.spawn({
          texture: 'vfx_spark',
          x: orbX,
          y: orbY,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 15,
          drag: 1.8,
          scaleStart: 0.72,
          scaleEnd: 0.08,
          alphaStart: 1,
          alphaEnd: 0,
          tint: i % 2 === 0 ? 0x93c5fd : 0xe879f9,
          blendMode: 'add',
          lifetimeMs: 650,
          depth: y + 85,
        });
      }
    }
  }
}

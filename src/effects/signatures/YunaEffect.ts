import { Character } from '@/characters/Character';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

interface WindPetal {
  startX: number;
  startY: number;
  phase: number;
  speedX: number;
  curveAmp: number;
  rot: number;
  rotSpeed: number;
  size: number;
  color: number;
  delay: number;
}

/**
 * YUNA — PETAL WALTZ (4.0s)
 * Elegant, peaceful wind simulation:
 * - Soft curved wind-ribbon streamlines sweep gracefully from the left side
 * - Flower petals enter from one side, curve smoothly around Yuna, then drift downward slowly
 * - Subtle warm golden sparkles accentuate the graceful turn
 */
export class YunaEffect extends BaseSignatureEffect {
  private petals: WindPetal[] = [];
  private sparkAccMs = 0;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 4000);

    const count = this.quality === 'LOW' ? 10 : this.quality === 'MEDIUM' ? 18 : 26;
    const palette = [0xfbcfe8, 0xf9a8d4, 0xfdf2f8, 0xfde68a];
    for (let i = 0; i < count; i++) {
      this.petals.push({
        startX: -145 - Math.random() * 55,
        startY: -95 + Math.random() * 80,
        phase: Math.random() * Math.PI * 2,
        speedX: 78 + Math.random() * 38,
        curveAmp: 16 + Math.random() * 18,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 3.2,
        size: 4.5 + Math.random() * 3.0,
        color: palette[i % palette.length],
        delay: (i / count) * 1.45,
      });
    }
  }

  protected onUpdate(t: number, deltaMs: number): void {
    const x = this.target.x;
    const y = this.target.y;

    // 1. Soft curved wind-ribbon streamlines sweeping across Yuna (0.2s -> 3.3s)
    if (t >= 0.2 && t <= 3.4) {
      const windFade = t < 0.7 ? (t - 0.2) / 0.5 : t > 2.8 ? Math.max(0, (3.4 - t) / 0.6) : 1;
      for (let r = 0; r < 3; r++) {
        const yBase = y - 35 - r * 26;
        const progress = ((t * 0.65 + r * 0.28) % 1.2) - 0.1;
        const startX = x - 135 + progress * 140;
        this.bgGfx.lineStyle(2, r === 1 ? 0xfde68a : 0xfbcfe8, 0.32 * windFade);
        this.bgGfx.beginPath();
        for (let s = 0; s <= 18; s++) {
          const u = s / 18;
          const px = startX + u * 115;
          const py = yBase + Math.sin(u * Math.PI * 2 + t * 2.4 + r) * 14;
          if (s === 0) this.bgGfx.moveTo(px, py);
          else this.bgGfx.lineTo(px, py);
        }
        this.bgGfx.strokePath();
      }
    }

    // 2. Petals entering from the left, curving around Yuna, and slowly drifting downward
    for (const p of this.petals) {
      if (t < p.delay) continue;
      const age = t - p.delay;
      const life = 2.6;
      if (age > life) continue;

      const u = age / life;
      // Gentle ease-out horizontal travel + curved wind swirl + slow downward float in final third
      const easeX = 1 - Math.pow(1 - u, 1.6);
      const localX = p.startX + easeX * (p.speedX * 2.75);
      const swirlY = Math.sin(u * Math.PI * 2.2 + p.phase) * p.curveAmp;
      const driftDown = u > 0.55 ? Math.pow((u - 0.55) / 0.45, 1.5) * 42 : 0;
      const localY = p.startY + swirlY + driftDown;

      const alpha = u < 0.15 ? u / 0.15 : u > 0.72 ? Math.max(0, (1 - u) / 0.28) : 0.92;
      const angle = p.rot + age * p.rotSpeed;

      // Alternate front/back layering for natural 3D wrap around Yuna
      const gfx = Math.sin(u * Math.PI * 2.2 + p.phase) > 0 ? this.fgGfx : this.bgGfx;
      const wx = x + localX;
      const wy = y + localY;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rx = p.size;
      const ry = p.size * 0.55;

      // Draw rotated graceful petal silhouette
      gfx.fillStyle(p.color, alpha);
      gfx.beginPath();
      gfx.moveTo(wx + cos * rx, wy + sin * rx);
      gfx.lineTo(wx - sin * ry, wy + cos * ry);
      gfx.lineTo(wx - cos * rx, wy - sin * rx);
      gfx.lineTo(wx + sin * ry, wy - cos * ry);
      gfx.closePath();
      gfx.fillPath();
    }

    // 3. Subtle warm golden sparkles
    this.sparkAccMs += deltaMs;
    if (this.sparkAccMs >= (this.quality === 'LOW' ? 320 : 180) && t < 3.4) {
      this.sparkAccMs = 0;
      this.particles.spawn({
        texture: 'vfx_spark',
        x,
        y,
        followTarget: this.target,
        offsetX: (Math.random() - 0.5) * 76,
        offsetY: -25 - Math.random() * 80,
        vx: 14,
        vy: -12,
        scaleStart: 0.45,
        scaleEnd: 0.08,
        alphaStart: 0.85,
        alphaEnd: 0,
        tint: 0xfde68a,
        blendMode: 'add',
        lifetimeMs: 850,
        depthOffset: 20,
      });
    }
  }
}

import { Character } from '@/characters/Character';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

/**
 * WONY — IDOL SHOWTIME (4.0s)
 * NO rotating petals. Theatrical K-pop concert stage production:
 * - Two diagonal sweeping spotlight cones illuminating Wony from above
 * - Sweeping colorful stage-light beams behind her
 * - Beat-synced pulsing 5-point stage stars
 * - Rising pink hearts on heart gesture (1.8s)
 * - Sparkling star-confetti pop on finishing pose (3.0s)
 */
export class WonyEffect extends BaseSignatureEffect {
  private heartsTriggered = false;
  private finaleTriggered = false;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 4000);
    if (this.quality !== 'LOW') {
      this.fgGfx.setBlendMode(Phaser.BlendModes.ADD);
    }
  }

  protected onUpdate(t: number): void {
    const x = this.target.x;
    const y = this.target.y;

    const fade = t < 0.3 ? t / 0.3 : t > 3.55 ? Math.max(0, (4.0 - t) / 0.45) : 1;
    // 4-beat rhythmic pulse (approx 158 BPM idol tempo)
    const beatPhase = (t * 2.6) % 1;
    const beatPulse = Math.pow(1 - beatPhase, 2);

    // 1. Two Diagonal Decorative Spotlight Cones illuminating Wony
    const sweep1 = Math.sin(t * 2.2) * 26;
    const sweep2 = Math.cos(t * 2.2) * 26;
    const lockFinale = t >= 2.9 ? 0.15 : 1;

    // Left magenta spotlight cone
    this.bgGfx.fillStyle(0xe879f9, (0.2 + beatPulse * 0.08) * fade);
    this.bgGfx.fillTriangle(
      x - 105,
      y - 195,
      x - 36 + sweep1 * lockFinale,
      y + 8,
      x + 34 + sweep1 * lockFinale,
      y + 8
    );

    // Right cyan-pink spotlight cone
    this.bgGfx.fillStyle(0x38bdf8, (0.18 + beatPulse * 0.08) * fade);
    this.bgGfx.fillTriangle(
      x + 105,
      y - 195,
      x - 34 + sweep2 * lockFinale,
      y + 8,
      x + 36 + sweep2 * lockFinale,
      y + 8
    );

    // Illuminated stage floor pool
    this.bgGfx.fillStyle(0xf472b6, (0.22 + beatPulse * 0.12) * fade);
    this.bgGfx.fillEllipse(x, y + 3, 96, 36);
    this.bgGfx.lineStyle(2.5, 0xfef08a, (0.55 + beatPulse * 0.35) * fade);
    this.bgGfx.strokeEllipse(x, y + 3, 96, 36);

    // 2. Rhythmic Pulsing 5-Point Stage Stars around backdrop
    const starPositions = [
      { ox: -54, oy: -115, color: 0xf472b6 },
      { ox: 56, oy: -120, color: 0xfacc15 },
      { ox: -66, oy: -62, color: 0x38bdf8 },
      { ox: 64, oy: -66, color: 0xe879f9 },
    ];
    const starCount = this.quality === 'LOW' ? 2 : starPositions.length;
    for (let i = 0; i < starCount; i++) {
      const sp = starPositions[i];
      const pulse = 0.65 + Math.abs(Math.sin(t * 4.5 + i * 1.1)) * 0.65;
      this.drawStar(x + sp.ox, y + sp.oy, 9 * pulse, 4 * pulse, sp.color, 0.9 * fade);
    }

    // 3. Pink Hearts on Heart Gesture (1.75s)
    if (t >= 1.75 && !this.heartsTriggered) {
      this.heartsTriggered = true;
      const count = this.particles.scaleCount(12);
      for (let i = 0; i < count; i++) {
        this.particles.spawn({
          texture: 'vfx_heart',
          x,
          y,
          followTarget: this.target,
          offsetX: (Math.random() - 0.5) * 56,
          offsetY: -86 - Math.random() * 18,
          vx: (Math.random() - 0.5) * 24,
          vy: -48 - Math.random() * 28,
          swayAmp: 8,
          swayFreq: 2,
          scaleStart: 0.65,
          scaleEnd: 1.0,
          alphaStart: 1,
          alphaEnd: 0,
          tint: i % 2 === 0 ? 0xf472b6 : 0xfb7185,
          blendMode: 'add',
          lifetimeMs: 1250,
          depthOffset: 65,
        });
      }
    }

    // 4. Star-Shaped Stage Confetti on Finishing Pose (3.0s)
    if (t >= 3.0 && !this.finaleTriggered) {
      this.finaleTriggered = true;
      const count = this.particles.scaleCount(18);
      const colors = [0xf472b6, 0xe879f9, 0xfacc15, 0x38bdf8];
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        this.particles.spawn({
          texture: 'vfx_star',
          x,
          y: y - 78,
          vx: Math.cos(a) * (70 + Math.random() * 55),
          vy: Math.sin(a) * 55 - 45,
          gravityY: 165,
          scaleStart: 0.8,
          scaleEnd: 0.18,
          alphaStart: 1,
          alphaEnd: 0,
          tint: colors[i % colors.length],
          blendMode: 'add',
          lifetimeMs: 950,
          depth: y + 80,
        });
      }
    }
  }

  private drawStar(cx: number, cy: number, outerR: number, innerR: number, color: number, alpha: number): void {
    this.fgGfx.fillStyle(color, alpha);
    this.fgGfx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) this.fgGfx.moveTo(px, py);
      else this.fgGfx.lineTo(px, py);
    }
    this.fgGfx.closePath();
    this.fgGfx.fillPath();
  }
}

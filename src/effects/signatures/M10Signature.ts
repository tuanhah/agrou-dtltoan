import Phaser from 'phaser';
import { Character } from '@/characters/Character';
import { FootballProp } from '@/effects/FootballProp';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

/**
 * M10 — SKYWARD TRIBUTE (4.0s)
 * NO CR7 jump or shockwave:
 * 0.0-0.8s: Football rolls smoothly in near M10's feet with sky-blue trail.
 * 0.8-1.8s: 4 controlled low football touches synchronized with footwork.
 * 1.8-2.5s: Ball settles at feet; soft overhead spotlight opens as M10 points skyward.
 * 2.5-3.3s: Sky-blue & white ribbons gently rise around M10 + subtle "10" + small golden stars.
 * 3.3-4.0s: Spotlight, stars, and football fade smoothly away.
 */
export class M10Signature extends BaseSignatureEffect {
  private ball: FootballProp;
  private numberText: Phaser.GameObjects.Text;
  private trailAccMs = 0;
  private starsSpawned = false;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 4000);
    this.ball = new FootballProp(scene, target.x + 85, target.y + 8);

    this.numberText = this.track(
      scene.add
        .text(target.x, target.y - 158, '10', {
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: '26px',
          fontStyle: 'bold',
          color: '#e0f2fe',
          stroke: '#0284c7',
          strokeThickness: 4,
        })
        .setOrigin(0.5)
        .setDepth(9680)
        .setVisible(false)
    );
  }

  protected onUpdate(t: number, deltaMs: number): void {
    const x = this.target.x;
    const y = this.target.y;

    // 1. Controlled Football Motion (0.0s -> 4.0s)
    let bx = x + 22;
    let by = y + 8;
    let bz = 0;
    let bRot = t * 5;
    const bAlpha = t > 3.55 ? Math.max(0, (4.0 - t) / 0.45) : 1;

    if (t < 0.8) {
      // Smooth pass arriving from right side to feet
      const u = t / 0.8;
      const ease = 1 - Math.pow(1 - u, 3);
      bx = x + 98 - ease * 76;
      by = y + 10 - Math.sin(u * Math.PI) * 5;
      bz = Math.abs(Math.sin(u * Math.PI * 2)) * 12 * (1 - u);
      bRot = -u * 10;
    } else if (t < 1.8) {
      // 4 crisp controlled touches alternating left/right foot
      const touchU = ((t - 0.8) / 1.0) * 4;
      const touchIdx = Math.floor(touchU);
      const frac = touchU - touchIdx;
      const side = touchIdx % 2 === 0 ? 1 : -1;
      bx = x + side * 16 * Math.cos(frac * Math.PI * 0.5) + (touchIdx % 2 === 0 ? 4 : -4);
      by = y + 10;
      bz = Math.sin(frac * Math.PI) * 28; // Believable parabolic juggle bounce
      bRot = t * 7 * side;
    } else {
      // Ball rests calmly beside M10's feet
      bx = x + 24;
      by = y + 9;
      bz = 0;
      bRot = 1.8 * 7;
    }

    this.ball.setPose(bx, by, bz, bRot, 0.92, bAlpha);

    // Smooth sky-blue ball motion trail during receive & touches
    if (t < 1.85) {
      this.trailAccMs += deltaMs;
      if (this.trailAccMs >= (this.quality === 'LOW' ? 130 : 65)) {
        this.trailAccMs = 0;
        const pos = this.ball.getBallPosition();
        this.particles.spawn({
          texture: 'vfx_spark',
          x: pos.x,
          y: pos.y,
          scaleStart: 0.45,
          scaleEnd: 0.08,
          alphaStart: 0.8,
          alphaEnd: 0,
          tint: 0x38bdf8,
          tintEnd: 0xffffff,
          blendMode: 'add',
          lifetimeMs: 360,
          depth: y + 50,
        });
      }
    }

    // 2. Soft Overhead Spotlight + Sky-Blue & White Rising Ribbons (1.8s -> 4.0s)
    if (t >= 1.8) {
      const ramp = Math.min(1, (t - 1.8) / 0.45);
      const fade = t > 3.35 ? Math.max(0, (4.0 - t) / 0.65) : 1;
      const alpha = ramp * fade;

      // Soft serene overhead spotlight
      this.bgGfx.fillStyle(0x7dd3fc, 0.16 * alpha);
      this.bgGfx.fillTriangle(x - 16, y - 220, x - 56, y + 8, x + 56, y + 8);
      this.bgGfx.fillStyle(0xe0f2fe, 0.18 * alpha);
      this.bgGfx.fillEllipse(x, y + 2, 92, 34);

      // Rising sky-blue & white sinuous ribbons (2.1s -> 3.85s)
      if (t >= 2.1) {
        const ribCount = this.quality === 'LOW' ? 2 : 4;
        for (let r = 0; r < ribCount; r++) {
          const isWhite = r % 2 === 1;
          const color = isWhite ? 0xffffff : 0x38bdf8;
          const phase = r * (Math.PI / 2);
          const rise = ((t - 2.1) * 58) % 130;

          this.fgGfx.lineStyle(3, color, 0.78 * alpha);
          this.fgGfx.beginPath();
          for (let s = 0; s <= 14; s++) {
            const u = s / 14;
            const py = y - rise * 0.5 - u * 105;
            const px = x + Math.sin(u * Math.PI * 2.5 + t * 3.0 + phase) * (30 + u * 10);
            if (s === 0) this.fgGfx.moveTo(px, py);
            else this.fgGfx.lineTo(px, py);
          }
          this.fgGfx.strokePath();
        }
      }

      // Subtle "10" overhead badge
      this.numberText.setVisible(t >= 2.25);
      this.numberText.setPosition(x, y - 156 - (t - 2.25) * 6);
      this.numberText.setAlpha(alpha * 0.92);

      // Small golden stars gently rising
      if (t >= 2.35 && !this.starsSpawned) {
        this.starsSpawned = true;
        const count = this.particles.scaleCount(12);
        for (let i = 0; i < count; i++) {
          this.particles.spawn({
            texture: 'vfx_star',
            x,
            y,
            followTarget: this.target,
            offsetX: (Math.random() - 0.5) * 76,
            offsetY: -35 - Math.random() * 85,
            vy: -32 - Math.random() * 24,
            swayAmp: 6,
            swayFreq: 1.5,
            scaleStart: 0.55,
            scaleEnd: 0.1,
            alphaStart: 0.95,
            alphaEnd: 0,
            tint: i % 3 === 0 ? 0xfacc15 : 0x7dd3fc,
            blendMode: 'add',
            lifetimeMs: 1200,
            depthOffset: 65,
          });
        }
      }
    }
  }

  public override destroy(): void {
    this.ball.destroy();
    super.destroy();
  }
}

import Phaser from 'phaser';
import { Character } from '@/characters/Character';
import { FootballProp } from '@/effects/FootballProp';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

/**
 * CR7 — HEADER INTO SIUUU (5.0s)
 * 0.0-0.6s: Cosmetic football appears high in air; CR7 takes short preparation steps.
 * 0.6-1.35s: CR7 jumps high and contacts the football cleanly with his forehead at 1.15s!
 * 1.15-2.1s: Football rockets away along a visible parabolic trajectory; CR7 lands naturally.
 * 2.1-2.6s: Two quick celebration steps.
 * 2.6-3.5s: Iconic high jump + controlled mid-air 360° spin.
 * 3.5-4.3s: Wide-stance landing -> golden ground shockwave, spotlight, red/gold burst & golden "7".
 * 4.3-5.0s: Holds finishing pose and returns smoothly to idle.
 */
export class CR7Signature extends BaseSignatureEffect {
  private ball: FootballProp;
  private numberText: Phaser.GameObjects.Text;
  private headerContactFired = false;
  private landBurstFired = false;
  private trailAccMs = 0;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 6000);
    if (this.quality !== 'LOW') {
      this.fgGfx.setBlendMode(Phaser.BlendModes.ADD);
    }

    this.ball = new FootballProp(scene, target.x + 85, target.y - 6);

    this.numberText = this.track(
      scene.add
        .text(target.x, target.y - 160, '7', {
          fontFamily: 'Inter, Impact, system-ui, sans-serif',
          fontSize: '34px',
          fontStyle: 'bold',
          color: '#facc15',
          stroke: '#991b1b',
          strokeThickness: 5,
        })
        .setOrigin(0.5)
        .setDepth(9680)
        .setVisible(false)
    );
  }

  protected onUpdate(t: number, deltaMs: number): void {
    const x = this.target.x;
    const y = this.target.y;

    // 1. Football aerial cross -> Forehead contact at t=1.45s -> Parabolic shot trajectory (0.0s -> 2.6s)
    if (t <= 2.65) {
      if (t < 1.45) {
        const u = t / 1.45;
        const bx = x + 150 * (1 - u);
        const by = y;
        const bz = 114 + Math.sin(u * Math.PI) * 60;
        this.ball.setPose(bx, by, bz, -t * 9, 0.92, Math.min(1, t / 0.25));
      } else {
        if (!this.headerContactFired) {
          this.headerContactFired = true;
          this.particles.spawn({
            texture: 'vfx_ring',
            x,
            y: y - 130,
            scaleStart: 0.2,
            scaleEnd: 1.15,
            alphaStart: 0.95,
            alphaEnd: 0,
            tint: 0xfacc15,
            blendMode: 'add',
            lifetimeMs: 320,
            depth: y + 70,
          });
        }
        const u = Math.min(1, (t - 1.45) / 1.15);
        const bx = x - u * 240;
        const by = y - u * 18;
        const bz = Math.max(0, 130 * (1 - u * u) + Math.sin(u * Math.PI) * 42);
        const alpha = u > 0.72 ? Math.max(0, (1 - u) / 0.28) : 1;
        this.ball.setPose(bx, by, bz, t * 24, 0.92, alpha);
      }

      // Ball trail
      this.trailAccMs += deltaMs;
      if (this.trailAccMs >= 55) {
        this.trailAccMs = 0;
        const pos = this.ball.getBallPosition();
        this.particles.spawn({
          texture: 'vfx_spark',
          x: pos.x,
          y: pos.y,
          scaleStart: 0.55,
          scaleEnd: 0.08,
          alphaStart: 0.9,
          alphaEnd: 0,
          tint: t >= 1.15 ? 0xfacc15 : 0xffffff,
          blendMode: 'add',
          lifetimeMs: 320,
          depth: y + 55,
        });
      }
    } else {
      this.ball.setVisible(false);
    }

    // 2. Mid-air SIUUU spin trail (3.0s -> 3.85s)
    if (t >= 3.0 && t <= 3.85) {
      const k = (t - 3.0) / 0.85;
      const arcY = y - 62 - Math.sin(k * Math.PI) * 36;
      this.fgGfx.lineStyle(3, 0xfacc15, Math.sin(k * Math.PI) * 0.85);
      this.fgGfx.strokeEllipse(x, arcY, 74, 22);
    }

    // 3. SIUUU Landing Impact Dust + Red & Gold Burst (3.85s)
    if (t >= 3.85 && !this.landBurstFired) {
      this.landBurstFired = true;
      const dustCount = this.particles.scaleCount(12);
      for (let i = 0; i < dustCount; i++) {
        const a = (i / dustCount) * Math.PI * 2;
        this.particles.spawn({
          texture: 'vfx_dust',
          x: x + Math.cos(a) * 18,
          y: y + Math.sin(a) * 8,
          vx: Math.cos(a) * 125,
          vy: Math.sin(a) * 48 - 14,
          drag: 3.0,
          scaleStart: 0.8,
          scaleEnd: 0.15,
          alphaStart: 0.9,
          alphaEnd: 0,
          tint: 0xfef3c7,
          lifetimeMs: 520,
          depth: y - 1,
        });
      }
      const celCount = this.particles.scaleCount(20);
      for (let i = 0; i < celCount; i++) {
        const a = (i / celCount) * Math.PI * 2;
        this.particles.spawn({
          texture: i % 2 === 0 ? 'vfx_star' : 'vfx_spark',
          x,
          y: y - 48,
          vx: Math.cos(a) * (75 + Math.random() * 60),
          vy: -85 - Math.random() * 85,
          gravityY: 200,
          scaleStart: 0.8,
          scaleEnd: 0.15,
          alphaStart: 1,
          alphaEnd: 0,
          tint: i % 2 === 0 ? 0xdc2626 : 0xfacc15,
          blendMode: 'add',
          lifetimeMs: 1050,
          depth: y + 60,
        });
      }
    }

    // 4. Golden Spotlight & Expanding Celebration Ground Shockwave (3.85s -> 5.9s)
    if (t >= 3.85) {
      const fade = t > 5.25 ? Math.max(0, (6.0 - t) / 0.75) : Math.min(1, (t - 3.85) / 0.25);
      this.bgGfx.fillStyle(0xfacc15, 0.2 * fade);
      this.bgGfx.fillTriangle(x - 18, y - 210, x - 68, y + 10, x + 68, y + 10);
      this.bgGfx.fillStyle(0xfde68a, 0.22 * fade);
      this.bgGfx.fillEllipse(x, y + 2, 110, 40);

      if (t <= 4.75) {
        const k = (t - 3.85) / 0.9;
        const ease = 1 - Math.pow(1 - k, 3);
        const rx = 24 + ease * 130;
        const ry = 10 + ease * 54;
        const a = (1 - k) * 0.95;
        this.bgGfx.lineStyle(5 * (1 - k * 0.5), 0xfacc15, a);
        this.bgGfx.strokeEllipse(x, y + 2, rx * 2, ry * 2);
        this.bgGfx.lineStyle(2.5, 0xdc2626, a * 0.85);
        this.bgGfx.strokeEllipse(x, y + 2, rx * 1.45, ry * 1.45);
      }

      if (t >= 3.95 && t <= 5.75) {
        const age = t - 3.95;
        const pop = Math.min(1, age / 0.22);
        const nFade = t > 5.25 ? Math.max(0, (5.75 - t) / 0.5) : 1;
        this.numberText.setVisible(true);
        this.numberText.setPosition(x, y - 162 - Math.sin(pop * Math.PI * 0.5) * 10);
        this.numberText.setScale(0.6 + pop * 0.55);
        this.numberText.setAlpha(nFade);
      } else {
        this.numberText.setVisible(false);
      }
    }
  }

  public override destroy(): void {
    this.ball.destroy();
    super.destroy();
  }
}

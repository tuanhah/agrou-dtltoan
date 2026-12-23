import { Character } from '@/characters/Character';
import { FootballProp } from '@/effects/FootballProp';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

/**
 * NEYMAR — SAMBA SHOWTIME (5.0s)
 * 0.0-1.0s: Two rapid football stepovers with neon yellow/green trails.
 * 1.0-2.0s: Playful rainbow flick — ball arcs high over Neymar's head in a parabola!
 * 2.0-3.5s: Original Samba dance + rhythmic pulsing yellow/green floor-light tiles.
 * 3.5-4.5s: Flowing green & yellow ribbons + musical-note particles + colorful confetti.
 * 4.5-5.0s: Smiling finishing pose and clean ball fadeout.
 */
export class NeymarSignature extends BaseSignatureEffect {
  private ball: FootballProp;
  private trailAccMs = 0;
  private noteAccMs = 0;
  private confettiFired = false;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 5000);
    this.ball = new FootballProp(scene, target.x, target.y + 12);
  }

  protected onUpdate(t: number, deltaMs: number): void {
    const x = this.target.x;
    const y = this.target.y;

    // 1. Football Stepovers (0-1s) -> Rainbow Flick Over Head (1-2s) -> Rhythmic Tap (2-5s)
    let bx = x;
    let by = y + 12;
    let bz = 0;
    let bRot = t * 6;
    const bAlpha = t > 4.55 ? Math.max(0, (5.0 - t) / 0.45) : 1;

    if (t < 1.0) {
      // Rapid stepover weave around the ball
      bx = x + Math.sin(t * Math.PI * 4) * 18;
      by = y + 12;
      bz = Math.abs(Math.sin(t * Math.PI * 4)) * 5;
      bRot = t * 10;
    } else if (t < 2.0) {
      // Iconic Rainbow Flick! High parabola arcing cleanly over Neymar's head
      const u = (t - 1.0) / 1.0;
      bx = x - 18 + u * 44;
      by = y + 10 - Math.sin(u * Math.PI) * 6;
      bz = Math.sin(u * Math.PI) * 138; // Arcs right over head!
      bRot = u * 18;
    } else {
      // Playful Samba rhythm bounce beside feet
      const bounce = Math.abs(Math.sin((t - 2.0) * Math.PI * 2.5));
      bx = x + 26;
      by = y + 11;
      bz = t < 4.3 ? bounce * 18 : 0;
      bRot = t * 5;
    }

    this.ball.setPose(bx, by, bz, bRot, 0.92, bAlpha);

    // Neon yellow/green ball trail during stepovers & rainbow flick
    if (t <= 2.1) {
      this.trailAccMs += deltaMs;
      if (this.trailAccMs >= (this.quality === 'LOW' ? 110 : 50)) {
        this.trailAccMs = 0;
        const pos = this.ball.getBallPosition();
        this.particles.spawn({
          texture: 'vfx_spark',
          x: pos.x,
          y: pos.y,
          scaleStart: 0.6,
          scaleEnd: 0.08,
          alphaStart: 0.95,
          alphaEnd: 0,
          tint: Math.random() > 0.5 ? 0xfacc15 : 0x22c55e,
          blendMode: 'add',
          lifetimeMs: 380,
          depth: y + 50,
        });
      }
    }

    // 2. Rhythmic Samba Floor-Light Tile Pattern (2.0s -> 4.7s)
    if (t >= 2.0 && t <= 4.8) {
      const fade = t < 2.3 ? (t - 2.0) / 0.3 : t > 4.4 ? Math.max(0, (4.8 - t) / 0.4) : 1;
      const segments = 8;
      const activeSeg = Math.floor(t * 7.5) % segments;
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 0.82) / segments) * Math.PI * 2;
        const lit = i === activeSeg || i === (activeSeg + 4) % segments;
        const color = i % 2 === 0 ? 0xfacc15 : 0x22c55e;
        this.bgGfx.lineStyle(lit ? 6 : 3, color, (lit ? 0.92 : 0.35) * fade);
        this.bgGfx.beginPath();
        for (let s = 0; s <= 6; s++) {
          const a = a0 + (a1 - a0) * (s / 6);
          const px = x + Math.cos(a) * 62;
          const py = y + 2 + Math.sin(a) * 26;
          if (s === 0) this.bgGfx.moveTo(px, py);
          else this.bgGfx.lineTo(px, py);
        }
        this.bgGfx.strokePath();
      }
    }

    // 3. Flowing Green & Yellow Samba Ribbons + Musical Notes (3.1s -> 4.65s)
    if (t >= 3.1 && t <= 4.75) {
      const fade = t < 3.4 ? (t - 3.1) / 0.3 : t > 4.4 ? Math.max(0, (4.75 - t) / 0.35) : 1;
      for (let r = 0; r < 3; r++) {
        const color = r % 2 === 0 ? 0xfacc15 : 0x22c55e;
        this.fgGfx.lineStyle(3.2, color, 0.85 * fade);
        this.fgGfx.beginPath();
        for (let s = 0; s <= 18; s++) {
          const u = s / 18;
          const a = t * 4.5 + u * Math.PI * 2 + r * 2.1;
          const px = x + Math.cos(a) * (46 + Math.sin(u * Math.PI) * 14);
          const py = y - 16 - u * 88 + Math.sin(a) * 10;
          if (s === 0) this.fgGfx.moveTo(px, py);
          else this.fgGfx.lineTo(px, py);
        }
        this.fgGfx.strokePath();
      }

      // Musical notes floating upward
      this.noteAccMs += deltaMs;
      if (this.noteAccMs >= (this.quality === 'LOW' ? 280 : 150)) {
        this.noteAccMs = 0;
        this.particles.spawn({
          texture: 'vfx_note',
          x,
          y,
          followTarget: this.target,
          offsetX: (Math.random() - 0.5) * 58,
          offsetY: -88,
          vy: -42,
          swayAmp: 8,
          swayFreq: 2,
          scaleStart: 0.7,
          scaleEnd: 0.95,
          alphaStart: 1,
          alphaEnd: 0,
          tint: Math.random() > 0.5 ? 0xfacc15 : 0x4ade80,
          lifetimeMs: 950,
          depthOffset: 75,
        });
      }

      // Colorful carnival confetti burst at 3.55s
      if (t >= 3.55 && !this.confettiFired) {
        this.confettiFired = true;
        const count = this.particles.scaleCount(22);
        const colors = [0xfacc15, 0x22c55e, 0x38bdf8, 0xf472b6, 0xf97316];
        for (let i = 0; i < count; i++) {
          this.particles.spawn({
            texture: 'vfx_confetti',
            x: x + (Math.random() - 0.5) * 32,
            y: y - 105,
            vx: (Math.random() - 0.5) * 180,
            vy: -135 - Math.random() * 110,
            gravityY: 250,
            angularVelocity: (Math.random() - 0.5) * 12,
            scaleStart: 0.85,
            scaleEnd: 0.45,
            alphaStart: 1,
            alphaEnd: 0,
            tint: colors[i % colors.length],
            lifetimeMs: 1150,
            depth: y + 85,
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

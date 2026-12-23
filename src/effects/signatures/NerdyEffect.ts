import Phaser from 'phaser';
import { Character } from '@/characters/Character';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

interface MathPop {
  text: Phaser.GameObjects.Text;
  angle: number;
  speed: number;
  shown: boolean;
}

/**
 * NERDY — BRILLIANT IDEA (2.5s)
 * NO energy shockwaves. Pure comic storytelling sequence:
 * 0.0-0.9s: Three comic "?" symbols orbit Nerdy's head + diagonal glasses glint flash.
 * 0.9-1.25s: Comic light bulb switches ON above head with 8 synchronized light rays.
 * 1.15-2.5s: Mathematical symbols (π, ∑, ∞, √, E=mc²) and golden stars pop outward!
 */
export class NerdyEffect extends BaseSignatureEffect {
  private qMarks: Phaser.GameObjects.Text[] = [];
  private mathPops: MathPop[] = [];
  private starsBurst = false;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 2500);

    // 3 orbiting comic "?" marks
    for (let i = 0; i < 3; i++) {
      const q = this.track(
        scene.add
          .text(target.x, target.y - 110, '?', {
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: '18px',
            fontStyle: 'bold',
            color: '#fbbf24',
            stroke: '#78350f',
            strokeThickness: 3,
          })
          .setOrigin(0.5)
          .setDepth(9600)
      );
      this.qMarks.push(q);
    }

    // Popping math symbols
    const symbols = ['π', '∑', '∞', '√', 'E=mc²'];
    symbols.forEach((sym, i) => {
      const txt = this.track(
        scene.add
          .text(target.x, target.y - 120, sym, {
            fontFamily: 'Georgia, serif',
            fontSize: sym.length > 2 ? '12px' : '16px',
            fontStyle: 'bold',
            color: i % 2 === 0 ? '#38bdf8' : '#fef08a',
            stroke: '#0f172a',
            strokeThickness: 3,
          })
          .setOrigin(0.5)
          .setDepth(9620)
          .setVisible(false)
      );
      const angle = -Math.PI * 0.88 + (i / (symbols.length - 1)) * Math.PI * 0.76;
      this.mathPops.push({ text: txt, angle, speed: 52 + (i % 2) * 14, shown: false });
    });
  }

  protected onUpdate(t: number): void {
    const x = this.target.x;
    const y = this.target.y;

    // 1. Orbiting "?" symbols (0.0s -> 0.92s)
    if (t < 0.95) {
      const alpha = t > 0.78 ? Math.max(0, (0.95 - t) / 0.17) : Math.min(1, t / 0.2);
      this.qMarks.forEach((q, i) => {
        const a = t * 5.2 + (i * Math.PI * 2) / 3;
        q.setVisible(true);
        q.setPosition(x + Math.cos(a) * 34, y - 112 + Math.sin(a) * 12);
        q.setAlpha(alpha);
        q.setScale(0.85 + Math.sin(a) * 0.2);
      });
    } else {
      this.qMarks.forEach((q) => q.setVisible(false));
    }

    // 2. Diagonal Glasses Shine Flash (0.55s -> 0.88s)
    if (t >= 0.55 && t <= 0.88) {
      const k = Math.sin(((t - 0.55) / 0.33) * Math.PI);
      const gx = x + 6;
      const gy = y - 86;
      this.fgGfx.lineStyle(3, 0xffffff, k * 0.95);
      this.fgGfx.lineBetween(gx - 12 * k, gy - 12 * k, gx + 12 * k, gy + 12 * k);
      this.fgGfx.lineBetween(gx + 10 * k, gy - 10 * k, gx - 10 * k, gy + 10 * k);
    }

    // 3. Comic Light Bulb Switching ON (0.92s -> 2.4s)
    if (t >= 0.92) {
      const age = t - 0.92;
      const pop = Math.min(1, age / 0.18);
      const fade = t > 2.15 ? Math.max(0, (2.5 - t) / 0.35) : 1;
      const bx = x;
      const by = y - 142 - Math.sin(Math.min(1, age / 0.25) * Math.PI * 0.5) * 6;
      const r = 13 * (0.6 + 0.4 * pop);

      // Warm radial glow
      this.fgGfx.fillStyle(0xfef08a, 0.32 * fade);
      this.fgGfx.fillCircle(bx, by, r * 2.2);

      // 8 synchronized comic light rays flashing ON
      if (age < 1.15) {
        const rayPulse = 0.75 + Math.sin(age * 24) * 0.25;
        this.fgGfx.lineStyle(2.5, 0xfacc15, 0.95 * fade);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          this.fgGfx.lineBetween(
            bx + Math.cos(a) * (r + 5),
            by + Math.sin(a) * (r + 5),
            bx + Math.cos(a) * (r + 14 * rayPulse),
            by + Math.sin(a) * (r + 14 * rayPulse)
          );
        }
      }

      // Bulb glass & screw base
      this.fgGfx.fillStyle(0xfef08a, fade);
      this.fgGfx.lineStyle(2.2, 0x92400e, fade);
      this.fgGfx.fillCircle(bx, by, r);
      this.fgGfx.strokeCircle(bx, by, r);
      this.fgGfx.fillStyle(0x94a3b8, fade);
      this.fgGfx.fillRoundedRect(bx - 5, by + r - 1, 10, 7, 2);
      this.fgGfx.strokeRoundedRect(bx - 5, by + r - 1, 10, 7, 2);
    }

    // 4. Mathematical Symbols & Stars Pop Outward (1.05s -> 2.5s)
    if (t >= 1.05) {
      const age = t - 1.05;
      const fade = t > 2.15 ? Math.max(0, (2.5 - t) / 0.35) : 1;
      const ease = 1 - Math.pow(1 - Math.min(1, age / 0.75), 3);

      this.mathPops.forEach((m) => {
        m.text.setVisible(true);
        const dist = 26 + ease * m.speed;
        m.text.setPosition(
          x + Math.cos(m.angle) * dist,
          y - 124 + Math.sin(m.angle) * dist * 0.85
        );
        m.text.setAlpha(fade);
        m.text.setScale(0.55 + Math.min(1, age / 0.2) * 0.55);
      });

      if (!this.starsBurst) {
        this.starsBurst = true;
        const count = this.particles.scaleCount(8);
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          this.particles.spawn({
            texture: 'vfx_star',
            x,
            y: y - 135,
            vx: Math.cos(a) * 62,
            vy: Math.sin(a) * 48 - 10,
            drag: 2.2,
            scaleStart: 0.65,
            scaleEnd: 0.12,
            alphaStart: 1,
            alphaEnd: 0,
            tint: i % 2 === 0 ? 0xfacc15 : 0x38bdf8,
            blendMode: 'add',
            lifetimeMs: 850,
            depth: y + 120,
          });
        }
      }
    }
  }
}

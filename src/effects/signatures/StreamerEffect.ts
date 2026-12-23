import Phaser from 'phaser';
import { Character } from '@/characters/Character';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

interface PopBubble {
  container: Phaser.GameObjects.Container;
  spawnAt: number;
  offsetX: number;
  baseY: number;
  duration: number;
  shown: boolean;
}

interface FloatingEmoji {
  text: Phaser.GameObjects.Text;
  spawnAt: number;
  offsetX: number;
  vx: number;
  vy: number;
  age: number;
  active: boolean;
}

/**
 * STREAMER — STREAMER HYPE (3.0s)
 * NO magical aura. Pure UI-style streaming overlay:
 * - Pulsing cyan headphone sound-wave arcs
 * - Sequential elastic-bounce speech bubbles: "GG!", "LET'S GO!", "HAHA!"
 * - Live ticking digital reaction counter ("🔥 +128")
 * - Bouncing reaction emojis on distinct parabolic trajectories
 */
export class StreamerEffect extends BaseSignatureEffect {
  private bubbles: PopBubble[] = [];
  private emojis: FloatingEmoji[] = [];
  private counterContainer: Phaser.GameObjects.Container;
  private counterText: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 3000);

    // 1. Sequential UI speech bubbles
    const specs = [
      { text: 'GG!', spawnAt: 0.15, offsetX: -52, baseY: -130, bg: 0x0ea5e9 },
      { text: "LET'S GO!", spawnAt: 0.8, offsetX: 54, baseY: -152, bg: 0x8b5cf6 },
      { text: 'HAHA!', spawnAt: 1.45, offsetX: -38, baseY: -168, bg: 0x10b981 },
    ];
    for (const s of specs) {
      const c = this.track(this.createSpeechBubble(s.text, s.bg));
      c.setVisible(false);
      c.setDepth(9600);
      this.bubbles.push({
        container: c,
        spawnAt: s.spawnAt,
        offsetX: s.offsetX,
        baseY: s.baseY,
        duration: 1.35,
        shown: false,
      });
    }

    // 2. Digital live reaction counter badge
    this.counterContainer = this.track(scene.add.container(target.x + 56, target.y - 88));
    this.counterContainer.setDepth(9550);
    const pill = scene.add.graphics();
    pill.fillStyle(0x0f172a, 0.9);
    pill.lineStyle(2, 0x22d3ee, 0.95);
    pill.fillRoundedRect(-40, -13, 80, 26, 12);
    pill.strokeRoundedRect(-40, -13, 80, 26, 12);
    this.counterText = scene.add
      .text(0, 0, '🔥 +1', {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#67e8f9',
      })
      .setOrigin(0.5);
    this.counterContainer.add([pill, this.counterText]);

    // 3. Parabolic bouncing reaction emojis
    const emojiList = ['🔥', '🎮', '⭐', '😂', '👍', '🎉'];
    const count = this.quality === 'LOW' ? 3 : emojiList.length;
    for (let i = 0; i < count; i++) {
      const txt = this.track(
        scene.add
          .text(target.x, target.y - 85, emojiList[i], { fontSize: '18px' })
          .setOrigin(0.5)
          .setDepth(9580)
          .setVisible(false)
      );
      this.emojis.push({
        text: txt,
        spawnAt: 0.35 + i * 0.32,
        offsetX: (i % 2 === 0 ? -1 : 1) * (18 + (i * 7) % 24),
        vx: (i % 2 === 0 ? -1 : 1) * (28 + i * 8),
        vy: -125 - (i % 3) * 28,
        age: 0,
        active: false,
      });
    }
  }

  private createSpeechBubble(label: string, accent: number): Phaser.GameObjects.Container {
    const c = this.scene.add.container(0, 0);
    const txt = this.scene.add
      .text(0, 0, label, {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);
    const w = Math.max(46, txt.width + 18);
    const h = 24;
    const bg = this.scene.add.graphics();
    bg.fillStyle(accent, 0.96);
    bg.lineStyle(2, 0xffffff, 0.95);
    bg.fillRoundedRect(-w / 2, -h / 2, w, h, 8);
    bg.strokeRoundedRect(-w / 2, -h / 2, w, h, 8);
    bg.fillTriangle(-4, h / 2 - 1, 4, h / 2 - 1, 0, h / 2 + 6);
    c.add([bg, txt]);
    return c;
  }

  protected onUpdate(t: number, deltaMs: number): void {
    const x = this.target.x;
    const y = this.target.y;
    const dt = deltaMs / 1000;

    // 1. Headphone sound-wave arcs pulsing left & right of head
    const headY = y - 92;
    for (let wave = 0; wave < 2; wave++) {
      const phase = (t * 2.4 + wave * 0.5) % 1;
      const r = 16 + phase * 24;
      const alpha = (1 - phase) * 0.9;
      this.fgGfx.lineStyle(2.5, wave === 0 ? 0x22d3ee : 0xa855f7, alpha);
      // Right sound arc
      this.fgGfx.beginPath();
      this.fgGfx.arc(x + 18, headY, r, -0.55, 0.55, false);
      this.fgGfx.strokePath();
      // Left sound arc
      this.fgGfx.beginPath();
      this.fgGfx.arc(x - 18, headY, r, Math.PI - 0.55, Math.PI + 0.55, false);
      this.fgGfx.strokePath();
    }

    // 2. Elastic-bounce UI chat bubbles
    for (const b of this.bubbles) {
      if (t < b.spawnAt) continue;
      const age = t - b.spawnAt;
      if (age > b.duration) {
        b.container.setVisible(false);
        continue;
      }
      b.container.setVisible(true);
      const pop = Math.min(1, age / 0.28);
      const elastic = pop < 1 ? 1 + Math.sin(pop * Math.PI * 1.5) * 0.25 * (1 - pop) : 1;
      const fade = age > b.duration - 0.3 ? Math.max(0, (b.duration - age) / 0.3) : 1;
      b.container.setPosition(x + b.offsetX, y + b.baseY - age * 14);
      b.container.setScale(pop * elastic);
      b.container.setAlpha(fade);
    }

    // 3. Live digital hype counter ticking up
    const countVal = Math.min(999, Math.floor(12 + Math.pow(t / 2.6, 1.8) * 188));
    this.counterText.setText(`🔥 +${countVal}`);
    const counterAlpha = t > 2.6 ? Math.max(0, (3.0 - t) / 0.4) : Math.min(1, t / 0.25);
    this.counterContainer.setPosition(x + 58, y - 78 - Math.sin(t * 7) * 4);
    this.counterContainer.setAlpha(counterAlpha);

    // 4. Bouncing reaction emojis on parabolic arcs
    for (const em of this.emojis) {
      if (t < em.spawnAt) continue;
      if (!em.active) {
        em.active = true;
        em.text.setVisible(true);
        em.text.setPosition(x + em.offsetX, y - 82);
      }
      em.age += dt;
      em.vy += 210 * dt;
      em.text.x += em.vx * dt;
      em.text.y += em.vy * dt;
      const alpha = Math.max(0, 1 - em.age / 1.15);
      em.text.setAlpha(alpha);
      em.text.setScale(0.75 + Math.sin(Math.min(1, em.age / 0.2) * Math.PI * 0.5) * 0.35);
      if (alpha <= 0.01) em.text.setVisible(false);
    }
  }
}

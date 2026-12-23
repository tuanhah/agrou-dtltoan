import Phaser from 'phaser';
import { Character } from '@/characters/Character';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

/**
 * NOVA — CYBER HOLOGRAM (3.5s)
 * NO traditional magic particles. Pure futuristic sci-fi UI & scan:
 * - Multiple transparent holographic panels open sequentially in front of Nova's hand
 * - Horizontal neon cyan scanning beam passes cleanly over Nova's silhouette
 * - Intermittent digital glitch fragments distort ONLY the holographic panels (never Nova's sprite!)
 * - Live holographic progress indicator ("SCAN 0% -> 100%") completes
 * - Hologram collapses into neon digital pixel fragments at 2.9s
 */
export class NovaEffect extends BaseSignatureEffect {
  private hudLabel: Phaser.GameObjects.Text;
  private collapsed = false;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 3500);
    if (this.quality !== 'LOW') {
      this.fgGfx.setBlendMode(Phaser.BlendModes.ADD);
    }

    this.hudLabel = this.track(
      scene.add
        .text(target.x + 56, target.y - 118, 'SCAN 0%', {
          fontFamily: 'ui-monospace, Consolas, monospace',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#67e8f9',
          backgroundColor: 'rgba(8, 47, 73, 0.72)',
          padding: { x: 4, y: 2 },
        })
        .setOrigin(0.5)
        .setDepth(9650)
        .setVisible(false)
    );
  }

  protected onUpdate(t: number): void {
    const x = this.target.x;
    const y = this.target.y;

    // 1. Subtle Cyber Grid Floor Ring (0.15s -> 2.95s)
    if (t >= 0.15 && t <= 2.95) {
      const a = t < 0.35 ? (t - 0.15) / 0.2 : t > 2.75 ? (2.95 - t) / 0.2 : 0.75;
      this.bgGfx.lineStyle(1.8, 0x22d3ee, a);
      this.bgGfx.strokeEllipse(x, y + 2, 92, 34);
      // Grid cross lines inside floor ellipse
      this.bgGfx.lineStyle(1, 0xc084fc, a * 0.55);
      this.bgGfx.lineBetween(x - 42, y + 2, x + 42, y + 2);
      this.bgGfx.lineBetween(x, y - 14, x, y + 18);
    }

    // 2. Three Transparent Holographic Panels opening sequentially (0.2s -> 2.95s)
    if (t >= 0.2 && t <= 2.95) {
      // Digital glitch jitter ONLY on the holographic panels (never touching target sprite!)
      const glitchActive = this.quality !== 'LOW' && Math.sin(t * 47) > 0.88;
      const gx = glitchActive ? (Math.sin(t * 130) > 0 ? 5 : -5) : 0;

      const panels = [
        { spawn: 0.2, ox: 54, oy: -102, w: 54, h: 36, color: 0x22d3ee },
        { spawn: 0.5, ox: -54, oy: -86, w: 46, h: 30, color: 0xc084fc },
        { spawn: 0.8, ox: 56, oy: -58, w: 48, h: 22, color: 0x38bdf8 },
      ];

      for (let i = 0; i < panels.length; i++) {
        const p = panels[i];
        if (t < p.spawn) continue;
        const openT = Math.min(1, (t - p.spawn) / 0.22);
        const closeT = t > 2.75 ? Math.max(0, (2.95 - t) / 0.2) : 1;
        const s = openT * closeT;
        const pw = p.w * s;
        const ph = p.h * s;
        const px = x + p.ox + (i === 0 ? gx : -gx * 0.5) - pw / 2;
        const py = y + p.oy - ph / 2;

        // Translucent cyber panel fill + wireframe border
        this.fgGfx.fillStyle(p.color, 0.16 * closeT);
        this.fgGfx.fillRect(px, py, pw, ph);
        this.fgGfx.lineStyle(1.6, p.color, 0.9 * closeT);
        this.fgGfx.strokeRect(px, py, pw, ph);

        // Mini data bars inside panels
        if (openT > 0.8) {
          this.fgGfx.fillStyle(p.color, 0.72 * closeT);
          for (let bar = 0; bar < 4; bar++) {
            const bw = (pw - 10) * (0.35 + ((Math.sin(t * 6 + bar * 1.7 + i) + 1) * 0.3));
            this.fgGfx.fillRect(px + 5, py + 5 + bar * 6, bw, 3);
          }
        }
      }

      // Glitch scanline fragment bars on hologram
      if (glitchActive) {
        this.fgGfx.fillStyle(0x22d3ee, 0.65);
        this.fgGfx.fillRect(x + 28, y - 108 + (Math.floor(t * 40) % 24), 48, 3);
        this.fgGfx.fillStyle(0xc084fc, 0.65);
        this.fgGfx.fillRect(x - 74, y - 92 + (Math.floor(t * 33) % 20), 40, 2.5);
      }

      // Progress indicator ("SCAN 0% -> 100%" -> "OK 100%")
      const scanPct = Math.min(100, Math.max(0, Math.round(((t - 0.7) / 1.85) * 100)));
      this.hudLabel.setVisible(t >= 0.45);
      this.hudLabel.setPosition(x + 54 + gx, y - 128);
      this.hudLabel.setText(scanPct >= 100 ? 'SCAN 100% ✓' : `SCAN ${scanPct}%`);
      this.hudLabel.setAlpha(t > 2.75 ? Math.max(0, (2.95 - t) / 0.2) : 1);

      // Progress bar beneath text
      const barW = 50;
      this.fgGfx.fillStyle(0x0f172a, 0.8);
      this.fgGfx.fillRect(x + 29, y - 118, barW, 4);
      this.fgGfx.fillStyle(scanPct >= 100 ? 0x34d399 : 0x22d3ee, 0.95);
      this.fgGfx.fillRect(x + 29, y - 118, (barW * scanPct) / 100, 4);
    } else {
      this.hudLabel.setVisible(false);
    }

    // 3. Horizontal Neon Cyan Scanning Beam sweeping over Nova (0.85s -> 2.45s)
    if (t >= 0.85 && t <= 2.45) {
      const u = (t - 0.85) / 1.6;
      const sweep = u < 0.5 ? u * 2 : (1 - u) * 2; // Down then up
      const beamY = y - 118 + sweep * 116;

      this.fgGfx.fillStyle(0x22d3ee, 0.22);
      this.fgGfx.fillRect(x - 36, beamY - 6, 72, 12);
      this.fgGfx.lineStyle(2.8, 0x67e8f9, 0.98);
      this.fgGfx.lineBetween(x - 40, beamY, x + 40, beamY);
    }

    // 4. Hologram Collapses into Digital Pixel Fragments (2.9s)
    if (t >= 2.9 && !this.collapsed) {
      this.collapsed = true;
      const count = this.particles.scaleCount(20);
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        this.particles.spawn({
          texture: i % 3 === 0 ? 'vfx_cyber' : 'vfx_pixel',
          x: x + side * (30 + Math.random() * 34),
          y: y - 55 - Math.random() * 58,
          vx: (Math.random() - 0.5) * 75,
          vy: -35 - Math.random() * 45,
          drag: 1.6,
          scaleStart: 0.7,
          scaleEnd: 0.1,
          alphaStart: 1,
          alphaEnd: 0,
          tint: i % 2 === 0 ? 0x22d3ee : 0xc084fc,
          blendMode: 'add',
          lifetimeMs: 580,
          depth: y + 80,
        });
      }
    }
  }
}

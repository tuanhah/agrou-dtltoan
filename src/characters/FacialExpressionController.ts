import Phaser from 'phaser';
import { FacialExpression } from './CharacterAnimator';

/**
 * Shared non-destructive facial expression overlay controller.
 * Renders crisp chibi emotion accents calibrated to the character's head space
 * (local bodyPivot coordinates: feet = 0, head center ≈ -164, temple ≈ -194)
 * so every character clearly communicates expressions even with VFX disabled,
 * without painting opaque shapes over their original face art.
 */
export class FacialExpressionController {
  private lastExpression: FacialExpression = 'neutral';

  public reset(): void {
    this.lastExpression = 'neutral';
  }

  public render(
    g: Phaser.GameObjects.Graphics,
    expr: FacialExpression,
    timeMs: number,
    force = false
  ): void {
    const isAnimated = expr === 'cry' || expr === 'laugh' || expr === 'angry';
    if (!force && !isAnimated && expr === this.lastExpression) return;
    this.lastExpression = expr;
    g.clear();

    if (expr === 'neutral' || expr === 'blink' || expr === 'talk') return;

    switch (expr) {
      case 'happy': {
        // Warm rosy cheek blushes + tiny joy glint beside temple
        g.fillStyle(0xfb7185, 0.34);
        g.fillEllipse(-24, -148, 14, 7);
        g.fillEllipse(24, -148, 14, 7);
        g.fillStyle(0xfef08a, 0.92);
        g.fillCircle(42, -190, 3.2);
        break;
      }

      case 'laugh': {
        // Rosy cheeks + energetic comic laugh ticks near temple
        g.fillStyle(0xfb7185, 0.42);
        g.fillEllipse(-24, -148, 16, 8);
        g.fillEllipse(24, -148, 16, 8);
        const pulse = Math.sin(timeMs * 0.02) * 3;
        g.lineStyle(2.6, 0xfbbf24, 0.95);
        g.lineBetween(40, -194 + pulse, 50, -200 + pulse);
        g.lineBetween(43, -184 + pulse, 53, -186 + pulse);
        break;
      }

      case 'angry': {
        // Classic anime anger vein mark 💢 + flushed cheeks
        g.fillStyle(0xef4444, 0.28);
        g.fillEllipse(-23, -148, 15, 8);
        g.fillEllipse(23, -148, 15, 8);
        const pulse = 1 + Math.sin(timeMs * 0.022) * 0.14;
        g.lineStyle(2.8, 0xef4444, 0.96);
        const ax = 40;
        const ay = -194;
        const r = 4.2 * pulse;
        g.beginPath();
        g.arc(ax - 5 * pulse, ay - 5 * pulse, r, 0, Math.PI * 0.5, false);
        g.strokePath();
        g.beginPath();
        g.arc(ax + 5 * pulse, ay - 5 * pulse, r, Math.PI * 0.5, Math.PI, false);
        g.strokePath();
        g.beginPath();
        g.arc(ax - 5 * pulse, ay + 5 * pulse, r, -Math.PI * 0.5, 0, false);
        g.strokePath();
        g.beginPath();
        g.arc(ax + 5 * pulse, ay + 5 * pulse, r, Math.PI, Math.PI * 1.5, false);
        g.strokePath();
        break;
      }

      case 'cry': {
        // Subtle watery eye shimmer + gentle glistening teardrop (never oversized)
        const dropOffset = ((timeMs * 0.018) % 14);
        g.fillStyle(0x7dd3fc, 0.72);
        g.fillEllipse(-16, -153, 8, 3.5);
        g.fillEllipse(16, -153, 8, 3.5);
        g.fillStyle(0x38bdf8, 0.9);
        g.fillCircle(19, -148 + dropOffset, 2.8);
        g.fillCircle(-19, -145 + ((dropOffset + 7) % 14), 2.4);
        break;
      }

      case 'shocked': {
        // Disappointed / shocked sweat drop at temple
        g.fillStyle(0x38bdf8, 0.92);
        g.lineStyle(1.8, 0x0c4a6e, 0.9);
        g.fillCircle(42, -182, 5);
        g.fillTriangle(37, -183, 47, -183, 42, -195);
        break;
      }

      case 'thinking': {
        // Subtle thoughtful dots rising from temple
        g.fillStyle(0xfbbf24, 0.92);
        g.fillCircle(38, -186, 2.8);
        g.fillCircle(45, -195, 3.8);
        break;
      }

      default:
        break;
    }
  }
}

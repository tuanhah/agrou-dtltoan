import { Character } from '@/characters/Character';
import { getCharacterDefinition } from '@/characters/CharacterRegistry';
import { FootballProp } from '@/effects/FootballProp';
import { ParticleManager } from '@/effects/ParticleManager';
import { BaseSignatureEffect } from './SignatureEffectBase';

/**
 * R Key — Cosmetic Football Freestyle (2.2s)
 * Adapts juggling/trick trajectory to each Football Legend (CR7 power juggle, M10 tight control, Neymar rainbow flick).
 */
export class FootballFreestyleEffect extends BaseSignatureEffect {
  private ball: FootballProp;
  private trailAccMs = 0;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 2200);
    this.ball = new FootballProp(scene, target.x + 20, target.y + 10);
  }

  protected onUpdate(t: number, deltaMs: number): void {
    const x = this.target.x;
    const y = this.target.y;
    const def = getCharacterDefinition(this.target.characterId);
    const alpha = t > 1.85 ? Math.max(0, (2.2 - t) / 0.35) : 1;

    let bx = x + 20;
    let by = y + 10;
    let bz = 0;

    if (this.target.characterId === 'neymar') {
      // Playful rainbow flick + tight catch
      const u = (t % 1.1) / 1.1;
      bx = x + Math.sin(u * Math.PI * 2) * 26;
      bz = Math.sin(u * Math.PI) * 115;
    } else if (this.target.characterId === 'm10') {
      // Tight close-control dribbling & quick low touches
      const u = (t * 2.5) % 1;
      bx = x + Math.sin(t * 7.5) * 18;
      bz = Math.sin(u * Math.PI) * 32;
    } else {
      // CR7 athletic high knee/foot juggles
      const u = (t * 1.8) % 1;
      bx = x + 22;
      bz = Math.sin(u * Math.PI) * 68;
    }

    this.ball.setPose(bx, by, bz, t * 11, 0.92, alpha);

    this.trailAccMs += deltaMs;
    if (this.trailAccMs >= 70) {
      this.trailAccMs = 0;
      const pos = this.ball.getBallPosition();
      this.particles.spawn({
        texture: 'vfx_spark',
        x: pos.x,
        y: pos.y,
        scaleStart: 0.45,
        scaleEnd: 0.08,
        alphaStart: 0.85,
        alphaEnd: 0,
        tint: def.primaryVfxColor,
        tintEnd: def.secondaryVfxColor,
        blendMode: 'add',
        lifetimeMs: 320,
        depth: y + 50,
      });
    }
  }

  public override destroy(): void {
    this.ball.destroy();
    super.destroy();
  }
}

/**
 * T Key — Cosmetic Football Shot (1.3s)
 * CR7: straight power thunderbolt, M10: curved finesse arc, Neymar: flair chip/trivela.
 */
export class FootballShotEffect extends BaseSignatureEffect {
  private ball: FootballProp;
  private dirX: number;
  private dirY: number;
  private startX: number;
  private startY: number;
  private trailAccMs = 0;

  constructor(scene: Phaser.Scene, particles: ParticleManager, target: Character) {
    super(scene, particles, target, 1300);
    const vec = dirToVector(target.direction);
    this.dirX = vec.x;
    this.dirY = vec.y;
    this.startX = target.x + this.dirX * 18;
    this.startY = target.y + this.dirY * 10 + 6;
    this.ball = new FootballProp(scene, this.startX, this.startY);
  }

  protected onUpdate(t: number, deltaMs: number): void {
    const def = getCharacterDefinition(this.target.characterId);
    const kickT = Math.max(0, (t - 0.22) / 1.05);
    const u = Math.min(1, kickT);

    // Perpendicular vector for M10's curved shot & Neymar's flair bend
    const perpX = -this.dirY;
    const perpY = this.dirX;
    const curveAmp =
      this.target.characterId === 'm10' ? 48 : this.target.characterId === 'neymar' ? -36 : 0;
    const speedDist = this.target.characterId === 'cr7' ? 250 : 210;

    const travel = 1 - Math.pow(1 - u, 1.5);
    const bx = this.startX + this.dirX * speedDist * travel + perpX * Math.sin(u * Math.PI) * curveAmp;
    const by = this.startY + this.dirY * speedDist * travel + perpY * Math.sin(u * Math.PI) * curveAmp;
    const bz =
      this.target.characterId === 'neymar'
        ? Math.sin(u * Math.PI) * 95
        : Math.sin(u * Math.PI) * 52;
    const alpha = u > 0.72 ? Math.max(0, (1 - u) / 0.28) : 1;

    this.ball.setPose(bx, by, bz, t * 22, 0.92, alpha);

    if (t >= 0.22) {
      this.trailAccMs += deltaMs;
      if (this.trailAccMs >= 35) {
        this.trailAccMs = 0;
        const pos = this.ball.getBallPosition();
        this.particles.spawn({
          texture: 'vfx_spark',
          x: pos.x,
          y: pos.y,
          scaleStart: this.target.characterId === 'cr7' ? 0.75 : 0.55,
          scaleEnd: 0.08,
          alphaStart: 0.95,
          alphaEnd: 0,
          tint: def.primaryVfxColor,
          tintEnd: def.secondaryVfxColor,
          blendMode: 'add',
          lifetimeMs: 360,
          depth: by + 48,
        });
      }
    }
  }

  public override destroy(): void {
    this.ball.destroy();
    super.destroy();
  }
}

function dirToVector(dir: string): { x: number; y: number } {
  switch (dir) {
    case 'north':
      return { x: 0, y: -1 };
    case 'north-east':
      return { x: 0.707, y: -0.707 };
    case 'east':
      return { x: 1, y: 0 };
    case 'south-east':
      return { x: 0.707, y: 0.707 };
    case 'south':
      return { x: 0, y: 1 };
    case 'south-west':
      return { x: -0.707, y: 0.707 };
    case 'west':
      return { x: -1, y: 0 };
    case 'north-west':
      return { x: -0.707, y: -0.707 };
    default:
      return { x: 1, y: 0 };
  }
}

import Phaser from 'phaser';
import { Character } from '@/characters/Character';
import { ParticleManager, VFXQuality } from '@/effects/ParticleManager';

export interface ISignatureEffect {
  readonly target: Character;
  readonly durationMs: number;
  /** Returns true while active, false when finished */
  update(deltaMs: number): boolean;
  destroy(): void;
}

export abstract class BaseSignatureEffect implements ISignatureEffect {
  public readonly target: Character;
  public readonly durationMs: number;
  protected scene: Phaser.Scene;
  protected particles: ParticleManager;
  protected quality: VFXQuality;
  protected elapsedMs = 0;
  protected destroyed = false;

  /** Back-layer graphics (rendered behind character) */
  protected bgGfx: Phaser.GameObjects.Graphics;
  /** Front-layer graphics (rendered in front of character) */
  protected fgGfx: Phaser.GameObjects.Graphics;
  /** Any extra display objects created by this effect (auto-destroyed on cleanup) */
  protected managedObjects: Phaser.GameObjects.GameObject[] = [];

  constructor(
    scene: Phaser.Scene,
    particles: ParticleManager,
    target: Character,
    durationMs: number
  ) {
    this.scene = scene;
    this.particles = particles;
    this.target = target;
    this.durationMs = durationMs;
    this.quality = particles.getQuality();

    this.bgGfx = scene.add.graphics();
    this.fgGfx = scene.add.graphics();
    if (this.quality !== 'LOW') {
      this.bgGfx.setBlendMode(Phaser.BlendModes.ADD);
    }
    this.syncDepths();
  }

  protected track<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.managedObjects.push(obj);
    return obj;
  }

  protected syncDepths(): void {
    this.bgGfx.setDepth(this.target.y - 4);
    this.fgGfx.setDepth(this.target.y + 45);
  }

  public update(deltaMs: number): boolean {
    if (this.destroyed || !this.target.active) {
      this.destroy();
      return false;
    }

    this.elapsedMs += deltaMs;
    if (this.elapsedMs >= this.durationMs) {
      this.destroy();
      return false;
    }

    this.syncDepths();
    this.bgGfx.clear();
    this.fgGfx.clear();
    this.onUpdate(this.elapsedMs / 1000, deltaMs);
    return true;
  }

  protected abstract onUpdate(timeSec: number, deltaMs: number): void;

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.bgGfx.destroy();
    this.fgGfx.destroy();
    for (const obj of this.managedObjects) {
      if (obj && obj.active) obj.destroy();
    }
    this.managedObjects = [];
  }
}

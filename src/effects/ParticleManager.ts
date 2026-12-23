import Phaser from 'phaser';

export type VFXQuality = 'LOW' | 'MEDIUM' | 'HIGH';

export interface FollowTarget {
  x: number;
  y: number;
  active?: boolean;
}

export interface PooledParticleConfig {
  texture: string;
  x: number;
  y: number;
  /** Optional target to follow so VFX track moving characters cleanly */
  followTarget?: FollowTarget;
  offsetX?: number;
  offsetY?: number;
  vx?: number;
  vy?: number;
  gravityY?: number;
  drag?: number;
  scaleStart?: number;
  scaleEnd?: number;
  alphaStart?: number;
  alphaEnd?: number;
  rotation?: number;
  angularVelocity?: number;
  tint?: number;
  tintEnd?: number;
  blendMode?: 'normal' | 'add';
  lifetimeMs: number;
  depth?: number;
  depthOffset?: number;
  easing?: 'linear' | 'easeOut' | 'easeInOut';
  swayAmp?: number;
  swayFreq?: number;
  /** Optional orbital motion around followTarget or (x,y) */
  orbitRadiusX?: number;
  orbitRadiusY?: number;
  orbitStartAngle?: number;
  orbitSpeed?: number;
  orbitRadiusEndScale?: number;
}

interface ActiveParticle {
  sprite: Phaser.GameObjects.Image;
  inUse: boolean;
  elapsedMs: number;
  lifetimeMs: number;
  followTarget: FollowTarget | null;
  localX: number;
  localY: number;
  vx: number;
  vy: number;
  gravityY: number;
  drag: number;
  scaleStart: number;
  scaleEnd: number;
  alphaStart: number;
  alphaEnd: number;
  angularVelocity: number;
  tintStart: number | null;
  tintEnd: number | null;
  easing: 'linear' | 'easeOut' | 'easeInOut';
  swayAmp: number;
  swayFreq: number;
  depthOffset: number;
  orbitRadiusX: number;
  orbitRadiusY: number;
  orbitAngle: number;
  orbitSpeed: number;
  orbitRadiusEndScale: number;
}

/**
 * High-performance object-pooled particle manager supporting:
 * - Character-following relative coordinates
 * - Orbiting particles, circular waves, additive glow blending, color transitions
 * - Quality tiers (LOW / MEDIUM / HIGH)
 * - Zero-GC pooling for 12+ simultaneous animated characters at 60 FPS.
 */
export class ParticleManager {
  public enabled = false;
  private scene: Phaser.Scene;
  private pool: ActiveParticle[] = [];
  private maxPoolSize: number;
  private activeCount = 0;
  private quality: VFXQuality = 'HIGH';

  constructor(scene: Phaser.Scene, maxPoolSize = 480) {
    this.scene = scene;
    this.maxPoolSize = maxPoolSize;
  }

  public setQuality(quality: VFXQuality): void {
    this.quality = quality;
  }

  public getQuality(): VFXQuality {
    return this.quality;
  }

  public getQualityMultiplier(): number {
    if (this.quality === 'LOW') return 0.4;
    if (this.quality === 'MEDIUM') return 0.72;
    return 1.0;
  }

  public scaleCount(baseCount: number): number {
    return Math.max(1, Math.round(baseCount * this.getQualityMultiplier()));
  }

  public getActiveCount(): number {
    return this.activeCount;
  }

  public getPoolSize(): number {
    return this.pool.length;
  }

  public spawn(cfg: PooledParticleConfig): boolean {
    if (!this.enabled) return false;
    let slot = this.pool.find((p) => !p.inUse);

    if (!slot) {
      if (this.pool.length >= this.maxPoolSize) {
        slot = this.pool.reduce((oldest, p) => (p.elapsedMs > oldest.elapsedMs ? p : oldest), this.pool[0]);
        this.release(slot);
      } else {
        const sprite = this.scene.add.image(cfg.x, cfg.y, cfg.texture);
        sprite.setVisible(false);
        slot = {
          sprite,
          inUse: false,
          elapsedMs: 0,
          lifetimeMs: 500,
          followTarget: null,
          localX: 0,
          localY: 0,
          vx: 0,
          vy: 0,
          gravityY: 0,
          drag: 0,
          scaleStart: 1,
          scaleEnd: 0,
          alphaStart: 1,
          alphaEnd: 0,
          angularVelocity: 0,
          tintStart: null,
          tintEnd: null,
          easing: 'easeOut',
          swayAmp: 0,
          swayFreq: 0,
          depthOffset: 50,
          orbitRadiusX: 0,
          orbitRadiusY: 0,
          orbitAngle: 0,
          orbitSpeed: 0,
          orbitRadiusEndScale: 1,
        };
        this.pool.push(slot);
      }
    }

    slot.inUse = true;
    slot.elapsedMs = 0;
    slot.lifetimeMs = Math.max(50, cfg.lifetimeMs);
    slot.followTarget = cfg.followTarget ?? null;
    slot.localX = cfg.followTarget ? (cfg.offsetX ?? 0) : cfg.x;
    slot.localY = cfg.followTarget ? (cfg.offsetY ?? 0) : cfg.y;
    slot.vx = cfg.vx ?? 0;
    slot.vy = cfg.vy ?? 0;
    slot.gravityY = cfg.gravityY ?? 0;
    slot.drag = cfg.drag ?? 0;
    slot.scaleStart = cfg.scaleStart ?? 1;
    slot.scaleEnd = cfg.scaleEnd ?? 0.2;
    slot.alphaStart = cfg.alphaStart ?? 1;
    slot.alphaEnd = cfg.alphaEnd ?? 0;
    slot.angularVelocity = cfg.angularVelocity ?? 0;
    slot.tintStart = cfg.tint ?? null;
    slot.tintEnd = cfg.tintEnd ?? null;
    slot.easing = cfg.easing ?? 'easeOut';
    slot.swayAmp = cfg.swayAmp ?? 0;
    slot.swayFreq = cfg.swayFreq ?? 0;
    slot.depthOffset = cfg.depthOffset ?? 50;
    slot.orbitRadiusX = cfg.orbitRadiusX ?? 0;
    slot.orbitRadiusY = cfg.orbitRadiusY ?? 0;
    slot.orbitAngle = cfg.orbitStartAngle ?? 0;
    slot.orbitSpeed = cfg.orbitSpeed ?? 0;
    slot.orbitRadiusEndScale = cfg.orbitRadiusEndScale ?? 1;

    const s = slot.sprite;
    s.setTexture(cfg.texture);
    const startX = slot.followTarget ? slot.followTarget.x + slot.localX : slot.localX;
    const startY = slot.followTarget ? slot.followTarget.y + slot.localY : slot.localY;
    s.setPosition(startX, startY);
    s.setScale(slot.scaleStart);
    s.setAlpha(slot.alphaStart);
    s.setRotation(cfg.rotation ?? 0);
    s.setDepth(cfg.depth ?? startY + slot.depthOffset);

    // Disable additive blending on LOW quality for extra performance
    const useAdd = cfg.blendMode === 'add' && this.quality !== 'LOW';
    s.setBlendMode(useAdd ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);

    if (slot.tintStart !== null) {
      s.setTint(slot.tintStart);
    } else {
      s.clearTint();
    }
    s.setVisible(true);
    this.activeCount++;
    return true;
  }

  public update(deltaMs: number): void {
    const dt = Math.min(deltaMs, 50) / 1000;
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.inUse) continue;

      p.elapsedMs += deltaMs;
      if (p.elapsedMs >= p.lifetimeMs || (p.followTarget && p.followTarget.active === false)) {
        this.release(p);
        continue;
      }

      const rawT = p.elapsedMs / p.lifetimeMs;
      const t = applyEasing(rawT, p.easing);

      p.vy += p.gravityY * dt;
      if (p.drag > 0) {
        const damping = Math.max(0, 1 - p.drag * dt);
        p.vx *= damping;
        p.vy *= damping;
      }

      p.localX += p.vx * dt;
      p.localY += p.vy * dt;
      p.orbitAngle += p.orbitSpeed * dt;

      const swayOffset = p.swayAmp > 0 ? Math.sin(rawT * Math.PI * 2 * p.swayFreq) * p.swayAmp : 0;
      const orbitScale = 1 + (p.orbitRadiusEndScale - 1) * t;
      const orbitX = p.orbitRadiusX > 0 ? Math.cos(p.orbitAngle) * p.orbitRadiusX * orbitScale : 0;
      const orbitY = p.orbitRadiusY > 0 ? Math.sin(p.orbitAngle) * p.orbitRadiusY * orbitScale : 0;

      const anchorX = p.followTarget ? p.followTarget.x : 0;
      const anchorY = p.followTarget ? p.followTarget.y : 0;

      const worldX = anchorX + p.localX + swayOffset + orbitX;
      const worldY = anchorY + p.localY + orbitY;

      p.sprite.x = worldX;
      p.sprite.y = worldY;
      p.sprite.rotation += p.angularVelocity * dt;
      p.sprite.setScale(p.scaleStart + (p.scaleEnd - p.scaleStart) * t);
      p.sprite.setAlpha(p.alphaStart + (p.alphaEnd - p.alphaStart) * t);

      if (p.followTarget) {
        p.sprite.setDepth(p.followTarget.y + p.depthOffset + (orbitY > 0 ? 15 : -15));
      }

      if (p.tintStart !== null && p.tintEnd !== null) {
        p.sprite.setTint(lerpColor(p.tintStart, p.tintEnd, t));
      }
    }
  }

  public clearForTarget(target: FollowTarget): void {
    for (const p of this.pool) {
      if (p.inUse && p.followTarget === target) {
        this.release(p);
      }
    }
  }

  public clearAll(): void {
    for (const p of this.pool) {
      if (p.inUse) this.release(p);
    }
  }

  public destroy(): void {
    for (const p of this.pool) {
      p.sprite.destroy();
    }
    this.pool = [];
    this.activeCount = 0;
  }

  private release(p: ActiveParticle): void {
    if (!p.inUse) return;
    p.inUse = false;
    p.followTarget = null;
    p.sprite.setVisible(false);
    this.activeCount = Math.max(0, this.activeCount - 1);
  }
}

function applyEasing(t: number, mode: 'linear' | 'easeOut' | 'easeInOut'): number {
  if (mode === 'easeOut') return 1 - (1 - t) * (1 - t);
  if (mode === 'easeInOut') return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  return t;
}

function lerpColor(c1: number, c2: number, t: number): number {
  const r1 = (c1 >> 16) & 0xff;
  const g1 = (c1 >> 8) & 0xff;
  const b1 = c1 & 0xff;
  const r2 = (c2 >> 16) & 0xff;
  const g2 = (c2 >> 8) & 0xff;
  const b2 = c2 & 0xff;
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const b = Math.round(b1 + (b2 - b1) * t);
  return (r << 16) | (g << 8) | b;
}

import Phaser from 'phaser';
import { Character } from '@/characters/Character';

export type PropType = 'trophy' | 'book' | 'mic' | 'cards' | 'dice';

export type PropAttachPoint = 'hand_right' | 'hand_left' | 'overhead' | 'front_hands';

interface ActiveProp {
  sprite: Phaser.GameObjects.Image;
  target: Character;
  attach: PropAttachPoint;
  elapsedMs: number;
  lifetimeMs: number;
  spinSpeed: number;
  bobAmp: number;
}

const ATTACH_OFFSETS: Record<PropAttachPoint, { ox: number; oy: number; depthOffset: number }> = {
  hand_right: { ox: 26, oy: -48, depthOffset: 24 },
  hand_left: { ox: -26, oy: -48, depthOffset: 24 },
  front_hands: { ox: 8, oy: -54, depthOffset: 28 },
  overhead: { ox: 0, oy: -124, depthOffset: 36 },
};

/**
 * Reusable cosmetic prop attachment & lifecycle manager.
 * Attaches temporary props (trophy, book, mic, cards, dice) to character hand/overhead
 * anchors with smooth pop-in, subtle motion, and automatic cleanup on expiry or switch.
 */
export class PropManager {
  private scene: Phaser.Scene;
  private activeProps: ActiveProp[] = [];

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  public spawnHeldProp(
    target: Character,
    prop: PropType,
    attach: PropAttachPoint,
    lifetimeMs: number,
    options?: { spinSpeed?: number; bobAmp?: number; scale?: number }
  ): void {
    this.clearForTarget(target);
    const off = ATTACH_OFFSETS[attach];
    const sprite = this.scene.add.image(target.x + off.ox, target.y + off.oy, `prop_${prop}`);
    sprite.setOrigin(0.5, 0.5);
    sprite.setScale(options?.scale ?? 1.0);
    sprite.setDepth(target.y + off.depthOffset);

    this.activeProps.push({
      sprite,
      target,
      attach,
      elapsedMs: 0,
      lifetimeMs,
      spinSpeed: options?.spinSpeed ?? 0,
      bobAmp: options?.bobAmp ?? 3.5,
    });
  }

  public update(deltaMs: number): void {
    const dt = deltaMs / 1000;
    for (let i = this.activeProps.length - 1; i >= 0; i--) {
      const p = this.activeProps[i];
      p.elapsedMs += deltaMs;
      if (p.elapsedMs >= p.lifetimeMs || !p.target.active) {
        p.sprite.destroy();
        this.activeProps.splice(i, 1);
        continue;
      }

      const off = ATTACH_OFFSETS[p.attach];
      const bob = Math.sin(p.elapsedMs * 0.008) * p.bobAmp;
      const pop = Math.min(1, p.elapsedMs / 180);
      const fade = p.elapsedMs > p.lifetimeMs - 260 ? (p.lifetimeMs - p.elapsedMs) / 260 : 1;

      // When both hands are actively gripping (e.g. M10 Trophy Celebration), lock the prop
      // directly to the midpoint of the character's animated hands so it NEVER floats independently!
      const pose = p.target.animator.getCurrentPose();
      let wx = p.target.x + off.ox;
      let wy = p.target.y + off.oy + bob - p.target.jumpZ * 0.56;
      if (p.attach === 'overhead' && pose.leftHand.active && pose.rightHand.active) {
        wx = p.target.x + (pose.leftHand.x + pose.rightHand.x) * 0.5;
        wy = p.target.y + (pose.leftHand.y + pose.rightHand.y) * 0.5 + pose.rootY * 0.56 - 4;
      }

      p.sprite.setPosition(wx, wy);
      p.sprite.setDepth(p.target.y + off.depthOffset);
      p.sprite.setAlpha(Math.max(0, fade));
      p.sprite.setScale(0.65 + 0.35 * pop);
      if (p.spinSpeed !== 0) {
        p.sprite.rotation += p.spinSpeed * dt;
      }
    }
  }

  public clearForTarget(target: Character): void {
    for (let i = this.activeProps.length - 1; i >= 0; i--) {
      if (this.activeProps[i].target === target) {
        this.activeProps[i].sprite.destroy();
        this.activeProps.splice(i, 1);
      }
    }
  }

  public clearAll(): void {
    for (const p of this.activeProps) {
      p.sprite.destroy();
    }
    this.activeProps = [];
  }
}

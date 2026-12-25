import type Phaser from 'phaser';
import type { Character } from '@/characters/Character';

/**
 * Where a player can be touched to be chosen: the body and the name over it. On a phone the name is the
 * easiest part to hit, and it wins over the body of a neighbour it hangs in front of.
 */
export class PressArea {
  private readonly body: Phaser.GameObjects.Zone;
  private readonly tag: Phaser.GameObjects.Zone;

  constructor(
    scene: Phaser.Scene,
    private character: Character,
    private readonly size: { width: number; height: number; up: number; depth: number },
    onPress: () => void,
  ) {
    const zone = (width: number, height: number, depth: number) => scene.add
      .zone(character.x, character.y, width, height)
      .setOrigin(0.5, 0.5)
      .setDepth(depth)
      .setInteractive()
      .on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        // A press on a panel over the map is not meant for the player behind it
        const pressed = pointer.event?.target;
        if (!pressed || pressed === scene.game.canvas) onPress();
      });
    this.body = zone(size.width, size.height, size.depth);
    this.tag = zone(60, 30, size.depth + 1);
    this.place(character);
  }

  public place(character: Character): void {
    this.character = character;
    this.body.setPosition(character.x, character.y - this.size.up);
    const name = this.character.nameplateHitZone.getBounds();
    this.tag.setPosition(name.centerX, name.centerY).setSize(name.width + 10, name.height + 8);
  }

  public setClickable(on: boolean): void {
    for (const zone of [this.body, this.tag]) if (zone.input) zone.input.cursor = on ? 'pointer' : 'default';
  }

  public destroy(): void {
    this.body.destroy();
    this.tag.destroy();
  }
}

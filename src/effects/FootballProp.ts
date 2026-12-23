import Phaser from 'phaser';

/**
 * Reusable cosmetic football prop with dynamic ground shadow, height altitude,
 * spin rotation, and automatic cleanup. Purely cosmetic (no football physics/gameplay).
 */
export class FootballProp {
  private shadow: Phaser.GameObjects.Ellipse;
  private ball: Phaser.GameObjects.Image;
  private destroyed = false;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    this.shadow = scene.add.ellipse(x, y + 3, 22, 9, 0x18100c, 0.42);
    this.ball = scene.add.image(x, y - 9, 'prop_football');
    this.ball.setOrigin(0.5, 0.5);
    this.setPose(x, y, 0, 0, 1, 1);
  }

  /**
   * Position the football in 2.5D ground space (groundX, groundY) + altitude heightZ (>= 0).
   */
  public setPose(
    groundX: number,
    groundY: number,
    heightZ: number,
    rotationRad: number,
    scale = 1,
    alpha = 1
  ): void {
    if (this.destroyed) return;
    const h = Math.max(0, heightZ);
    const heightRatio = Math.min(1, h / 110);

    this.shadow.setPosition(groundX, groundY + 3);
    this.shadow.setScale((1 - heightRatio * 0.45) * scale, (1 - heightRatio * 0.4) * scale);
    this.shadow.setAlpha(0.42 * (1 - heightRatio * 0.55) * alpha);
    this.shadow.setDepth(groundY - 2);

    this.ball.setPosition(groundX, groundY - 9 - h);
    this.ball.setRotation(rotationRad);
    this.ball.setScale(scale);
    this.ball.setAlpha(alpha);
    this.ball.setDepth(groundY + 55);
  }

  public getBallPosition(): { x: number; y: number } {
    return { x: this.ball.x, y: this.ball.y };
  }

  public setVisible(visible: boolean): void {
    if (this.destroyed) return;
    this.shadow.setVisible(visible);
    this.ball.setVisible(visible);
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.shadow.destroy();
    this.ball.destroy();
  }
}

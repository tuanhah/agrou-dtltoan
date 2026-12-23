import Phaser from 'phaser';
import type { CharacterId, Direction8 } from '@/multiplayer/PlayerState';
import { drawPuppet } from './PuppetArt';
import { PuppetMotion, type Performance, type Drawing } from './PuppetMotion';
import type { SkeletonPose, Limb, Point } from './Skeleton';

let sequence = 0;
export class PuppetBody extends Phaser.GameObjects.Image {
  private readonly motion = new PuppetMotion();
  public drawing?: Drawing;
  public renderedSkeleton?: SkeletonPose;
  public readonly surface: Phaser.Textures.CanvasTexture;
  private readonly density: number;
  public inspectSurface = false;
  private dirtyPaint = false;
  constructor(
    scene: Phaser.Scene,
    private id: CharacterId,
    density = 1,
  ) {
    const surface = scene.textures.createCanvas('actor-paint-' + sequence++, 256 * density, 256 * density)!;
    super(scene, 0, 0, surface);
    this.surface = surface;
    this.density = density;
    this.setOrigin(0.5, 242 / 256).setScale(1 / density);
    // During replay/seek many animation ticks may precede one Phaser render.
    const upload = () => {
      if (this.dirtyPaint) {
        surface.refresh();
        this.dirtyPaint = false;
      }
    };
    scene.game.events.on(Phaser.Core.Events.PRE_RENDER, upload);
    this.once('destroy', () => {
      scene.game?.events.off(Phaser.Core.Events.PRE_RENDER, upload);
      if (scene.textures?.exists(surface.key)) scene.textures.remove(surface.key);
    });
    this.motion.reset('south', Math.random() * 6.4);
  }
  public setArtwork(id: CharacterId) {
    this.id = id;
  }
  public reset(dir: Direction8) {
    this.motion.reset(dir);
  }
  private source = (key: string) => this.scene.textures.get(key).getSourceImage() as CanvasImageSource;
  public act(p: Performance) {
    const d = (this.drawing = this.motion.update(p));
    if (this.visible || this.inspectSurface) {
      const c = this.surface.context;
      c.setTransform(this.density, 0, 0, this.density, 0, 0);
      c.clearRect(0, 0, 256, 256);
      c.translate(128, 242);
      drawPuppet(c, d, this.id, this.source);
      this.dirtyPaint = this.visible;
    }
    const reflect = (v: Point) => ({ x: v.x * d.mirror, y: v.y });
    const side = (l: Limb) => ({
      ...l,
      root: reflect(l.root),
      joint: reflect(l.joint),
      end: reflect(l.end),
      angle: l.angle * d.mirror,
    });
    this.renderedSkeleton = {
      ...d,
      pelvis: reflect(d.pelvis),
      chest: reflect(d.chest),
      neck: reflect(d.neck),
      leftArm: side(d.leftArm),
      rightArm: side(d.rightArm),
      leftLeg: side(d.leftLeg),
      rightLeg: side(d.rightLeg),
    };
  }
}

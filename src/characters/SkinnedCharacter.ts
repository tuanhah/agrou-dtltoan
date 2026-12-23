import Phaser from 'phaser';
import { SkeletonPose } from './Skeleton';
import { Binding, bindRegion, deformVertex, prepareSkinning } from './SkeletonSkin';
import { retargetSkeleton, skinProfile, SkinProfile } from './SkinProfiles';


/**
 * CPU skeletal skinning into Phaser's ordinary textured triangle batch.
 * Uses the original directional artwork as its only material. Mesh topology is
 * split at the armpits and inseam so lifting a limb cannot stretch the torso.
 * No shader, particles, trails, or independently positioned replacement limbs.
 */
export class SkinnedCharacter extends Phaser.GameObjects.Mesh {
  private bindings: Binding[] = [];
  private sourceKey = '';
  private vertexMap = new Map<string, Phaser.Geom.Mesh.Vertex>();
  private profile: SkinProfile;
  public renderedSkeleton?: Readonly<SkeletonPose>;
  public handReplacement = [0, 0];
  public vertexDisplacement = 0;

  constructor(scene: Phaser.Scene, texture: string) {
    super(scene, 0, 0, texture);
    this.profile = skinProfile(texture);
    this.setSize(256, 256);
    this.setOrtho(256, 256);
    this.hideCCW = false;
    this.ignoreDirtyCache = true;
    this.setActive(false); // Project once, immediately after skinning in Character.updateCharacter.
    scene.add.existing(this);
    this.setArtwork(texture);
  }

  public setArtwork(texture: string): void {
    if (texture === this.sourceKey) return;
    this.sourceKey = texture;
    this.profile = skinProfile(texture);
    this.setTexture(texture);
    this.clear();
    this.bindings = [];
    this.vertexMap.clear();
    const image = this.scene.textures.get(texture).getSourceImage() as HTMLImageElement;
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0, 256, 256);
    const pixels = ctx.getImageData(0, 0, 256, 256).data;
    const xs = Array.from({ length: 65 }, (_, i) => i * 4);
    const ys = [...new Set([...xs, 103, 109, 116, 126, 142, 158, 169, 181, 202, 222, 232, 242])].sort((a, b) => a - b);
    for (let j = 0; j < ys.length - 1; j++) {
      for (let i = 0; i < xs.length - 1; i++) {
        const x = xs[i], y = ys[j], w = xs[i + 1] - x, h = ys[j + 1] - y;
        let visible = false;
        for (let py = y; py <= Math.min(255, y + h) && !visible; py++) {
          for (let px = x; px <= Math.min(255, x + w); px++) {
            if (pixels[(py * 256 + px) * 4 + 3] > 4) { visible = true; break; }
          }
        }
        if (!visible) continue;
        this.triangle([[x, y], [x + w, y], [x, y + h]]);
        this.triangle([[x + w, y], [x + w, y + h], [x, y + h]]);
      }
    }
  }

  private triangle(points: number[][]): void {
    const cx = (points[0][0] + points[1][0] + points[2][0]) / 3 - 128;
    const cy = (points[0][1] + points[1][1] + points[2][1]) / 3 - 242;
    const region = bindRegion(cx, cy, this.profile);
    const vertices = points.map(([x, y]) => {
      const key = `${region}:${x}:${y}`;
      const existing = this.vertexMap.get(key);
      if (existing) return existing;
      this.bindings.push({ x: x - 128, y: y - 242, region });
      const vertex = new Phaser.Geom.Mesh.Vertex(x - 128, 242 - y, 0, x / 256, y / 256);
      this.vertexMap.set(key, vertex); this.vertices.push(vertex);
      return vertex;
    });
    this.faces.push(new Phaser.Geom.Mesh.Face(vertices[0], vertices[1], vertices[2]));
  }

  public projectSkeleton(pose: Readonly<SkeletonPose>): SkeletonPose { return retargetSkeleton(pose, this.profile); }

  public applySkeleton(inputPose: Readonly<SkeletonPose>, projected?: Readonly<SkeletonPose>): void {
    const pose = projected ?? this.projectSkeleton(inputPose);
    this.renderedSkeleton = pose;
    let displacement = 0;
    const skin = prepareSkinning(pose, this.profile.bind);
    for (let i = 0; i < this.vertices.length; i++) {
      const binding = this.bindings[i];
      const p = deformVertex(binding, pose, skin);
      const vertex = this.vertices[i];
      vertex.x = p.x; vertex.y = -p.y;
      vertex.alpha = binding.region === 'leftArm' && binding.y > -83 ? 1 - this.handReplacement[0]
        : binding.region === 'rightArm' && binding.y > -83 ? 1 - this.handReplacement[1] : 1;
      displacement += Math.abs(p.x - binding.x) + Math.abs(p.y - binding.y);
    }
    this.vertexDisplacement = displacement / Math.max(1, this.vertices.length);
    // GameObjects in containers still participate in Phaser's update list. Explicit
    // projection also makes Inspector frame stepping render the exact requested pose.
    this.preUpdate(0, 0);
  }
}


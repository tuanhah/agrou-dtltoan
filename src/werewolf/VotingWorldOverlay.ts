import Phaser from 'phaser';
import { Character } from '@/characters/Character';
import { ENV_DEPTH } from '@/world/EnvironmentLayers';
import { VOTING_HUD_MANIFEST, VOTING_HUD_TEXTURES } from './VotingHudManifest';
import { AnonymousVoteSnapshot, computeSpotlightOpacity } from './VotingHudModel';

interface CharacterVoteVisual {
  character: Character;
  beam: Phaser.GameObjects.Image;
  halo: Phaser.GameObjects.Image;
  badgeContainer: Phaser.GameObjects.Container;
  badgeBg: Phaser.GameObjects.Image;
  badgeText: Phaser.GameObjects.Text;
  hitZone: Phaser.GameObjects.Zone;
  targetAlpha: number;
  currentAlpha: number;
  count: number;
  leading: boolean;
  canClick: boolean;
}

/**
 * World-space renderer for Voting HUD V2:
 * - Spotlight beam (`vote_spotlight.png`, anchor 0.5/1, SCREEN blend) anchored to character feet.
 * - Ground halo (`vote_ground_halo.png`, anchor 0.5/0.5, SCREEN blend) behind character.
 * - Wooden vote count badge (`vote_badge_wood.png`) + bold count above/beside head.
 * - Zero votes -> no spotlight, no halo, no badge.
 * - Never renders voter names, tooltips, or vote arrows between players.
 */
export class VotingWorldOverlay {
  private scene: Phaser.Scene;
  private visuals = new Map<string, CharacterVoteVisual>();
  private reducedMotion = false;
  private pulseClockMs = 0;
  private active = false;
  private onVoteTarget?: (targetId: string) => void;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.clear());
    scene.events.once(Phaser.Scenes.Events.DESTROY, () => this.clear());
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
  }

  public getRenderedVoteCount(playerId: string): number {
    return this.visuals.get(playerId)?.count ?? 0;
  }

  public isActive(): boolean {
    return this.active;
  }

  /**
   * Synchronizes all character spotlights, ground halos, wooden badges, and click hit zones
   * strictly from the server-authorized anonymous vote snapshot.
   */
  public syncFromSnapshot(
    snapshot: AnonymousVoteSnapshot | null,
    actors: Character[],
    options: {
      viewerId: string;
      viewerIsAlive: boolean;
      allowSelfVote: boolean;
      onVoteTarget?: (targetId: string) => void;
    }
  ): void {
    this.onVoteTarget = options.onVoteTarget;

    if (!snapshot) {
      this.clear();
      return;
    }

    this.active = true;
    const countMap = new Map<string, { count: number; leading: boolean }>();
    if (snapshot.countsAuthorized) {
      for (const row of snapshot.counts) {
        countMap.set(row.targetId, { count: row.count, leading: row.leading });
      }
    }

    const activeIds = new Set<string>();
    const hasSpotlightTex = this.scene.textures.exists(VOTING_HUD_TEXTURES.spotlight);
    const hasHaloTex = this.scene.textures.exists(VOTING_HUD_TEXTURES.groundHalo);
    const hasBadgeTex = this.scene.textures.exists(VOTING_HUD_TEXTURES.voteBadgeWood);

    for (const ch of actors) {
      if (!ch.active) continue;
      activeIds.add(ch.playerId);

      const entry = countMap.get(ch.playerId);
      const count = entry?.count ?? 0;
      const leading = Boolean(entry?.leading && count > 0);
      const isEligibleTarget = snapshot.countsAuthorized
        ? countMap.has(ch.playerId)
        : true;
      const canClick =
        !snapshot.closed &&
        options.viewerIsAlive &&
        isEligibleTarget &&
        (options.allowSelfVote || ch.playerId !== options.viewerId);

      let vis = this.visuals.get(ch.playerId);
      if (!vis) {
        const beam = this.scene.add
          .image(ch.x, ch.y + 4, hasSpotlightTex ? VOTING_HUD_TEXTURES.spotlight : 'vfx_glow')
          .setOrigin(0.5, 1)
          .setDisplaySize(148, 198)
          .setBlendMode(Phaser.BlendModes.SCREEN)
          .setAlpha(0)
          .setDepth(ch.depth - 4);

        const halo = this.scene.add
          .image(ch.x, ch.y + 4, hasHaloTex ? VOTING_HUD_TEXTURES.groundHalo : 'vfx_ring')
          .setOrigin(0.5, 0.5)
          .setDisplaySize(124, 42)
          .setBlendMode(Phaser.BlendModes.SCREEN)
          .setAlpha(0)
          .setDepth(ch.depth - 3);

        const badgeContainer = this.scene.add
          .container(ch.x + 34, ch.y - 84)
          .setDepth(ENV_DEPTH.WORLD_UI + 16)
          .setVisible(false);

        const badgeBg = this.scene.add
          .image(0, 0, hasBadgeTex ? VOTING_HUD_TEXTURES.voteBadgeWood : 'vfx_glow')
          .setOrigin(0.5, 0.5)
          .setDisplaySize(38, 36);

        const badgeText = this.scene.add
          .text(0, -1, '0', {
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: '17px',
            fontStyle: 'bold',
            color: '#fff3b3',
            stroke: '#37200a',
            strokeThickness: 4,
          })
          .setOrigin(0.5, 0.5);

        badgeContainer.add([badgeBg, badgeText]);

        const hitZone = this.scene.add
          .zone(ch.x, ch.y - 62, 86, 156)
          .setOrigin(0.5, 0.5)
          .setDepth(ENV_DEPTH.WORLD_UI + 55)
          .setInteractive({ useHandCursor: canClick });

        hitZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
          const domTarget = pointer.event?.target;
          if (domTarget && domTarget !== this.scene.game.canvas) return;
          const current = this.visuals.get(ch.playerId);
          if (current?.canClick) {
            this.onVoteTarget?.(ch.playerId);
          }
        });

        vis = {
          character: ch,
          beam,
          halo,
          badgeContainer,
          badgeBg,
          badgeText,
          hitZone,
          targetAlpha: 0,
          currentAlpha: 0,
          count: 0,
          leading: false,
          canClick,
        };
        this.visuals.set(ch.playerId, vis);
      }

      vis.character = ch;
      vis.count = count;
      vis.leading = leading;
      vis.canClick = canClick;
      vis.targetAlpha = snapshot.countsAuthorized ? computeSpotlightOpacity(count) : 0;

      if (vis.hitZone.input) {
        vis.hitZone.input.cursor = canClick ? 'pointer' : 'default';
      }

      if (snapshot.countsAuthorized && count > 0) {
        vis.badgeText.setText(String(count));
        vis.badgeContainer.setVisible(true);
        vis.badgeBg.setTint(leading ? 0xfff3b0 : 0xffffff);
        vis.badgeContainer.setScale((leading ? 1.12 : 1.0) * Math.min(1.7, ch.getLabelScale()));
      } else {
        vis.badgeContainer.setVisible(false);
      }
    }

    // Remove visuals for characters no longer on stage
    for (const [id, vis] of this.visuals.entries()) {
      if (!activeIds.has(id)) {
        this.destroyVisual(vis);
        this.visuals.delete(id);
      }
    }
  }

  public update(deltaMs: number): void {
    if (!this.active && this.visuals.size === 0) return;

    const dt = Math.min(deltaMs, 64);
    this.pulseClockMs += dt;
    const { fadeMs, pulsePeriodMs, leaderBrightness } = VOTING_HUD_MANIFEST.effects;
    const step = dt / Math.max(80, fadeMs);
    const pulseWave = this.reducedMotion
      ? 1
      : 1 + ((Math.sin((this.pulseClockMs / pulsePeriodMs) * Math.PI * 2) + 1) * 0.5) * 0.22;

    for (const [id, vis] of this.visuals.entries()) {
      const ch = vis.character;
      if (!ch.active) {
        this.destroyVisual(vis);
        this.visuals.delete(id);
        continue;
      }

      // Smooth fade toward target intensity (manifest fadeMs: 280)
      if (vis.currentAlpha < vis.targetAlpha) {
        vis.currentAlpha = Math.min(vis.targetAlpha, vis.currentAlpha + step);
      } else if (vis.currentAlpha > vis.targetAlpha) {
        vis.currentAlpha = Math.max(vis.targetAlpha, vis.currentAlpha - step);
      }

      const leaderBoost = vis.leading ? leaderBrightness : 1;
      const effectiveAlpha = Math.min(1, vis.currentAlpha * (vis.leading ? 1.08 : 1));
      const beamScalePulse = vis.count > 0 ? 0.96 + (pulseWave - 1) * 0.18 : 1;

      const groundY = ch.y + ch.getGroundRingRelY();
      vis.beam
        .setPosition(ch.x, groundY + 4)
        .setDepth(ch.depth - 4)
        .setDisplaySize(148 * beamScalePulse * (vis.leading ? 1.08 : 1), 198 * (vis.leading ? 1.06 : 1))
        .setAlpha(effectiveAlpha * (this.reducedMotion ? 0.92 : 0.85 + (pulseWave - 1) * 0.65))
        .setTint(vis.leading ? 0xfff4c2 : 0xfde68a);

      vis.halo
        .setPosition(ch.x, groundY + 4)
        .setDepth(ch.depth - 3)
        .setDisplaySize(124 * (vis.leading ? 1.12 : 1), 42 * (vis.leading ? 1.12 : 1))
        .setAlpha(Math.min(1, effectiveAlpha * leaderBoost))
        .setTint(vis.leading ? 0xfff0a6 : 0xfcd34d);

      const badgeY = ch.y + ch.getOverheadBaseRelY() - 11;
      const labelScale = ch.getLabelScale();
      vis.badgeContainer.setPosition(ch.x + 42 * labelScale, badgeY - 11 * (labelScale - 1));
      vis.hitZone.setPosition(ch.x, ch.y - 62);
    }
  }

  public clear(): void {
    this.active = false;
    for (const vis of this.visuals.values()) {
      this.destroyVisual(vis);
    }
    this.visuals.clear();
  }

  private destroyVisual(vis: CharacterVoteVisual): void {
    vis.beam.destroy();
    vis.halo.destroy();
    vis.badgeContainer.destroy();
    vis.hitZone.destroy();
  }
}

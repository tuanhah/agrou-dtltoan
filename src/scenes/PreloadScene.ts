import { mapTextures } from '@/world/VillageV2Layout';
import Phaser from 'phaser';
import {
  ACTIVE_CHARACTER_IDS,
  getActiveCharacterDefinitions,
} from '@/characters/CharacterRegistry';
import {
  ALL_UNIVERSAL_HAND_POSES,
  CHARACTER_HAND_PALETTES,
  drawChibiHandPose,
  getCharacterHandTextureKey,
} from '@/characters/HandPoseLibrary';
import { CharacterId, Direction8 } from '@/multiplayer/PlayerState';
import { registerRoleAbilityTextures } from '@/werewolf/RoleAbilityTextures';
import {
  ALL_ROLE_EFFECT_ITEM_IDS,
  ALL_ROLE_EFFECT_VFX_IDS,
  getRoleEffectItemPublicPath,
  getRoleEffectItemTextureKey,
  getRoleEffectVfxPublicPath,
  getRoleEffectVfxTextureKey,
} from '@/werewolf/RoleEffectsManifest';
import { VOTING_HUD_PATHS, VOTING_HUD_TEXTURES } from '@/werewolf/VotingHudManifest';
import { SEAT_GHOST_MANIFEST } from '@/werewolf/SeatGhostAuthority';
import { ENVIRONMENT_ASSET_CATALOG } from '@/world/EnvironmentAssetCatalog';
import { MAYOR_CROWN_ASSETS } from '@/characters/MayorCrownV1';
import { DTL_BADGE_LIST } from '@/auth/dtlBadges';
import { SEATING_V4_FRAMES } from '@/characters/SeatedSpritesV3';
import { getAllRegisteredSpriteFrames } from '@/characters/SpriteV3Runtime';
import { getAllPointTargetFrames } from '@/characters/PointTargetRuntime';
import { getAllJudgmentAssetSpecs } from '@/werewolf/JudgmentRuntime';

const DIRECTIONS: Direction8[] = [
  'south',
  'south-east',
  'east',
  'north-east',
  'north',
  'north-west',
  'west',
  'south-west',
];

export class PreloadScene extends Phaser.Scene {
  private loadErrors: string[] = [];

  constructor() {
    super({ key: 'PreloadScene' });
  }

  public preload(): void {
    const { width, height } = this.scale;
    const barBg = this.add.rectangle(width / 2, height / 2, 340, 18, 0x1e293b).setStrokeStyle(2, 0x475569);
    const barFill = this.add.rectangle(width / 2 - 166, height / 2, 4, 12, 0x38bdf8).setOrigin(0, 0.5);
    const label = this.add
      .text(width / 2, height / 2 - 28, 'Loading Characters & Body Rigs...', {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '14px',
        color: '#e2e8f0',
      })
      .setOrigin(0.5);

    this.load.on('progress', (val: number) => {
      barFill.width = Math.max(4, 332 * val);
    });

    this.load.on('loaderror', (file: Phaser.Loader.File) => {
      this.loadErrors.push(`${file.key} (${file.url})`);
      console.error('[PreloadScene] Asset load error:', file.key, file.url);
    });

    this.load.on('complete', () => {
      barBg.destroy();
      barFill.destroy();
      label.destroy();
    });

    this.load.image('puppet_blink', '/assets/animations/male/idle.png');
    // Approved full-body pre-cut 384x384 transparent PNG frames for BOTH Default Male V3 (78) & Default Female V1 (78)
    for (const frame of getAllRegisteredSpriteFrames()) {
      this.load.image(frame.textureKey, `${frame.publicPath}?v=${frame.assetVersion}`);
    }
    // DTL Seated Actions V4: 48 one-piece character+stool composite PNGs (idle 16 + point 16 + like 16)
    for (const frame of SEATING_V4_FRAMES) {
      this.load.image(frame.textureKey, `${frame.publicPath}?v=4`);
    }
    // DTL Mayor Crown V1: 8-direction golden crown PNGs worn on the publicly announced Village Chief's head
    for (const crown of MAYOR_CROWN_ASSETS) {
      this.load.image(crown.textureKey, `${crown.publicPath}?v=1`);
    }
    // DTL Cosmetic Badges shown beside player names on overhead nameplates
    for (const badge of DTL_BADGE_LIST) {
      this.load.image(badge.textureKey, `${badge.img}?v=1`);
    }
    // Supplied agrou-point-target-v1 complete-body 8-direction seated & standing pointing frames (32 PNGs)
    for (const frame of getAllPointTargetFrames()) {
      this.load.image(frame.textureKey, `${frame.publicPath}?v=1`);
    }
    // Supplied DTL Judgment Instant V3 assets (stage, 2 uniformed guard frames, grave, stool, worried/ghost sprites)
    for (const spec of getAllJudgmentAssetSpecs()) {
      this.load.image(spec.textureKey, `${spec.publicPath}?v=3`);
    }
    // Data-driven asset loading for active characters (normalized full-body views + portraits)
    for (const def of getActiveCharacterDefinitions()) {
      this.load.image(`char_${def.id}_portrait`, `${def.portraitPath}?v=4`);
      for (const dir of DIRECTIONS) {
        this.load.image(`char_${def.id}_view_${dir}`, `${def.viewsBasePath}/${dir}.png?v=4`);
      }
    }

    // 70-item Medieval Forest Werewolf Environment Asset Collection
    for (const spec of ENVIRONMENT_ASSET_CATALOG) {
      this.load.image(spec.textureKey, `${spec.path}?v=2`);
    }

    // Supplied agrou-role-effects-v1 transparent item & VFX PNGs (9 items + 9 VFX)
    for (const itemId of ALL_ROLE_EFFECT_ITEM_IDS) {
      this.load.image(getRoleEffectItemTextureKey(itemId), `${getRoleEffectItemPublicPath(itemId)}?v=1`);
    }
    for (const vfxId of ALL_ROLE_EFFECT_VFX_IDS) {
      this.load.image(getRoleEffectVfxTextureKey(vfxId), `${getRoleEffectVfxPublicPath(vfxId)}?v=1`);
    }

    // Supplied agrou-voting-hud-v2 world-space textures (wooden badge, spotlight beam, ground halo)
    this.load.image(VOTING_HUD_TEXTURES.voteBadgeWood, `${VOTING_HUD_PATHS.voteBadgeWood}?v=2`);
    this.load.image(VOTING_HUD_TEXTURES.spotlight, `${VOTING_HUD_PATHS.spotlight}?v=2`);
    this.load.image(VOTING_HUD_TEXTURES.groundHalo, `${VOTING_HUD_PATHS.groundHalo}?v=2`);

    // AGROU Seat & Ghost V1: memorial grave + male/female spirit sprites
    this.load.image(SEAT_GHOST_MANIFEST.textures.grave, `${SEAT_GHOST_MANIFEST.paths.grave}?v=1`);
    this.load.image(SEAT_GHOST_MANIFEST.textures.ghostMale, `${SEAT_GHOST_MANIFEST.paths.ghostMale}?v=1`);
    this.load.image(SEAT_GHOST_MANIFEST.textures.ghostFemale, `${SEAT_GHOST_MANIFEST.paths.ghostFemale}?v=1`);

    for (const id of mapTextures) {
      const ext = /^(day|night|dawn|lobby)/.test(id) ? 'webp' : 'png';
      this.load.image('map_' + id, '/assets/maps/layered/' + id + '.' + ext);
    }
    this.load.spritesheet('map_flames','/assets/maps/layered/flames.png',{frameWidth:320,frameHeight:380});
    this.load.image('map_v2_spirit_forest', '/assets/maps/spirit_forest_base.png?v=2');
  }

  public create(): void {
    this.generateVFXTextures();
    registerRoleAbilityTextures(this);

    if (this.loadErrors.length > 0) {
      console.warn('[PreloadScene] Completed with load errors:', this.loadErrors);
    }

    this.scene.start('CharacterPlayground', { loadErrors: this.loadErrors });
  }

  private generateVFXTextures(): void {
    this.makeCanvasTex('vfx_dust', 24, 24, (ctx) => {
      const grad = ctx.createRadialGradient(12, 12, 2, 12, 12, 11);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.6, 'rgba(255,255,255,0.55)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(12, 12, 11, 0, Math.PI * 2);
      ctx.fill();
    });

    this.makeCanvasTex('vfx_spark', 20, 20, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(10, 1);
      ctx.quadraticCurveTo(11, 9, 19, 10);
      ctx.quadraticCurveTo(11, 11, 10, 19);
      ctx.quadraticCurveTo(9, 11, 1, 10);
      ctx.quadraticCurveTo(9, 9, 10, 1);
      ctx.fill();
    });

    this.makeCanvasTex('vfx_ring', 64, 32, (ctx) => {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(32, 16, 26, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
    });

    this.makeCanvasTex('vfx_heart', 24, 24, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(12, 20);
      ctx.bezierCurveTo(2, 13, 2, 5, 7, 5);
      ctx.bezierCurveTo(10, 5, 12, 7.5, 12, 9);
      ctx.bezierCurveTo(12, 7.5, 14, 5, 17, 5);
      ctx.bezierCurveTo(22, 5, 22, 13, 12, 20);
      ctx.fill();
    });

    this.makeCanvasTex('vfx_confetti', 12, 8, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(1, 1, 10, 6);
    });

    this.makeCanvasTex('vfx_steam', 24, 24, (ctx) => {
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.arc(9, 13, 6, 0, Math.PI * 2);
      ctx.arc(15, 12, 6.5, 0, Math.PI * 2);
      ctx.arc(12, 9, 5.5, 0, Math.PI * 2);
      ctx.fill();
    });

    this.makeCanvasTex('vfx_tear', 14, 18, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(7, 1);
      ctx.quadraticCurveTo(13, 9, 12, 13);
      ctx.arc(7, 13, 5, 0, Math.PI);
      ctx.quadraticCurveTo(1, 9, 7, 1);
      ctx.fill();
    });

    this.makeCanvasTex('vfx_exclaim', 32, 36, (ctx) => {
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#7c2d12';
      ctx.lineWidth = 3;
      ctx.font = 'bold 28px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeText('!', 16, 19);
      ctx.fillText('!', 16, 19);
    });

    this.makeCanvasTex('vfx_thought', 46, 36, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(14, 15, 9, 0, Math.PI * 2);
      ctx.arc(24, 12, 10, 0, Math.PI * 2);
      ctx.arc(33, 15, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(12, 10, 22, 11);
      ctx.beginPath();
      ctx.arc(10, 28, 3.5, 0, Math.PI * 2);
      ctx.arc(6, 33, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(17, 15, 2, 0, Math.PI * 2);
      ctx.arc(23, 15, 2, 0, Math.PI * 2);
      ctx.arc(29, 15, 2, 0, Math.PI * 2);
      ctx.fill();
    });

    this.makeCanvasTex('vfx_zzz', 24, 24, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1e3a8a';
      ctx.lineWidth = 2.5;
      ctx.font = 'bold 18px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeText('Z', 12, 13);
      ctx.fillText('Z', 12, 13);
    });

    this.makeCanvasTex('vfx_note', 24, 24, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.font = 'bold 20px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeText('♪', 12, 13);
      ctx.fillText('♪', 12, 13);
    });

    // --- NEW CHARACTER PACK 01 VFX TEXTURES ---
    this.makeCanvasTex('vfx_glow', 64, 64, (ctx) => {
      const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255,255,255,0.9)');
      grad.addColorStop(0.45, 'rgba(255,255,255,0.35)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(32, 32, 30, 0, Math.PI * 2);
      ctx.fill();
    });

    this.makeCanvasTex('vfx_pixel', 14, 14, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, 2, 10, 10);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(2, 2, 10, 10);
    });

    this.makeCanvasTex('vfx_question', 28, 32, (ctx) => {
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 3;
      ctx.font = 'bold 24px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeText('?', 14, 17);
      ctx.fillText('?', 14, 17);
    });

    this.makeCanvasTex('vfx_bulb', 34, 38, (ctx) => {
      const grad = ctx.createRadialGradient(17, 14, 2, 17, 14, 14);
      grad.addColorStop(0, '#fef9c3');
      grad.addColorStop(0.65, '#facc15');
      grad.addColorStop(1, 'rgba(250,204,21,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(17, 14, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(17, 14, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(13, 23, 8, 6);
      ctx.strokeRect(13, 23, 8, 6);
    });

    this.makeCanvasTex('vfx_petal', 18, 14, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(9, 7, 7.5, 4.5, 0.3, 0, Math.PI * 2);
      ctx.fill();
    });

    this.makeCanvasTex('vfx_orb', 36, 36, (ctx) => {
      const grad = ctx.createRadialGradient(18, 18, 2, 18, 18, 16);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.45, 'rgba(147,197,253,0.95)');
      grad.addColorStop(0.8, 'rgba(167,139,250,0.45)');
      grad.addColorStop(1, 'rgba(167,139,250,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(18, 18, 16, 0, Math.PI * 2);
      ctx.fill();
    });

    this.makeCanvasTex('vfx_rune', 76, 42, (ctx) => {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(38, 21, 32, 15, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(38, 21, 22, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Subtle geometric magic crosshairs
      ctx.beginPath();
      ctx.moveTo(10, 21);
      ctx.lineTo(66, 21);
      ctx.moveTo(38, 7);
      ctx.lineTo(38, 35);
      ctx.stroke();
    });

    this.makeCanvasTex('vfx_star', 22, 22, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a1 = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const a2 = a1 + Math.PI / 5;
        ctx.lineTo(11 + Math.cos(a1) * 9.5, 11 + Math.sin(a1) * 9.5);
        ctx.lineTo(11 + Math.cos(a2) * 4.2, 11 + Math.sin(a2) * 4.2);
      }
      ctx.closePath();
      ctx.fill();
    });

    this.makeCanvasTex('vfx_cyber', 24, 24, (ctx) => {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(4, 4, 16, 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('01', 12, 12);
    });

    // Classic pentagon football prop texture (28x28)
    this.makeCanvasTex('prop_football', 28, 28, (ctx) => {
      const cx = 14;
      const cy = 14;
      const r = 11.5;
      // White sphere with soft shading
      const grad = ctx.createRadialGradient(10, 10, 2, 14, 14, 12);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.75, '#e2e8f0');
      grad.addColorStop(1, '#94a3b8');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Center black pentagon
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const px = cx + Math.cos(a) * 4.2;
        const py = cy + Math.sin(a) * 4.2;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      // Seam lines & edge patches
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 4.2, cy + Math.sin(a) * 4.2);
        ctx.lineTo(cx + Math.cos(a) * 10.2, cy + Math.sin(a) * 10.2);
        ctx.stroke();
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * 10.6, cy + Math.sin(a) * 10.6, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp outline
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Original unbranded golden trophy prop (34x38)
    this.makeCanvasTex('prop_trophy', 34, 38, (ctx) => {
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      // Handles
      ctx.beginPath();
      ctx.arc(9, 13, 5, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(25, 13, 5, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.stroke();
      // Cup body
      const grad = ctx.createLinearGradient(8, 5, 26, 20);
      grad.addColorStop(0, '#fef08a');
      grad.addColorStop(0.5, '#facc15');
      grad.addColorStop(1, '#d97706');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(9, 6);
      ctx.lineTo(25, 6);
      ctx.quadraticCurveTo(24, 21, 17, 23);
      ctx.quadraticCurveTo(10, 21, 9, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Stem & base
      ctx.fillRect(15, 23, 4, 7);
      ctx.strokeRect(15, 23, 4, 7);
      ctx.fillStyle = '#92400e';
      ctx.fillRect(10, 30, 14, 5);
      ctx.strokeRect(10, 30, 14, 5);
    });

    // Open book prop (34x28)
    this.makeCanvasTex('prop_book', 34, 28, (ctx) => {
      ctx.fillStyle = '#b45309';
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2;
      ctx.fillRect(3, 6, 28, 18);
      ctx.strokeRect(3, 6, 28, 18);
      ctx.fillStyle = '#fefce8';
      ctx.fillRect(5, 8, 11, 14);
      ctx.fillRect(18, 8, 11, 14);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1;
      for (let y = 11; y <= 19; y += 3) {
        ctx.beginPath();
        ctx.moveTo(7, y);
        ctx.lineTo(14, y);
        ctx.moveTo(20, y);
        ctx.lineTo(27, y);
        ctx.stroke();
      }
    });

    // Studio microphone prop (24x34)
    this.makeCanvasTex('prop_mic', 24, 34, (ctx) => {
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(7, 4, 10, 15, 5);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(8, 10);
      ctx.lineTo(16, 10);
      ctx.moveTo(8, 14);
      ctx.lineTo(16, 14);
      ctx.stroke();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(12, 19);
      ctx.lineTo(12, 29);
      ctx.moveTo(6, 29);
      ctx.lineTo(18, 29);
      ctx.stroke();
    });

    // Fanned playing cards prop (32x28)
    this.makeCanvasTex('prop_cards', 32, 28, (ctx) => {
      const drawCard = (x: number, y: number, rot: number, color: string) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.6;
        ctx.fillRect(-6, -9, 12, 18);
        ctx.strokeRect(-6, -9, 12, 18);
        ctx.fillStyle = color;
        ctx.fillRect(-2, -3, 4, 6);
        ctx.restore();
      };
      drawCard(11, 15, -0.25, '#dc2626');
      drawCard(16, 14, 0, '#1e293b');
      drawCard(21, 15, 0.25, '#dc2626');
    });

    // Pair of dice prop (28x24)
    this.makeCanvasTex('prop_dice', 28, 24, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.8;
      ctx.fillRect(2, 4, 12, 12);
      ctx.strokeRect(2, 4, 12, 12);
      ctx.fillRect(14, 8, 12, 12);
      ctx.strokeRect(14, 8, 12, 12);
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(8, 10, 1.8, 0, Math.PI * 2);
      ctx.arc(18, 12, 1.5, 0, Math.PI * 2);
      ctx.arc(22, 16, 1.5, 0, Math.PI * 2);
      ctx.fill();
    });

    this.generateChibiHandTextures();
  }

  /**
   * Generates 13 interchangeable chibi hand-pose textures in matching warm peach (#FFD2A6)
   * and dark-brown ink (#3B2216) line art for expressive gestures and prop gripping.
   */
  private generateChibiHandTextures(): void {
    const skin = '#ffd2a6';
    const shade = '#f2b885';
    const ink = '#3b2216';

    const drawBase = (
      key: string,
      fn: (ctx: CanvasRenderingContext2D) => void
    ) => {
      this.makeCanvasTex(key, 28, 28, (ctx) => {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.2;
        fn(ctx);
      });
    };

    // 1. Open palm / wave / clap / face-cover
    const drawOpenPalm = (ctx: CanvasRenderingContext2D) => {
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.arc(14, 16, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // 4 fingers + thumb
      const fingers = [
        [9, 9, 2.2, 5],
        [12.5, 7, 2.2, 6],
        [16, 7.5, 2.2, 5.8],
        [19.5, 10, 2.0, 4.8],
      ];
      for (const [fx, fy, fw, fh] of fingers) {
        ctx.fillStyle = skin;
        ctx.beginPath();
        ctx.roundRect(fx - fw / 2, fy - fh / 2, fw * 1.4, fh + 2, 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(7.5, 16, 3.2, 2.1, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };
    drawBase('hand_open', drawOpenPalm);
    drawBase('hand_wave', drawOpenPalm);
    drawBase('hand_clap', drawOpenPalm);
    drawBase('hand_face_cover', drawOpenPalm);

    // 2. Closed fist / grip / hold / relaxed
    const drawFist = (ctx: CanvasRenderingContext2D) => {
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.roundRect(7, 9, 14, 12, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.moveTo(9, 15);
      ctx.lineTo(19, 15);
      ctx.stroke();
    };
    drawBase('hand_fist', drawFist);
    drawBase('hand_grip', drawFist);
    drawBase('hand_hold', drawFist);
    drawBase('hand_relaxed', drawFist);

    // 3. Pointing finger
    drawBase('hand_point', (ctx) => {
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.roundRect(8, 13, 12, 10, 4);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(12, 3, 4.2, 12, 2);
      ctx.fill();
      ctx.stroke();
    });

    // 4. Thumbs up
    drawBase('hand_thumbs_up', (ctx) => {
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.roundRect(9, 12, 12, 10, 4);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(10, 4, 4.5, 10, 2);
      ctx.fill();
      ctx.stroke();
    });

    // 5. Thumbs down
    drawBase('hand_thumbs_down', (ctx) => {
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.roundRect(9, 6, 12, 10, 4);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(10, 14, 4.5, 10, 2);
      ctx.fill();
      ctx.stroke();
    });

    // 6. Peace sign (V)
    drawBase('hand_peace', (ctx) => {
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.roundRect(8, 13, 12, 10, 4);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.translate(12, 13);
      ctx.rotate(-0.22);
      ctx.beginPath();
      ctx.roundRect(-2, -10, 3.8, 11, 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(16, 13);
      ctx.rotate(0.22);
      ctx.beginPath();
      ctx.roundRect(-1.8, -10, 3.8, 11, 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    // 7. Finger heart (hand + tiny pink heart)
    drawBase('hand_finger_heart', (ctx) => {
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.roundRect(8, 12, 12, 11, 4.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(14, 11);
      ctx.bezierCurveTo(9, 7, 9, 3, 12, 3);
      ctx.bezierCurveTo(13.5, 3, 14, 4.2, 14, 5);
      ctx.bezierCurveTo(14, 4.2, 14.5, 3, 16, 3);
      ctx.bezierCurveTo(19, 3, 19, 7, 14, 11);
      ctx.fill();
    });

    // Generate per-character hand pose textures for active characters
    for (const charId of ACTIVE_CHARACTER_IDS) {
      const palette = CHARACTER_HAND_PALETTES[charId];
      for (const pose of ALL_UNIVERSAL_HAND_POSES) {
        const key = getCharacterHandTextureKey(charId, pose);
        this.makeCanvasTex(key, 36, 36, (ctx) => {
          drawChibiHandPose(ctx, pose, palette);
        });
      }
    }

    // Small universal emote VFX icons (thumbs-up, thumbs-down, laugh emoji, question mark)
    this.makeCanvasTex('vfx_thumbs_up', 28, 28, (ctx) => {
      ctx.font = '20px Segoe UI Emoji, Apple Color Emoji, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('👍', 14, 15);
    });
    this.makeCanvasTex('vfx_thumbs_down', 28, 28, (ctx) => {
      ctx.font = '20px Segoe UI Emoji, Apple Color Emoji, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('👎', 14, 15);
    });
    this.makeCanvasTex('vfx_laugh_emoji', 28, 28, (ctx) => {
      ctx.font = '20px Segoe UI Emoji, Apple Color Emoji, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('😆', 14, 15);
    });
    this.makeCanvasTex('vfx_question', 24, 28, (ctx) => {
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 3;
      ctx.font = 'bold 22px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeText('?', 12, 15);
      ctx.fillText('?', 12, 15);
    });
  }

  private makeCanvasTex(
    key: string,
    w: number,
    h: number,
    draw: (ctx: CanvasRenderingContext2D) => void
  ): void {
    if (this.textures.exists(key)) return;
    const canvasTex = this.textures.createCanvas(key, w, h);
    if (!canvasTex) return;
    const ctx = canvasTex.getContext();
    draw(ctx);
    canvasTex.refresh();
  }
}

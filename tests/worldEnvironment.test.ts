import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { DayNightController } from '@/world/DayNightController';
import {
  ENVIRONMENT_ASSET_CATALOG,
  getEnvironmentAssetsByCategory,
} from '@/world/EnvironmentAssetCatalog';
import { ENV_DEPTH, WORLD_MAP_DESCRIPTORS } from '@/world/EnvironmentLayers';
import { SpiritSpectatorGuard } from '@/world/SpiritSpectatorGuard';
import {
  V2_TAVERN_BENCHES,
  V2_VILLAGE_BENCHES,
  V2_WORLD_HEIGHT,
  V2_WORLD_WIDTH,
} from '@/world/VillageV2Layout';

describe('70-Item Environmental Asset Collection & Manifest', () => {
  it('verifies exact category counts (20 nature, 15 buildings, 10 campfire, 15 role equipment, 10 effects) and valid transparent PNGs on disk', async () => {
    expect(ENVIRONMENT_ASSET_CATALOG.length).toBe(70);
    expect(getEnvironmentAssetsByCategory('nature').length).toBe(20);
    expect(getEnvironmentAssetsByCategory('buildings').length).toBe(15);
    expect(getEnvironmentAssetsByCategory('campfire').length).toBe(10);
    expect(getEnvironmentAssetsByCategory('role_equipment').length).toBe(15);
    expect(getEnvironmentAssetsByCategory('effects').length).toBe(10);

    for (const spec of ENVIRONMENT_ASSET_CATALOG) {
      const diskPath = path.resolve('public', spec.path.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing environment asset: ${spec.path}`).toBe(true);
      const meta = await sharp(diskPath).metadata();
      expect(meta.width).toBe(spec.width);
      expect(meta.height).toBe(spec.height);
      expect(meta.hasAlpha).toBe(true);
    }

    expect(fs.existsSync(path.resolve('public/assets/environment/manifest.json'))).toBe(true);
    expect(fs.existsSync(path.resolve('docs/ENVIRONMENT_ASSET_MANIFEST.md'))).toBe(true);
  });
});

describe('11-Layer Architecture, Shared Village Layout & Smooth Day/Night Transitions', () => {
  it('enforces strictly ordered layer depth bands and identical layout flag across Day, Night, and Dawn village maps', () => {
    expect(ENV_DEPTH.SKY).toBeLessThan(ENV_DEPTH.MOUNTAINS);
    expect(ENV_DEPTH.MOUNTAINS).toBeLessThan(ENV_DEPTH.GROUND);
    expect(ENV_DEPTH.GROUND).toBeLessThan(ENV_DEPTH.LOW_DECOR);
    expect(ENV_DEPTH.LOW_DECOR).toBeLessThan(ENV_DEPTH.Y_SORT_OFFSET);
    expect(ENV_DEPTH.Y_SORT_OFFSET).toBeLessThan(ENV_DEPTH.FOREGROUND);
    expect(ENV_DEPTH.FOREGROUND).toBeLessThan(ENV_DEPTH.LIGHTING);
    expect(ENV_DEPTH.LIGHTING).toBeLessThan(ENV_DEPTH.WEATHER);
    expect(ENV_DEPTH.WEATHER).toBeLessThan(ENV_DEPTH.WORLD_UI);

    // Maps 02, 03, 04, and 05 (Judgment State) MUST share the exact same physical village layout
    expect(WORLD_MAP_DESCRIPTORS.village_day.usesSharedVillageLayout).toBe(true);
    expect(WORLD_MAP_DESCRIPTORS.village_night.usesSharedVillageLayout).toBe(true);
    expect(WORLD_MAP_DESCRIPTORS.village_dawn.usesSharedVillageLayout).toBe(true);
    expect(WORLD_MAP_DESCRIPTORS.judgment_plaza.usesSharedVillageLayout).toBe(true);
    expect(ENV_DEPTH.MOUNTAINS).toBeLessThan(ENV_DEPTH.DISTANT_FOREST);
    expect(ENV_DEPTH.DISTANT_FOREST).toBeLessThan(ENV_DEPTH.GROUND);
    expect(ENV_DEPTH.GROUND).toBeLessThan(ENV_DEPTH.RIVER);
    expect(ENV_DEPTH.RIVER).toBeLessThan(ENV_DEPTH.LOW_DECOR);
    expect(ENV_DEPTH.LOW_DECOR).toBeLessThan(ENV_DEPTH.BUILDING_SHADOWS);
    expect(ENV_DEPTH.BUILDING_SHADOWS).toBeLessThan(ENV_DEPTH.Y_SORT_OFFSET);
  });

  it('verifies Premium Environment V2 2560x1440 concept, 1920x1080 base maps, 12 non-overlapping directional benches & layered props', async () => {
    expect(V2_WORLD_WIDTH).toBe(1280);
    expect(V2_WORLD_HEIGHT).toBe(720);
    expect(V2_VILLAGE_BENCHES.length).toBe(12);
    expect(V2_TAVERN_BENCHES.length).toBe(12);

    // Every pair of the 12 village seats must have generous separation (no overlapping players!)
    for (let i = 0; i < V2_VILLAGE_BENCHES.length; i++) {
      for (let j = i + 1; j < V2_VILLAGE_BENCHES.length; j++) {
        const a = V2_VILLAGE_BENCHES[i];
        const b = V2_VILLAGE_BENCHES[j];
        expect(Math.hypot(a.sitX - b.sitX, a.sitY - b.sitY)).toBeGreaterThan(68);
      }
    }

    const conceptMeta = await sharp(path.resolve('public/assets/maps/village_concept_day.png')).metadata();
    expect(conceptMeta.width).toBe(2560);
    expect(conceptMeta.height).toBe(1440);

    for (const mapFile of [
      'village_base_day.png',
      'village_base_night.png',
      'village_base_dawn.png',
      'tavern_lobby_base.png',
      'spirit_forest_base.png',
    ]) {
      const m = await sharp(path.resolve('public/assets/maps', mapFile)).metadata();
      expect(m.width).toBe(1920);
      expect(m.height).toBe(1080);
    }

    for (let i = 1; i <= 12; i++) {
      const p = path.resolve(`public/assets/environment/v2/seat_${String(i).padStart(2, '0')}.png`);
      expect(fs.existsSync(p), `Missing directional bench ${p}`).toBe(true);
      const m = await sharp(p).metadata();
      expect(m.hasAlpha).toBe(true);
    }

    for (const prop of [
      'campfire_pit_v2.png',
      'campfire_flames_v2.png',
      'judgment_platform_v2.png',
      'tavern_table_v2.png',
      'fg_pine_left.png',
      'fg_pine_right.png',
    ]) {
      const p = path.resolve('public/assets/environment/v2', prop);
      expect(fs.existsSync(p), `Missing V2 layered prop ${prop}`).toBe(true);
      const m = await sharp(p).metadata();
      expect(m.hasAlpha).toBe(true);
    }
  });

  it('smoothly interpolates Day -> Sunset -> Night -> Dawn lighting without abrupt jumps', () => {
    const ctrl = new DayNightController();
    ctrl.setPhaseImmediate('day');
    const dayState = ctrl.getState();
    expect(dayState.sunAlpha).toBe(1);
    expect(dayState.moonAlpha).toBe(0);

    ctrl.transitionTo('night', 1000);
    const midState = ctrl.update(500);
    // Mid-transition must be smoothly blended between day and night!
    expect(midState.moonAlpha).toBeGreaterThan(0.2);
    expect(midState.moonAlpha).toBeLessThan(0.8);
    expect(midState.windowGlowAlpha).toBeGreaterThan(dayState.windowGlowAlpha);

    const nightState = ctrl.update(600);
    expect(nightState.moonAlpha).toBe(1);
    expect(nightState.starsAlpha).toBeGreaterThan(0.8);
    expect(nightState.windowGlowAlpha).toBeGreaterThan(0.9);

    ctrl.transitionTo('dawn', 1000);
    const dawnState = ctrl.update(1100);
    expect(dawnState.sunAlpha).toBeGreaterThan(0.7);
    expect(dawnState.sunRayAlpha).toBeGreaterThan(0.25);
  });
});

describe('Map 06 Spirit Forest Spectator Isolation', () => {
  it('prevents spectator messages and information from leaking to active living players', () => {
    const guard = new SpiritSpectatorGuard();
    const living = { playerId: 'alive_1', isAlive: true };
    const ghost = { playerId: 'ghost_1', isAlive: false };

    expect(guard.canAccessSpiritForest(living)).toBe(false);
    expect(guard.canAccessSpiritForest(ghost)).toBe(true);

    // Living player cannot access spirit channel; ghost cannot talk in living channel
    expect(guard.postMessage(living, 'Living', 'Peek?', 'spirit_forest').ok).toBe(false);
    expect(guard.postMessage(ghost, 'Ghost', 'Wolf is Player 3!', 'living').ok).toBe(false);

    // Valid posts in their respective channels
    expect(guard.postMessage(living, 'Living', 'Who is suspicious?', 'living').ok).toBe(true);
    expect(guard.postMessage(ghost, 'Ghost', 'Secret dead chat info', 'spirit_forest').ok).toBe(true);

    // Living player sees ONLY living chat (0 spirit forest leaks!)
    const livingInbox = guard.getVisibleMessagesFor(living);
    expect(livingInbox.length).toBe(1);
    expect(livingInbox[0].channel).toBe('living');

    // Eliminated spectator can watch both living chat and spirit forest chat
    const ghostInbox = guard.getVisibleMessagesFor(ghost);
    expect(ghostInbox.length).toBe(2);
  });
});

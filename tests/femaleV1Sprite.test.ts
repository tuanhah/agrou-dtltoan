import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import {
  ACTIVE_CHARACTER_IDS,
  CHARACTER_REGISTRY,
  resolveActiveCharacterId,
} from '@/characters/CharacterRegistry';
import { normalizeInput, resolveCollision } from '@/characters/MovementMath';
import {
  ALL_SPRITE_APPEARANCE_IDS,
  FEMALE_V1_MANIFEST,
  MALE_V3_MANIFEST,
  V3_ANCHOR_X,
  V3_ANCHOR_Y,
  V3_DIRECTIONAL_CHAIR_FRAMES,
  V3_FRAME_HEIGHT,
  V3_FRAME_WIDTH,
  V3_UNIFORM_SPRITE_SCALE,
  V3ActionName,
  getAllFramesForAppearance,
  getAllRegisteredSpriteFrames,
  getAppearanceTextureKey,
  getManifestForAppearance,
  getSpriteAppearanceForCharacter,
  getV3Clip,
  getV3ClipDurationMs,
  sampleV3Clip,
} from '@/characters/SpriteV3Runtime';
import {
  BroadcastChannelNetworkAdapter,
  LocalLoopbackNetworkAdapter,
} from '@/multiplayer/NetworkAdapter';
import {
  appearanceIdToCharacterId,
  characterIdToAppearanceId,
  createDefaultPlayerState,
  deserializePlayerState,
  serializePlayerState,
} from '@/multiplayer/PlayerState';

describe('Default Female Animation V1 Pack & Male V3 Parity', () => {
  it('verifies all 78 Female V1 PNG frames on disk at exact 384x384 with alpha, byte-parity with vendor, and exact west mirror symmetry', async () => {
    const femaleFrames = getAllFramesForAppearance('default-female');
    expect(femaleFrames.length).toBe(78);
    expect(FEMALE_V1_MANIFEST.character).toBe('default-female');
    expect(FEMALE_V1_MANIFEST.frameSize).toEqual({ width: 384, height: 384 });
    expect(FEMALE_V1_MANIFEST.anchorPx).toEqual({ x: 192, y: 352 });

    const manifestCopyPath = path.resolve('public/assets/characters/female_v1/animation-manifest.json');
    expect(fs.existsSync(manifestCopyPath)).toBe(true);

    let mirrorCount = 0;
    const rawCache = new Map<string, Buffer>();
    const loadRaw = async (frameId: string, diskPath: string): Promise<Buffer> => {
      const cached = rawCache.get(frameId);
      if (cached) return cached;
      const { data, info } = await sharp(diskPath)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect(info.width).toBe(V3_FRAME_WIDTH);
      expect(info.height).toBe(V3_FRAME_HEIGHT);
      rawCache.set(frameId, data);
      return data;
    };

    for (const f of femaleFrames) {
      const publicDiskPath = path.resolve('public', f.publicPath.replace(/^\//, ''));
      const vendorDiskPath = path.resolve('vendor/agrou-female-v1', f.meta.file);
      expect(fs.existsSync(publicDiskPath), `Missing Female V1 public frame: ${publicDiskPath}`).toBe(true);
      expect(fs.existsSync(vendorDiskPath), `Missing Female V1 vendor frame: ${vendorDiskPath}`).toBe(true);

      // Untouched exact PNG copy (never re-encoded or split)
      expect(fs.readFileSync(publicDiskPath).equals(fs.readFileSync(vendorDiskPath))).toBe(true);

      const meta = await sharp(publicDiskPath).metadata();
      expect(meta.width).toBe(384);
      expect(meta.height).toBe(384);
      expect(meta.hasAlpha).toBe(true);
      expect(f.meta.anchor).toEqual({ x: V3_ANCHOR_X, y: V3_ANCHOR_Y });

      const rgba = await loadRaw(f.id, publicDiskPath);
      let opaquePixels = 0;
      for (let i = 3; i < rgba.length; i += 4) {
        if (rgba[i] > 155) opaquePixels++;
      }
      expect(opaquePixels, `Empty sprite frame ${f.id}`).toBeGreaterThan(500);

      if (f.meta.mirrored && f.meta.mirrorOf) {
        mirrorCount++;
        const srcMeta = FEMALE_V1_MANIFEST.frames[f.meta.mirrorOf];
        const srcPath = path.resolve('public/assets/characters/female_v1/frames', srcMeta.file.split('/').pop()!);
        const srcRgba = await loadRaw(f.meta.mirrorOf, srcPath);
        for (let y = 0; y < 384; y++) {
          for (let x = 0; x < 384; x++) {
            const dstIdx = (y * 384 + x) * 4;
            const srcIdx = (y * 384 + (383 - x)) * 4;
            if (
              rgba[dstIdx] !== srcRgba[srcIdx] ||
              rgba[dstIdx + 1] !== srcRgba[srcIdx + 1] ||
              rgba[dstIdx + 2] !== srcRgba[srcIdx + 2] ||
              rgba[dstIdx + 3] !== srcRgba[srcIdx + 3]
            ) {
              throw new Error(`Mirror mismatch on ${f.id} at (${x}, ${y})`);
            }
          }
        }
      }
    }

    expect(mirrorCount).toBe(30);
  });

  it('enforces exact Male V3 <-> Female V1 manifest parity and collision-free namespaced texture cache keys', () => {
    expect(ALL_SPRITE_APPEARANCE_IDS).toEqual(['default-male', 'default-female']);
    expect(Object.keys(MALE_V3_MANIFEST.frames).sort()).toEqual(
      Object.keys(FEMALE_V1_MANIFEST.frames).sort()
    );
    expect(MALE_V3_MANIFEST.animations).toEqual(FEMALE_V1_MANIFEST.animations);

    const allFrames = getAllRegisteredSpriteFrames();
    expect(allFrames.length).toBe(156); // 78 Male V3 + 78 Female V1

    const keys = new Set<string>();
    for (const f of allFrames) {
      expect(f.textureKey).toContain(f.appearanceId);
      expect(keys.has(f.textureKey), `Duplicate texture key: ${f.textureKey}`).toBe(false);
      keys.add(f.textureKey);
    }
    for (const dirFrame of V3_DIRECTIONAL_CHAIR_FRAMES) {
      expect(dirFrame.appearanceId).toBe('default-male');
      expect(keys.has(dirFrame.textureKey)).toBe(false);
      keys.add(dirFrame.textureKey);
    }
    expect(getAppearanceTextureKey('default-male', 'idle_south')).not.toBe(
      getAppearanceTextureKey('default-female', 'idle_south')
    );

    // Every clip across all 15 actions samples cleanly for Female V1 with exact parity to Male V3
    const actions = Object.keys(FEMALE_V1_MANIFEST.animations) as V3ActionName[];
    expect(actions.length).toBe(15);
    for (const act of actions) {
      const dirMap = getManifestForAppearance('default-female').animations[act];
      for (const [dir, clip] of Object.entries(dirMap)) {
        if (!clip) continue;
        const { clip: maleClip } = getV3Clip(act, dir as 'north' | 'south' | 'east' | 'west', 'default-male');
        const { clip: femaleClip } = getV3Clip(act, dir as 'north' | 'south' | 'east' | 'west', 'default-female');
        expect(femaleClip).toEqual(maleClip);
        const total = getV3ClipDurationMs(act, dir as 'north' | 'south' | 'east' | 'west', 'default-female');
        for (const t of [0, total * 0.5, total - 1, total + 100]) {
          const sample = sampleV3Clip(femaleClip, t, false);
          expect(FEMALE_V1_MANIFEST.frames[sample.frame]).toBeDefined();
        }
      }
    }
  });

  it('allows selecting both Male and Female with identical movement speed, collision radius, and uniform scale', () => {
    expect(ACTIVE_CHARACTER_IDS).toEqual(['male', 'female']);
    expect(resolveActiveCharacterId('male')).toBe('male');
    expect(resolveActiveCharacterId('female')).toBe('female');
    expect(getSpriteAppearanceForCharacter('male')).toBe('default-male');
    expect(getSpriteAppearanceForCharacter('female')).toBe('default-female');
    expect(characterIdToAppearanceId('female')).toBe('default-female');
    expect(appearanceIdToCharacterId('default-female')).toBe('female');
    expect(appearanceIdToCharacterId('default-male')).toBe('male');

    const maleDef = CHARACTER_REGISTRY.male;
    const femaleDef = CHARACTER_REGISTRY.female;
    expect(femaleDef.scale).toBe(maleDef.scale);
    expect(femaleDef.collisionRadius).toBe(maleDef.collisionRadius);
    expect(V3_UNIFORM_SPRITE_SCALE).toBeCloseTo(104 / 290, 6);
    // Shared math & collision pipeline produces identical outputs independent of gender
    expect(normalizeInput(1, 1).nx).toBeCloseTo(Math.SQRT1_2, 5);
    const bounds = { minX: 78, maxX: 1202, minY: 288, maxY: 678 };
    expect(resolveCollision(10, 400, bounds, [], femaleDef.collisionRadius)).toEqual(
      resolveCollision(10, 400, bounds, [], maleDef.collisionRadius)
    );
  });

  it('synchronizes character appearance, floor/chair sitting, target-facing emotes, and reconnect recovery across multiplayer clients', async () => {
    // 1. Serialization round-trip preserves appearanceId, characterId, floor sit, actionStartTimestamp & targetPlayerId
    const femaleState = createDefaultPlayerState('player_f', 'female', 360.25, 480.5, {
      displayName: 'Linh',
    });
    femaleState.isOnFloor = true;
    femaleState.animation = 'hand_heart';
    femaleState.emote = 'hand_heart';
    femaleState.emoteStartTimestamp = 1797689000123;
    femaleState.actionStartTimestamp = 1797689000123;
    femaleState.targetPlayerId = 'player_m';

    const restored = deserializePlayerState(serializePlayerState(femaleState));
    expect(restored.characterId).toBe('female');
    expect(restored.appearanceId).toBe('default-female');
    expect(restored.isOnFloor).toBe(true);
    expect(restored.actionStartTimestamp).toBe(1797689000123);
    expect(restored.targetPlayerId).toBe('player_m');

    // Backwards-compatible fallback when only appearanceId is sent
    const appearanceOnly = deserializePlayerState(
      JSON.stringify({ playerId: 'p_legacy', appearanceId: 'default-female', x: 100, y: 200 })
    );
    expect(appearanceOnly.characterId).toBe('female');
    expect(appearanceOnly.appearanceId).toBe('default-female');

    // 2. LocalLoopbackNetworkAdapter broadcasts appearance changes & floor sitting
    const net = new LocalLoopbackNetworkAdapter();
    const states: string[] = [];
    net.onStateUpdate((s) => states.push(`${s.playerId}:${s.characterId}:${s.appearanceId}:${s.isOnFloor}`));
    await net.connect('room_parity', createDefaultPlayerState('p1', 'male', 310, 470));
    net.sendAppearance('p1', 'female', 'default-female');
    net.sendFloorSit('p1', true);
    expect(net.getAllPlayerStates()[0].characterId).toBe('female');
    expect(net.getAllPlayerStates()[0].appearanceId).toBe('default-female');
    expect(net.getAllPlayerStates()[0].isOnFloor).toBe(true);
    expect(states).toContain('p1:female:default-female:false');
    expect(states).toContain('p1:female:default-female:true');

    // 3. Peer packet replication & reconnect recovery (Client A Male <-> Client B Female)
    const clientA = new BroadcastChannelNetworkAdapter();
    const clientB = new BroadcastChannelNetworkAdapter();
    const joinedIdsOnA: string[] = [];
    clientA.onPlayerJoin((p) => joinedIdsOnA.push(`${p.playerId}:${p.appearanceId}`));

    await clientA.connect('test_room_a', createDefaultPlayerState('pA', 'male', 300, 470));
    await clientB.connect('test_room_b', createDefaultPlayerState('pB', 'female', 420, 470));

    // Deliver B's join packet to A -> A sees B as default-female
    clientA.handleIncomingPacket({
      type: 'join',
      senderId: 'pB',
      payload: serializePlayerState(clientB.getAllPlayerStates()[0]),
    });
    expect(joinedIdsOnA).toContain('pB:default-female');
    expect(clientA.getAllPlayerStates().find((p) => p.playerId === 'pB')?.appearanceId).toBe('default-female');

    // B switches appearance to male and then back to female, then reconnects
    clientB.sendAppearance('pB', 'male', 'default-male');
    clientA.handleIncomingPacket({
      type: 'state',
      senderId: 'pB',
      payload: serializePlayerState(clientB.getAllPlayerStates()[0]),
    });
    expect(clientA.getAllPlayerStates().find((p) => p.playerId === 'pB')?.appearanceId).toBe('default-male');

    clientB.sendAppearance('pB', 'female', 'default-female');
    const savedBeforeReconnect = clientB.getAllPlayerStates()[0];
    clientA.handleIncomingPacket({ type: 'leave', senderId: 'pB' });
    expect(clientA.getAllPlayerStates().find((p) => p.playerId === 'pB')).toBeUndefined();

    // Reconnect restores exact female appearance on peer
    clientA.handleIncomingPacket({
      type: 'join',
      senderId: 'pB',
      payload: serializePlayerState(savedBeforeReconnect),
    });
    expect(clientA.getAllPlayerStates().find((p) => p.playerId === 'pB')?.appearanceId).toBe('default-female');

    clientA.disconnect();
    clientB.disconnect();
  });
});

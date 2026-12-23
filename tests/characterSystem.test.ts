import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ANIMATION_CATALOG } from '@/characters/AnimationCatalog';
import { CharacterAnimator } from '@/characters/CharacterAnimator';
import { ALL_CHARACTER_IDS, CHARACTER_REGISTRY } from '@/characters/CharacterRegistry';
import {
  normalizeInput,
  resolveCollision,
  vectorToDirection8,
} from '@/characters/MovementMath';
import { CharacterStateMachine } from '@/characters/CharacterStateMachine';
import { SeatManager } from '@/interactions/SeatManager';
import { LocalLoopbackNetworkAdapter } from '@/multiplayer/NetworkAdapter';
import {
  createDefaultPlayerState,
  deserializePlayerState,
  Direction8,
  serializePlayerState,
} from '@/multiplayer/PlayerState';

describe('1. Processed 12-Character Assets & Real Sprite Sheets', () => {
  const base = path.resolve(process.cwd(), 'public', 'assets', 'characters');
  const views = ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'];

  it('registers all 12 characters with complete portraits and directional views on disk', () => {
    expect(ALL_CHARACTER_IDS.length).toBe(12);
    expect(fs.existsSync(path.join(base, 'manifest.json'))).toBe(true);

    for (const id of ALL_CHARACTER_IDS) {
      const def = CHARACTER_REGISTRY[id];
      expect(def).toBeDefined();

      const portraitPath = path.join(base, id, 'portrait.png');
      expect(fs.existsSync(portraitPath), `Missing portrait ${portraitPath}`).toBe(true);
      expect(fs.statSync(portraitPath).size).toBeGreaterThan(200);

      for (const v of views) {
        const p = path.join(base, id, 'views', `${v}.png`);
        expect(fs.existsSync(p), `Missing ${p}`).toBe(true);
        expect(fs.statSync(p).size).toBeGreaterThan(200);
      }
    }
  });

  it('exports real multi-frame Phaser sprite sheets for Default Male (idle, 4-dir walk, sit)', () => {
    const animDir = path.resolve(process.cwd(), 'public', 'assets', 'animations', 'male');
    const sheets = ['idle.png', 'walk_south.png', 'walk_east.png', 'walk_west.png', 'walk_north.png', 'sit.png'];
    for (const s of sheets) {
      const p = path.join(animDir, s);
      expect(fs.existsSync(p), `Missing real sprite sheet ${p}`).toBe(true);
      expect(fs.statSync(p).size).toBeGreaterThan(5000);
    }
  });
});

describe('2. Eight-Direction Movement & Collision', () => {
  it('maps all 8 input vectors to exact compass directions', () => {
    const cases: Array<[number, number, Direction8]> = [
      [0, -1, 'north'],
      [1, -1, 'north-east'],
      [1, 0, 'east'],
      [1, 1, 'south-east'],
      [0, 1, 'south'],
      [-1, 1, 'south-west'],
      [-1, 0, 'west'],
      [-1, -1, 'north-west'],
    ];
    for (const [ix, iy, expected] of cases) {
      expect(vectorToDirection8(ix, iy)).toBe(expected);
    }
  });

  it('normalizes diagonal movement so diagonal speed equals cardinal speed', () => {
    const diag = normalizeInput(1, 1);
    expect(Math.hypot(diag.nx, diag.ny)).toBeCloseTo(1, 5);
    const card = normalizeInput(1, 0);
    expect(Math.hypot(card.nx, card.ny)).toBeCloseTo(1, 5);
  });

  it('prevents characters from leaving room bounds or entering the table obstacle', () => {
    const bounds = { minX: 100, maxX: 1180, minY: 140, maxY: 740 };
    const table = [{ cx: 640, cy: 448, rx: 205, ry: 118 }];
    const radius = 20;

    const leftClamped = resolveCollision(-50, 400, bounds, table, radius);
    expect(leftClamped.x).toBe(120);
    const bottomClamped = resolveCollision(500, 999, bounds, table, radius);
    expect(bottomClamped.y).toBe(720);

    const pushed = resolveCollision(640, 460, bounds, table, radius);
    const ex = table[0].rx + radius;
    const ey = table[0].ry + radius;
    const norm = Math.pow((pushed.x - 640) / ex, 2) + Math.pow((pushed.y - 448) / ey, 2);
    expect(norm).toBeGreaterThanOrEqual(0.99);
  });
});

describe('3. Character State Machine', () => {
  it('enforces transition, interrupt, sitting, and completion rules', () => {
    const sm = new CharacterStateMachine();
    expect(sm.state).toBe('IDLE');

    expect(sm.transition('WALK')).toBe(true);
    expect(sm.transition('RUN')).toBe(true);
    expect(sm.transition('JUMP')).toBe(true);
    expect(sm.transition('WALK')).toBe(false);
    expect(sm.transition('LAND', { durationMs: 200 })).toBe(true);
    sm.update(250);
    expect(sm.state).toBe('IDLE');

    expect(sm.transition('SIT_DOWN', { durationMs: 300 })).toBe(true);
    expect(sm.canMove()).toBe(false);
    sm.update(350);
    expect(sm.state).toBe('SITTING');
    expect(sm.transition('WALK')).toBe(false);

    sm.setSpeakingOverlay(true);
    expect(sm.isSpeaking).toBe(true);
    expect(sm.isSeated).toBe(true);

    expect(sm.transition('STAND_UP', { durationMs: 300 })).toBe(true);
    expect(sm.transition('WALK')).toBe(false);
    sm.update(350);
    expect(sm.state).toBe('IDLE');
    expect(sm.canMove()).toBe(true);

    const done = vi.fn();
    expect(
      sm.transition('EMOTE', {
        animation: 'energy_charge',
        emote: 'energy_charge',
        durationMs: 2500,
        onComplete: done,
      })
    ).toBe(true);
    sm.update(2550);
    expect(sm.state).toBe('IDLE');
    expect(done).toHaveBeenCalledOnce();
  });
});

describe('4. SeatManager Exclusivity (12 Seats)', () => {
  it('creates 12 seats and prevents two characters from occupying the same seat', () => {
    const seats = new SeatManager(640, 448, 258, 166, 12);
    expect(seats.getSeats().length).toBe(12);

    expect(seats.claimSeat('seat_01', 'player_001')).toBe(true);
    expect(seats.claimSeat('seat_01', 'sim_001')).toBe(false);
    expect(seats.releaseSeat('seat_01', 'player_001')).toBe(true);
    expect(seats.claimSeat('seat_01', 'sim_001')).toBe(true);
  });
});

describe('5. Complete Animation Library (All 80+ Catalog Animations)', () => {
  it('evaluates every single animation in ANIMATION_CATALOG smoothly without NaN values', () => {
    expect(ANIMATION_CATALOG.length).toBeGreaterThanOrEqual(80);
    const animator = new CharacterAnimator();
    for (const entry of ANIMATION_CATALOG) {
      animator.setAnimation(entry.id);
      for (let step = 0; step < 10; step++) {
        const pose = animator.update(180, entry.id === 'running' ? 1 : 0.7);
        for (const [k, v] of Object.entries(pose)) {
          if (typeof v === 'number') {
            expect(Number.isFinite(v), `Non-finite pose.${k} in ${entry.id}`).toBe(true);
          }
        }
      }
    }
  });
  it('emits synchronized animation event markers and dual-hand target poses for CR7 Header and M10 Trophy', () => {
    const animator = new CharacterAnimator();
    const events: string[] = [];
    animator.onAnimationEvent((ev) => events.push(ev.event));

    // CR7 6.0s Header into SIUUU emits head_contact, ball_release, vfx_start, animation_complete
    animator.setAnimation('siuuu_celebration');
    for (let i = 0; i < 125; i++) {
      animator.update(50, 0);
    }
    expect(events).toContain('head_contact');
    expect(events).toContain('ball_release');
    expect(events).toContain('vfx_start');
    expect(events).toContain('animation_complete');

    // M10 Trophy Celebration activates both gripping hands smoothly from chest to overhead
    animator.setAnimation('m10_trophy_celebration');
    let peakHandY = 0;
    for (let i = 0; i < 30; i++) {
      const pose = animator.update(50, 0);
      if (pose.leftHand.active && pose.rightHand.active) {
        peakHandY = Math.min(peakHandY, pose.leftHand.y);
      }
    }
    expect(peakHandY).toBeLessThan(-100);
  });
});

describe('6. Multiplayer-Ready 12-Character State & Emote Sync', () => {
  it('serializes characterId & emoteStartTimestamp and broadcasts via LocalLoopbackNetworkAdapter', async () => {
    const state = createDefaultPlayerState('player_001', 'cr7', 312.456, 510.123);
    state.emote = 'siuuu_celebration';
    state.emoteStartTimestamp = 1797688000000;

    const json = serializePlayerState(state);
    const restored = deserializePlayerState(json);
    expect(restored.playerId).toBe('player_001');
    expect(restored.characterId).toBe('cr7');
    expect(restored.emote).toBe('siuuu_celebration');
    expect(restored.emoteStartTimestamp).toBe(1797688000000);

    const net = new LocalLoopbackNetworkAdapter();
    const onState = vi.fn();
    net.onStateUpdate(onState);
    await net.connect('room_1', state);
    net.sendEmote('player_001', 'siuuu_celebration', 1797688001234);
    expect(onState).toHaveBeenCalled();
    expect(net.getAllPlayerStates()[0].emoteStartTimestamp).toBe(1797688001234);
  });
});

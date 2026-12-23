import { describe, expect, it, vi } from 'vitest';
import { DtlAuthStore } from '../server/dtlAuthCore.mjs';
import {
  RoleDeck, SUGGESTED_DECKS, UNIQUE_ROLES, dealList, deckProblem, deckSummary, normalizeDeck, suggestedDeck,
} from '../shared/roleDeck.mjs';
import { BotMatchDirector } from '@/werewolf/BotMatchDirector';
import { PLAYABLE_BASE_ROLES } from '@/werewolf/RoleDefinitions';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

const count = (list: string[]) => list.reduce<Record<string, number>>((a, id) => ({ ...a, [id]: (a[id] ?? 0) + 1 }), {});

// Whole simulated matches: slow on a busy machine, so allow more than the default 5 s
vi.setConfig({ testTimeout: 30_000 });

describe('Role decks', () => {
  it('offers every dealt role of the game', () => {
    expect(new Set(['villager', 'werewolf', ...UNIQUE_ROLES])).toEqual(new Set(PLAYABLE_BASE_ROLES));
  });

  it('suggests a playable deck for every table size, and the engine deals it', () => {
    for (const n of Object.keys(SUGGESTED_DECKS).map(Number)) {
      expect(deckProblem(suggestedDeck(n), n)).toBeNull();
      expect(count(new WerewolfServerEngine('d', {}).createDeck(n))).toEqual(count(dealList(suggestedDeck(n), n)));
    }
  });

  it('explains what is wrong with a deck', () => {
    expect(deckProblem({ werewolf: 3, seer: 1 }, 12)).toBeNull();
    expect(deckProblem(normalizeDeck({ seer: 1 }), 8)).toMatch(/ít nhất 1 Ma Sói/);
    expect(deckProblem({ werewolf: 3 }, 6)).toMatch(/tối đa 2 Sói/);
    expect(deckProblem({ werewolf: 2, seer: 1, guard: 1, witch: 1, hunter: 1, cupid: 1 }, 6)).toMatch(/thừa 1 vai/);
  });

  it('cleans untrusted input', () => {
    expect(normalizeDeck({ werewolf: 99, seer: 4, guard: 1, villager: 3, village_chief: 1, x: 1 })).toEqual({ werewolf: 5, guard: 1 });
    expect(normalizeDeck('junk')).toEqual({ werewolf: 0 });
  });
});

describe('Room deck on the server', () => {
  const store = () => {
    const s = new DtlAuthStore({}) as any;
    for (const id of ['host', 'guest']) s.usersById.set(id, { userId: id, publicId: id, displayName: id, character: 'male' });
    return s;
  };
  it('stores the deck, shares it with guests and refuses impossible ones', () => {
    const s = store();
    const deck = { werewolf: 3, seer: 1, cupid: 1 };
    const { room } = s.createRoom('host', { maxPlayers: 10, deck });
    expect(room).toMatchObject({ deck, mode: 'Tự chọn vai' });
    expect(s.joinRoom('guest', room.code).room.deck).toEqual(deck);
    expect(s.createRoom('host', { maxPlayers: 6, deck }).status).toBe(400);
    expect(s.updateRoomSettings('host', room.code, { maxPlayers: 6 }).status).toBe(400);
    expect(s.updateRoomSettings('guest', room.code, { deck: null }).status).toBe(403);
    expect(s.updateRoomSettings('host', room.code, { deck: null }).room).toMatchObject({ deck: null, mode: 'Cổ điển' });
  });
});

describe('Bot match with a picked deck', () => {
  const decks: Array<[number, RoleDeck]> = [
    [12, { werewolf: 3, seer: 1 }],
    [12, { werewolf: 5, seer: 1, guard: 1 }],
    [12, { werewolf: 1, white_wolf: 1, seer: 1, guard: 1, witch: 1, hunter: 1, cupid: 1, little_girl: 1, elder: 1, tanner: 1, pied_piper: 1 }],
    [6, { werewolf: 1, cupid: 1, pied_piper: 1, tanner: 1, little_girl: 1, witch: 1 }],
    [8, { werewolf: 1 }],
  ];
  it.each(decks)('%i seats, %j: deals exactly that and finishes', (seats, deck) => {
    for (let seed = 1; seed <= 12; seed++) {
      let s = seed * 131;
      const rng = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
      const engine = new WerewolfServerEngine('p', {}, rng);
      let now = 1_000_000;
      let over = false;
      const director = new BotMatchDirector(engine, 'me', {
        changed: () => {}, resolveNight: () => engine.resolveNight(), startVote: () => engine.beginDayVote(now),
        resolveVote: () => engine.resolveDayVote(now), say: () => {}, gameOver: () => { over = true; },
      }, rng);
      director.start({ displayName: 'Bạn', gender: 'male' }, seats, undefined, undefined, deck);
      const roles = engine.getClientView('me').players.map((p) => engine.getClientView(p.playerId).selfRole!);
      const { villagers } = deckSummary(deck, seats);
      expect(count(roles)).toEqual({ ...deck, ...(villagers ? { villager: villagers } : {}) });
      engine.beginNight();
      for (let i = 0; i < 40_000 && !over; i++) director.tick((now += 250));
      expect(over, `seed ${seed} ${engine.getPhase()}`).toBe(true);
    }
  });
});

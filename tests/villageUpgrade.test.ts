import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ClientMatchStateView } from '../src/werewolf/WerewolfServerEngine';

type Cine = typeof import('../src/ui/Cinematics');
type Journal = typeof import('../src/ui/Journal');
let cine: Cine;
let journal: Journal;

beforeAll(async () => {
  // The panels listen on the window as soon as they load
  vi.stubGlobal('window', { addEventListener: () => {}, location: { search: '', hostname: 'x' }, localStorage: undefined });
  cine = await import('../src/ui/Cinematics');
  journal = await import('../src/ui/Journal');
});

const view = (over: Partial<ClientMatchStateView>, dead: string[] = []): ClientMatchStateView => ({
  matchInstanceId: 'm1', phase: 'NIGHT', nightNumber: 1, voteSnapshot: null, victory: null, scoreboard: null,
  players: ['a', 'b', 'c'].map((id) => ({ playerId: id, displayName: id.toUpperCase(), isAlive: !dead.includes(id) })),
  ...over,
} as unknown as ClientMatchStateView);

describe('Scenes between the phases', () => {
  const step = (before: ClientMatchStateView, now: ClientMatchStateView, s0: string | null = null, s1: string | null = null) =>
    cine.shotFor(cine.look(before, s0), cine.look(now, s1), now);

  it('stays quiet for a page that opens in the middle of a match', () => {
    const now = view({ phase: 'NIGHT' });
    expect(cine.shotFor(null, cine.look(now, 'werewolves'), now)).toBeNull();
    // First the empty table, then the running match arrives
    expect(step(view({ phase: 'LOBBY', matchInstanceId: 'practice' }), now)).toBeNull();
  });

  it('plays each change once', () => {
    const night = view({ phase: 'NIGHT' });
    expect(step(view({ phase: 'LOBBY', matchInstanceId: 'x' }), view({ phase: 'ROLE_REVEAL' }))?.scene).toBe('start');
    expect(step(view({ phase: 'ROLE_REVEAL' }), night)?.scene).toBe('night');
    expect(step(night, night, 'seer', 'werewolves')?.scene).toBe('wolves');
    expect(step(night, night, 'werewolves', 'werewolves')).toBeNull();
  });

  it('names only those who died this night', () => {
    const shot = step(view({ phase: 'NIGHT' }, ['a']), view({ phase: 'DAY_DISCUSSION' }, ['a', 'b']))!;
    expect(shot.text).toBe('Đêm qua, làng mất B.');
    expect(step(view({ phase: 'NIGHT' }, ['a']), view({ phase: 'DAY_DISCUSSION' }, ['a']))!.text).toContain('bình an');
  });

  it('shows the winning side with the MVP at the end', () => {
    const over = view({ phase: 'GAME_OVER', victory: { winner: 'werewolf', reasonVi: 'x' }, scoreboard: { entries: [{ isMvp: true, displayName: 'An' }] } } as never);
    const shot = step(view({ phase: 'DAY_VOTE' }), over)!;
    expect([shot.scene, shot.title, shot.text]).toEqual(['end', 'Phe Ma Sói thắng', 'MVP của ván: An']);
  });
});

describe('Deduction notebook', () => {
  it('drops damaged entries and unknown marks or roles', () => {
    const { readPages } = journal;
    expect(readPages('{bad')).toEqual({});
    expect(readPages(null)).toEqual({});
    const page = readPages(JSON.stringify({ 'u|m': { at: 5, marks: { a: 'wolf', b: 'hack' }, roles: { a: 'seer', b: '<img>' }, notes: { a: 'x', b: 3 }, own: 7 }, bad: null }));
    expect(page).toEqual({ 'u|m': { at: 5, marks: { a: 'wolf' }, roles: { a: 'seer' }, notes: { a: 'x' }, own: '' } });
  });
});

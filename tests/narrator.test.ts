import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { narratorLines } from '@/audio/Narrator';
import type { Seen } from '@/ui/Cinematics';
import type { ClientMatchStateView } from '@/werewolf/WerewolfServerEngine';

const seen = (over: Partial<Seen>): Seen => ({ match: 'm', phase: 'NIGHT', night: 1, stage: null, election: false, alive: ['a', 'b', 'c'], ...over });
const lines = (before: Partial<Seen> | null, now: Partial<Seen>, winner?: string) =>
  narratorLines(before && seen(before), seen(now), { victory: winner ? { winner } : null } as unknown as ClientMatchStateView);

describe('Narrator', () => {
  it('calls the night, then every role in turn', () => {
    expect(lines({ phase: 'ROLE_REVEAL', night: 0 }, { stage: 'seer' })).toEqual(['night', 'seer']);
    expect(lines({ stage: 'seer' }, { stage: 'seer' })).toEqual([]);
    expect(lines({ stage: 'seer' }, { stage: 'werewolves' })).toEqual(['seer-sleep', 'werewolves']);
  });

  it('does not send the wolves hunting in a calm night', () => {
    const calm = { victory: null, calmNight: true } as unknown as ClientMatchStateView;
    expect(narratorLines(seen({ stage: 'seer' }), seen({ stage: 'werewolves' }), calm)).toEqual(['seer-sleep']);
    expect(narratorLines(seen({ stage: 'werewolves' }), seen({ stage: 'witch' }), calm)).toEqual(['witch']);
  });

  it('wakes the village and says only whether somebody is gone', () => {
    expect(lines({ stage: 'witch' }, { phase: 'DAY_VOTE', election: true })).toEqual(['dawn-safe', 'election']);
    expect(lines({}, { phase: 'DAY_DISCUSSION', alive: ['a', 'b'] })).toEqual(['dawn-loss']);
    expect(lines({ phase: 'DAY_DISCUSSION' }, { phase: 'DAY_VOTE' })).toEqual(['vote']);
    expect(lines({}, { phase: 'HUNTER_REVENGE', alive: ['a'] })).toEqual(['dawn-loss', 'hunter']);
  });

  it('stays quiet for a page opened in the middle and for another match', () => {
    expect(lines(null, { stage: 'seer' })).toEqual([]);
    expect(lines({ match: 'x' }, { stage: 'seer' })).toEqual([]);
  });

  it('has a recording for every line', () => {
    const steps = ['cupid', 'seer', 'guard', 'werewolves', 'white_wolf', 'witch', 'pied_piper'];
    const winners = ['villager', 'werewolf', 'white_wolf', 'tanner', 'pied_piper', 'lovers', 'none'];
    const all = [
      'start', 'night', 'dawn-safe', 'dawn-loss', 'election', 'vote', 'hunter', 'chief',
      ...steps, ...steps.map((s) => `${s}-sleep`),
      ...winners.flatMap((w) => lines({ phase: 'DAY_VOTE' }, { phase: 'GAME_OVER' }, w)),
    ];
    expect(all.filter((id) => !existsSync(`public/assets/narrator/${id}.mp3`))).toEqual([]);
  });
});

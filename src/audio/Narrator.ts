import type { ClientMatchStateView } from '@/werewolf/WerewolfServerEngine';
import type { Seen } from '@/ui/Cinematics';
import { dtlAudio } from './DtlAudioEngine';

const KEY = 'dtl-narrator';
const url = (id: string) => `/assets/narrator/${id}.mp3`;
/** Night steps with a recorded call ("… dậy đi") and a recorded end ("… ngủ đi"). */
const NIGHT = ['cupid', 'seer', 'guard', 'werewolves', 'white_wolf', 'witch', 'pied_piper'];
const DAY = ['night', 'dawn-safe', 'dawn-loss', 'election', 'vote', 'hunter', 'chief'];

export const narratorWanted = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
};
export const setNarratorWanted = (on: boolean): void => {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    // Private windows: always on
  }
  if (!on) narrator.stop();
};

/** What the narrator says for a change of the match: only what the banner and the scenes show to everybody. */
export function narratorLines(before: Seen | null, now: Seen, view: ClientMatchStateView): string[] {
  if (!before) return [];
  if (now.phase === 'ROLE_REVEAL') return before.phase === 'ROLE_REVEAL' && before.match === now.match ? [] : ['start'];
  if (before.match !== now.match || now.phase === 'LOBBY') return [];
  // The recorded line sends the wolves hunting: silent in a night without a victim
  const spoken = (stage: string | null | undefined) => Boolean(stage && NIGHT.includes(stage) && !(view.calmNight && stage === 'werewolves'));
  const call = spoken(now.stage) ? [now.stage!] : [];
  if (now.phase === 'NIGHT') {
    if (before.phase !== 'NIGHT' || before.night !== now.night) return ['night', ...call];
    if (before.stage === now.stage) return [];
    return [...(spoken(before.stage) ? [`${before.stage}-sleep`] : []), ...call];
  }
  if (now.phase === before.phase) return [];
  if (now.phase === 'GAME_OVER') return view.victory ? [`end-${view.victory.winner}`] : [];
  const lines: string[] = [];
  if (before.phase === 'NIGHT') lines.push(before.alive.length > now.alive.length ? 'dawn-loss' : 'dawn-safe');
  if (now.phase === 'DAY_VOTE') lines.push(now.election ? 'election' : 'vote');
  if (now.phase === 'HUNTER_REVENGE') lines.push('hunter');
  if (now.phase === 'CHIEF_SUCCESSION') lines.push('chief');
  return lines;
}

let waiting: string[] = [];
let talking = false;

async function talk(): Promise<void> {
  if (talking) return;
  talking = true;
  while (waiting.length) await dtlAudio.playVoice(url(waiting.shift()!));
  talking = false;
}

export const narrator = {
  /** Newer lines replace the ones not yet spoken, so a fast match never leaves the voice behind. */
  say(lines: string[]): void {
    if (!lines.length || !narratorWanted()) return;
    if (lines[0] === 'start') for (const id of [...DAY, ...NIGHT, ...NIGHT.map((n) => `${n}-sleep`)]) dtlAudio.preloadVoice(url(id));
    waiting = [...lines];
    void talk();
  },
  stop(): void {
    waiting = [];
    dtlAudio.stopVoice();
  },
};

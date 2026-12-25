/**
 * Room configuration shared by the game client and the room server.
 * Change presets, limits and table sizes only here.
 */
const NIGHT = { min: 5, max: 120 };
const DAY = { min: 15, max: 300 };

/** Every timed part of a match, in calling order: seconds for each preset, plus the allowed range. */
export const PHASE_TIMINGS = Object.freeze({
  cupid: { fast: 12, seconds: 20, long: 30, ...NIGHT },
  seer: { fast: 10, seconds: 15, long: 25, ...NIGHT },
  guard: { fast: 10, seconds: 15, long: 25, ...NIGHT },
  werewolves: { fast: 15, seconds: 25, long: 40, ...NIGHT },
  white_wolf: { fast: 10, seconds: 15, long: 25, ...NIGHT },
  witch: { fast: 12, seconds: 20, long: 35, ...NIGHT },
  pied_piper: { fast: 10, seconds: 15, long: 25, ...NIGHT },
  election: { fast: 20, seconds: 30, long: 45, ...DAY },
  discussion: { fast: 60, seconds: 120, long: 180, ...DAY },
  vote: { fast: 30, seconds: 60, long: 90, ...DAY },
  hunter: { fast: 10, seconds: 15, long: 25, ...NIGHT },
  chief: { fast: 10, seconds: 15, long: 25, ...NIGHT },
});

/** Seconds added or removed by one press of the - / + buttons. */
export const TIMING_STEP = 5;

export const ROOM_PLAYERS = Object.freeze({ min: 6, max: 12 });

const presetFrom = (key) =>
  Object.freeze(Object.fromEntries(Object.entries(PHASE_TIMINGS).map(([id, rule]) => [id, rule[key]])));

export const TIMING_PRESETS = Object.freeze({
  fast: presetFrom('fast'),
  default: presetFrom('seconds'),
  long: presetFrom('long'),
});

/** Full, safe timings from untrusted input: unknown keys dropped, bad values defaulted, range enforced. */
export function normalizeTimings(raw) {
  const out = {};
  for (const [id, rule] of Object.entries(PHASE_TIMINGS)) {
    const given = raw && typeof raw === 'object' ? raw[id] : undefined;
    const n = typeof given === 'number' && Number.isFinite(given) ? Math.round(given) : rule.seconds;
    out[id] = Math.min(rule.max, Math.max(rule.min, n));
  }
  return out;
}

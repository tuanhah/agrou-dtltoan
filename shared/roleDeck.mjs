/**
 * Role line-ups, shared by the game client and the room server.
 * A deck lists every dealt role except Villagers, who always fill the remaining seats.
 */
export const MAX_WEREWOLVES = 5;

/** Roles a host can add once each. (Lovers and Village Chief are titles, not dealt cards.) */
export const UNIQUE_ROLES = Object.freeze([
  'white_wolf', 'seer', 'guard', 'witch', 'hunter', 'cupid', 'little_girl', 'elder', 'tanner', 'pied_piper',
]);

/** Balanced line-up per table size (docs/LUAT_CHOI_MA_SOI.md). */
export const SUGGESTED_DECKS = Object.freeze({
  6: { werewolf: 1, seer: 1, guard: 1 },
  7: { werewolf: 2, seer: 1, guard: 1, witch: 1 },
  8: { werewolf: 2, seer: 1, guard: 1, witch: 1, hunter: 1 },
  9: { werewolf: 2, seer: 1, guard: 1, witch: 1, hunter: 1 },
  10: { werewolf: 2, seer: 1, guard: 1, witch: 1, hunter: 1, elder: 1 },
  11: { werewolf: 2, seer: 1, guard: 1, hunter: 1, elder: 1 },
  12: { werewolf: 2, seer: 1, guard: 1, witch: 1, hunter: 1, elder: 1, white_wolf: 1 },
});

export const suggestedDeck = (seats) => ({ ...SUGGESTED_DECKS[Math.min(12, Math.max(6, seats))] });

/** Known roles with whole, allowed counts; anything else is dropped. */
export function normalizeDeck(raw) {
  const deck = {};
  const given = raw && typeof raw === 'object' ? raw : {};
  const wolves = Number(given.werewolf);
  deck.werewolf = Number.isInteger(wolves) ? Math.min(MAX_WEREWOLVES, Math.max(0, wolves)) : 0;
  for (const id of UNIQUE_ROLES) if (Number(given[id]) === 1) deck[id] = 1;
  return deck;
}

export function deckSummary(deck, seats) {
  const wolves = (deck.werewolf ?? 0) + (deck.white_wolf ?? 0);
  const dealt = Object.values(deck).reduce((a, b) => a + b, 0);
  return { wolves, specials: dealt - wolves, villagers: seats - dealt };
}

/** Why this deck cannot be played at this table size, or null when it can. */
export function deckProblem(deck, seats) {
  const { wolves, villagers } = deckSummary(deck, seats);
  if (!deck.werewolf) return 'Cần ít nhất 1 Ma Sói.';
  if (villagers < 0) return `Đang thừa ${-villagers} vai so với ${seats} người. Hãy bỏ bớt vai.`;
  if (wolves * 2 >= seats) return `Quá nhiều Sói: ${seats} người chỉ nên có tối đa ${Math.ceil(seats / 2) - 1} Sói.`;
  return null;
}

/** One role id per seat, unshuffled. */
export function dealList(deck, seats) {
  const list = Object.entries(deck).flatMap(([id, n]) => Array(n).fill(id)).slice(0, Math.max(1, seats));
  while (list.length < seats) list.push('villager');
  return list;
}

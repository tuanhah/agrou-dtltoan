export type UniqueRoleId =
  | 'white_wolf' | 'seer' | 'guard' | 'witch' | 'hunter' | 'cupid' | 'little_girl' | 'elder' | 'tanner' | 'pied_piper';
export type RoleDeck = { werewolf: number } & Partial<Record<UniqueRoleId, 1>>;
export const MAX_WEREWOLVES: number;
export const UNIQUE_ROLES: readonly UniqueRoleId[];
export const SUGGESTED_DECKS: Readonly<Record<number, RoleDeck>>;
export function suggestedDeck(seats: number): RoleDeck;
export function normalizeDeck(raw: unknown): RoleDeck;
export function deckSummary(deck: RoleDeck, seats: number): { wolves: number; specials: number; villagers: number };
export function deckProblem(deck: RoleDeck, seats: number): string | null;
export function dealList(deck: RoleDeck, seats: number): Array<UniqueRoleId | 'werewolf' | 'villager'>;

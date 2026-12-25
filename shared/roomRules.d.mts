export type RoomRuleId = 'calmFirstNight' | 'revealRoles' | 'lastWords' | 'revoteOnTie' | 'hiddenVotes';
export type RoomRules = Record<RoomRuleId, boolean>;
export const ROOM_RULES: ReadonlyArray<{ id: RoomRuleId; nameVi: string; hintVi: string }>;
export const LAST_WORDS_SECONDS: number;
export function normalizeRules(raw: unknown): RoomRules;
export function engineRules(raw: unknown): {
  calmFirstNight: boolean;
  lastWords: boolean;
  revealRoleOnDeath: boolean;
  voteTiePolicy: 'no_elimination' | 'revote';
  voteDisclosureMode: 'anonymous_live' | 'secret_until_reveal';
};

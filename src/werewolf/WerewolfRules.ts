/**
 * Configurable Werewolf match rules so game rules can be adjusted per room
 * without changing card art or core engine code.
 */
export interface WerewolfRulesConfig {
  guardCanProtectSelf: boolean;
  guardNoConsecutiveSameTarget: boolean;
  elderExtraLives: number;
  elderVillageKillPenalty: 'lose_powers' | 'none';
  whiteWolfEvenNightsOnly: boolean;
  whiteWolfSoloWin: boolean;
  littleGirlPeekRiskChance: number;
  villageChiefVoteWeight: number;
  villageChiefTieBreaker: boolean;
  loversMixedFactionSoloWin: boolean;
  piedPiperCharmPerNight: number;
  /** Whether a player's hidden role is revealed publicly upon elimination (false preserves secret roles until game over) */
  revealRoleOnDeath: boolean;
  /** Whether day votes are visible live as anonymous aggregates or hidden until server reveal */
  voteDisclosureMode: 'anonymous_live' | 'secret_until_reveal';
  /** Authoritative duration (seconds) of the day voting phase */
  dayVoteDurationSeconds: number;
  /** Whether voters may switch their target before the voting deadline */
  voteAllowChange: boolean;
  /** Whether voters may withdraw/retract their ballot before the voting deadline */
  voteAllowWithdraw: boolean;
  /** Whether voters may vote for themselves */
  voteAllowSelf: boolean;
  /** Configurable ordered personal screen-edge warning thresholds */
  voteWarningAmberMin: number;
  voteWarningRedMin: number;
  /** Authoritative server rule when top candidates tie without a Village Chief tie-breaker */
  voteTiePolicy: 'no_elimination' | 'revote';
  /** Enforce canonical night wake-up turn order (Cupid -> Seer -> Guard -> Werewolves/Little Girl -> White Wolf -> Witch -> Pied Piper) */
  strictNightTurnOrder: boolean;
  /** Call every role that was dealt, even when its holder is dead or has nothing left to do, so the calls never reveal who died */
  callEveryDealtRole: boolean;
  /** Whether Cupid is required to link two lovers on Night 1 (disables Skip for Cupid on Night 1) */
  cupidMandatoryNight1: boolean;
  /** Whether Hunter may skip taking a revenge shot during HUNTER_REVENGE */
  hunterCanSkipShot: boolean;
  /** Night 1 harms nobody: the wolves only learn who they are */
  calmFirstNight: boolean;
  /** Whoever is about to hang speaks alone for a moment first */
  lastWords: boolean;
}

export const DEFAULT_WEREWOLF_RULES: WerewolfRulesConfig = {
  guardCanProtectSelf: true,
  guardNoConsecutiveSameTarget: true,
  elderExtraLives: 1,
  elderVillageKillPenalty: 'lose_powers',
  whiteWolfEvenNightsOnly: true,
  whiteWolfSoloWin: true,
  littleGirlPeekRiskChance: 0.25,
  villageChiefVoteWeight: 2,
  villageChiefTieBreaker: true,
  loversMixedFactionSoloWin: true,
  piedPiperCharmPerNight: 2,
  revealRoleOnDeath: false,
  voteDisclosureMode: 'anonymous_live',
  dayVoteDurationSeconds: 60,
  voteAllowChange: true,
  voteAllowWithdraw: true,
  voteAllowSelf: true,
  voteWarningAmberMin: 2,
  voteWarningRedMin: 3,
  voteTiePolicy: 'no_elimination',
  strictNightTurnOrder: true,
  callEveryDealtRole: false,
  cupidMandatoryNight1: true,
  hunterCanSkipShot: true,
  calmFirstNight: false,
  lastWords: false,
};

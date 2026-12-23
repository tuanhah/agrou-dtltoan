import type { ActionValidationResult, WerewolfServerEngine } from '../werewolf/WerewolfServerEngine';
import type { MatchCommand } from './protocol';

/** Hands a player's command to the rules engine. Input may come straight from the network. */
export function applyCommand(
  engine: WerewolfServerEngine,
  playerId: string,
  c: MatchCommand,
  now: number
): ActionValidationResult {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  switch (c.cmd) {
    case 'confirmRole':
      return engine.confirmRoleReveal(playerId);
    case 'act': {
      const targets = Array.isArray(c.targets) ? c.targets.filter((t) => typeof t === 'string').slice(0, 2) : [];
      return engine.submitNightAction(playerId, c.action, targets);
    }
    case 'skip':
      return engine.skipNightAction(playerId, c.action);
    case 'vote':
      return engine.submitDayVote(playerId, str(c.target), undefined, now);
    case 'withdraw':
      return engine.withdrawDayVote(playerId, undefined, now);
    case 'hunter':
      return c.target === null ? engine.skipHunterShot(playerId) : engine.submitHunterShot(playerId, str(c.target));
    case 'chief':
      return c.target === null ? engine.skipChiefSuccession(playerId) : engine.appointChiefSuccessor(playerId, str(c.target));
    default:
      return { ok: false, error: 'Lệnh không hợp lệ.' };
  }
}

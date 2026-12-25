import type { ClientMatchEngine } from '@/online/ClientMatchEngine';
import type { ClientMatchStateView } from '@/werewolf/WerewolfServerEngine';
import { NightCard, SKILL_DONE_EVENT, newResult, witchQuestion } from './NightCardModel';
import type { RoleSkillMenuController } from './RoleSkillMenu';
import { icon } from './kit/kit';
import './night-card.css';

/** A result stays at least this long, even when the night ends right after it. */
const RESULT_MS = 8000;
const FLASH_MS = 3500;
const MAX_SKIPS = 8;

/** The player's own secrets and decisions of the night, large in the middle of the screen. */
export function mountNightCard(root: HTMLElement, deps: { engine: ClientMatchEngine; skillMenu: RoleSkillMenuController }) {
  const { engine, skillMenu } = deps;
  const el = document.createElement('section');
  el.className = 'nc';
  el.id = 'night-card';
  el.hidden = true;
  el.setAttribute('role', 'status');
  const flash = document.createElement('div');
  flash.className = 'nc-flash';
  flash.hidden = true;
  flash.setAttribute('role', 'status');
  root.append(el, flash);

  let seen: { match: string; visions: number; lover: string | null } | null = null;
  let shownKey = '';
  let result: NightCard | null = null;
  let resultAt = 0;
  /** The question the player already answered, so it stays away while they pick somebody on the map. */
  let answered = '';
  let skips = 0;
  let flashTimer = 0;

  const paint = (card: NightCard | null) => {
    if ((card?.key ?? '') === shownKey) return;
    shownKey = card?.key ?? '';
    el.hidden = !card;
    el.className = `nc ${card?.tone ?? ''}`;
    el.innerHTML = card ? (card.icon ? icon(card.icon) : '') + card.html : '';
    root.classList.toggle('has-night-card', Boolean(card));
  };

  const heal = (view: ClientMatchStateView) => {
    skillMenu.cancelTargeting();
    if (view.witchWolfVictimId && skillMenu.selectSkillById('witch_heal') && skillMenu.pickTargetById(view.witchWolfVictimId)) skillMenu.confirmSelectedSkill();
  };

  /** One potion at a time: a room's server answers before the next can be sent. */
  const skipRest = (view: ClientMatchStateView) => {
    if (!skips) return;
    skips -= 1;
    const open = (['witch_heal', 'witch_poison'] as const).find((a) => view.availableActions.includes(a) && !view.nightSkippedActions.includes(a) && !view.nightUsedActions.includes(a));
    if (open) skillMenu.skipSkillById(open);
    else skips = 0;
  };

  const sync = () => {
    const view = engine.getClientView(skillMenu.getActiveViewerId());
    if (view.phase === 'LOBBY' || seen?.match !== view.matchId) {
      seen = view.phase === 'LOBBY' ? null : { match: view.matchId, visions: view.seerResults.length, lover: view.selfLoverPartnerId };
      result = null;
      answered = '';
      skips = 0;
      flash.hidden = true;
      return paint(null);
    }
    const fresh = newResult(view, seen!);
    if (fresh) {
      result = fresh;
      resultAt = Date.now();
      seen = { match: view.matchId, visions: view.seerResults.length, lover: view.selfLoverPartnerId };
    }
    if (result && view.phase !== 'NIGHT' && Date.now() - resultAt > RESULT_MS) result = null;
    if (view.phase !== 'NIGHT') skips = 0;
    skipRest(view);
    const question = skillMenu.canAct() ? witchQuestion(view) : null;
    paint(result ?? (question && question.key !== answered && !skips ? question : null));
  };

  el.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-night]')?.dataset.night;
    if (!act) return;
    const view = engine.getClientView(skillMenu.getActiveViewerId());
    if (act === 'close') result = null;
    else answered = shownKey;
    if (act === 'heal') heal(view);
    if (act === 'poison') {
      skillMenu.cancelTargeting();
      skillMenu.selectSkillById('witch_poison');
    }
    if (act === 'skip') skips = MAX_SKIPS;
    sync();
  });
  window.addEventListener(SKILL_DONE_EVENT, (e) => {
    sync();
    // A result or the next question says it better
    if (!el.hidden) return;
    flash.textContent = (e as CustomEvent<string>).detail;
    flash.hidden = false;
    window.clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => (flash.hidden = true), FLASH_MS);
  });
  return { sync };
}

import { STAGES, StageId } from '@/werewolf/PhaseSchedule';
import './phase-banner.css';

/** The part of the match now being timed. */
export interface StageClock {
  stage: StageId | 'reveal' | 'over';
  msLeft: number;
  /** Full length of this stage. */
  seconds: number;
  paused: boolean;
  /** The local player still has something to do in this stage. */
  yourTurn: boolean;
  /** Name of the only person who may speak now. */
  speaker?: string;
  /** Night 1 without a victim: the wolves only meet */
  calmNight?: boolean;
}

function callLine(stage: StageId, { speaker, calmNight }: StageClock): string {
  if (speaker) return `${speaker}, hãy nói lời cuối với cả làng.`;
  return calmNight && stage === 'werewolves' ? 'Ma Sói dậy đi, hãy nhận mặt nhau.' : STAGES[stage].callVi;
}

/** Narrator line at the top of the map: who is called, what for, and the order of the night. */
export function mountPhaseBanner(root: HTMLElement): {
  update: (clock: StageClock | null, nightOrder: StageId[]) => void;
} {
  const el = document.createElement('div');
  el.id = 'phase-banner';
  el.className = 'phase-banner hidden';
  el.innerHTML = `
    <div class="phb-call" role="status" aria-live="polite">
      <img alt="" /><span class="phb-text"></span><b class="phb-you">Đến lượt bạn!</b>
      <span class="phb-track" aria-hidden="true"><i class="phb-fill"></i></span>
    </div>
    <ol class="phb-order" aria-label="Thứ tự đêm nay"></ol>`;
  root.appendChild(el);
  const $ = <T extends HTMLElement>(sel: string) => el.querySelector(sel) as T;
  const fill = $('.phb-fill');
  const icon = $<HTMLImageElement>('.phb-call img');
  const text = $('.phb-text');
  const orderEl = $('.phb-order');
  let shownKey = '';
  // Load the artwork up front so the first call does not appear without its icon
  for (const { icon: src } of Object.values(STAGES)) new Image().src = src;

  const update = (clock: StageClock | null, order: StageId[]) => {
    const stage = clock && clock.stage !== 'reveal' && clock.stage !== 'over' ? clock.stage : null;
    el.classList.toggle('hidden', !stage);
    if (!clock || !stage) {
      shownKey = '';
      return;
    }
    const key = `${stage}|${clock.speaker ?? ''}|${order.join()}`;
    if (key !== shownKey) {
      shownKey = key;
      icon.src = STAGES[stage].icon;
      text.textContent = callLine(stage, clock);
      const current = order.indexOf(stage);
      orderEl.innerHTML = order
        .map((id, i) => {
          const state = i < current ? 'done' : i === current ? 'now' : '';
          return `<li class="${state}" title="${STAGES[id].titleVi}"><img src="${STAGES[id].icon}" alt="${STAGES[id].titleVi}" /></li>`;
        })
        .join('');
      // Restart the entrance and refill the bar at once instead of sliding back up
      fill.style.transition = 'none';
      fill.style.width = '100%';
      el.classList.remove('phb-enter');
      void el.offsetWidth;
      fill.style.transition = '';
      el.classList.add('phb-enter');
    }
    fill.style.width = `${Math.max(0, Math.min(100, clock.msLeft / (clock.seconds * 10)))}%`;
    el.classList.toggle('danger', clock.msLeft <= 5000 && !clock.paused);
    el.classList.toggle('your-turn', clock.yourTurn);
  };
  return { update };
}

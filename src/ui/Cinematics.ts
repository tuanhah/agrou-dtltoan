import './cinematics.css';
import { dtlAudio } from '@/audio/DtlAudioEngine';
import { narrator, narratorLines } from '@/audio/Narrator';
import { exposeForDev } from '@/dev/devMode';
import type { ClientMatchEngine } from '@/online/ClientMatchEngine';
import type { RoomNetwork } from '@/online/RoomNetwork';
import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import type { ClientMatchStateView } from '@/werewolf/WerewolfServerEngine';
import { escapeHtml } from './DtlLobbyModals';
import { WINNER_TEXT } from './ProfilePanel';

type Scene = 'start' | 'night' | 'wolves' | 'dawn' | 'vote' | 'chief' | 'end';
interface Shot {
  scene: Scene;
  title: string;
  text: string;
  art: string;
  ms: number;
  /** Colour of the light, for scenes that change with the outcome. */
  tone?: string;
}

const T = '/assets/dtl-title-v3';
const KEY = 'dtl-cinematics';
/** A scene that could not start for this long is not worth showing any more. */
const LATE_MS = 6000;
const END_ART: Partial<Record<NonNullable<ClientMatchStateView['victory']>['winner'], string>> = {
  villager: `${T}/village.png`, werewolf: `${T}/wolf.png`, white_wolf: `${T}/white_wolf.png`, lovers: `${T}/cupid_charm.png`, pied_piper: `${T}/magic_flute.png`,
};

export const cinematicsWanted = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
};
export const setCinematicsWanted = (on: boolean): void => {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    // Private windows: always on
  }
};

/** What the last look at the match said; a scene plays only for a change seen by this page. */
export interface Seen {
  match: string;
  phase: ClientMatchStateView['phase'];
  night: number;
  stage: string | null;
  election: boolean;
  alive: string[];
}

export const look = (view: ClientMatchStateView, stage: string | null): Seen => ({
  match: view.matchInstanceId, phase: view.phase, night: view.nightNumber, stage,
  election: view.voteSnapshot?.kind === 'chief',
  alive: view.players.filter((p) => p.isAlive).map((p) => p.playerId),
});

/**
 * The scene for a change, or null. Only public facts are used, so a scene can never tell more than the
 * table already knows; a page opened in the middle of a match has nothing to compare and stays quiet.
 */
export function shotFor(before: Seen | null, now: Seen, view: ClientMatchStateView): Shot | null {
  if (!before) return null;
  const sameMatch = before.match === now.match;
  if (now.phase === 'ROLE_REVEAL' && before.phase !== 'ROLE_REVEAL') {
    return { scene: 'start', title: 'Lửa đã nhóm lên', text: `${view.players.length} người quây quần bên bếp lửa. Có kẻ không phải là người…`, art: `${T}/village.png`, ms: 2800 };
  }
  if (!sameMatch || now.phase === 'LOBBY') return null;
  if (now.phase !== before.phase || now.night !== before.night) {
    if (now.phase === 'NIGHT') return { scene: 'night', title: `Đêm ${view.nightNumber}`, text: 'Làng đi ngủ. Mọi người nhắm mắt lại…', art: `${T}/moon-crest.png`, ms: 3000 };
    if (now.phase === 'GAME_OVER' && view.victory) {
      const mvp = view.scoreboard?.entries.find((e) => e.isMvp)?.displayName;
      return {
        scene: 'end', title: WINNER_TEXT[view.victory.winner], text: mvp ? `MVP của ván: ${mvp}` : view.victory.reasonVi,
        art: END_ART[view.victory.winner] ?? `${T}/trophy.png`, ms: 3800, tone: view.victory.winner,
      };
    }
    if (before.phase === 'NIGHT') {
      const gone = view.players.filter((p) => !p.isAlive && before.alive.includes(p.playerId)).map((p) => p.displayName);
      return {
        scene: 'dawn', title: 'Trời sáng rồi', art: '', ms: 3200,
        text: gone.length ? `Đêm qua, làng mất ${gone.join(' và ')}.` : 'Đêm qua, cả làng bình an.',
      };
    }
    if (now.phase === 'DAY_VOTE') {
      return now.election
        ? { scene: 'chief', title: 'Bầu Trưởng Làng', text: 'Ai sẽ dẫn dắt cả làng?', art: '', ms: 2000 }
        : { scene: 'vote', title: 'Giờ phán xét', text: 'Chọn một người. Không ai biết bạn bỏ phiếu cho ai.', art: '', ms: 2000 };
    }
  }
  if (now.phase === 'NIGHT' && now.stage === 'werewolves' && before.stage !== 'werewolves') {
    return { scene: 'wolves', title: 'Ma Sói thức giấc', text: 'Trăng lên cao. Có tiếng tru trong rừng…', art: `${T}/wolf.png`, ms: 2400 };
  }
  return null;
}

export interface CinematicsController {
  /** Compares the match with the last look and plays the scene of the change. */
  sync: () => void;
  /** A scene that other dialogs should wait for (the start and the end). */
  holdsDialogs: () => boolean;
  skip: () => void;
  reset: () => void;
}

/** Short titles and light over the map. They never take the mouse and never change a clock. */
export function mountCinematics(mapUi: HTMLElement, scene: CharacterPlayground, deps: {
  engine: ClientMatchEngine;
  net: RoomNetwork | null;
  getStage: () => string | null;
  getViewer: () => string;
  /** A scene that held dialogs back is over. */
  onDone: () => void;
}): CinematicsController {
  const el = document.createElement('div');
  el.className = 'cine';
  el.hidden = true;
  mapUi.append(el);
  let seen: Seen | null = null;
  let heard: Seen | null = null;
  let current: Shot | null = null;
  let waiting: { shot: Shot; at: number } | null = null;
  let timer = 0;

  const calm = () => document.documentElement.classList.contains('dtl-reduced-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const camera = (shot: Shot) => {
    const cam = scene.cameras.main;
    scene.updateCameraViewport();
    const zoom = cam.zoom;
    if (shot.scene !== 'start' && shot.scene !== 'night') return;
    // A short breath toward the fire and back; the end is always the normal, fitted view
    scene.tweens.add({ targets: cam, zoom: zoom * 1.07, duration: shot.ms * 0.45, ease: 'Sine.InOut', yoyo: true, onComplete: () => scene.updateCameraViewport() });
  };

  /** Takes the scene off the screen; true if dialogs were waiting for it. */
  const clear = (): boolean => {
    window.clearTimeout(timer);
    if (!current) return false;
    const held = holds(current);
    current = null;
    el.hidden = true;
    el.innerHTML = '';
    scene.tweens.killTweensOf(scene.cameras.main);
    scene.updateCameraViewport();
    return held;
  };
  const stop = () => {
    if (clear()) deps.onDone();
  };
  const holds = (shot: Shot | undefined | null) => shot?.scene === 'start' || shot?.scene === 'end';

  const play = (shot: Shot) => {
    clear();
    current = shot;
    const still = calm();
    const ms = still ? Math.min(shot.ms, 1800) : shot.ms;
    el.className = `cine ${shot.scene} ${shot.tone ?? ''} ${still ? 'still' : ''}`;
    el.style.setProperty('--cine-ms', `${ms}ms`);
    const picture = shot.scene === 'dawn' ? '<i class="cine-sun"></i>'
      : shot.scene === 'vote' || shot.scene === 'chief' ? `<i class="k-ico big" style="${shot.scene === 'chief' ? '--x:2;--y:1' : '--x:1;--y:1'}"></i>`
        : `<img src="${shot.art}" alt="" />`;
    el.innerHTML = `<div class="cine-light"></div>${shot.scene === 'end' && !still ? `<div class="cine-petals">${'<i></i>'.repeat(14)}</div>` : ''}
      <div class="cine-card" role="status">${picture}<div><strong>${escapeHtml(shot.title)}</strong><p>${escapeHtml(shot.text)}</p></div></div>
      ${holds(shot) ? '<button type="button" class="k-btn small cine-skip">Bỏ qua</button>' : ''}`;
    el.hidden = false;
    if (!still) camera(shot);
    if (shot.scene === 'night') dtlAudio.playPhase('village_bell');
    if (shot.scene === 'wolves') dtlAudio.playPhase('wolf_howl');
    if (shot.scene === 'dawn') dtlAudio.playPhase('rooster');
    timer = window.setTimeout(stop, ms);
  };

  const sync = () => {
    if (!mapUi.getClientRects().length) return;
    const view = deps.engine.getClientView(deps.getViewer());
    const now = look(view, deps.getStage());
    const shot = shotFor(seen, now, view);
    if (seen && seen.phase !== 'LOBBY' && now.phase === 'LOBBY') {
      clear();
      narrator.stop();
    }
    seen = now;
    // The narrator waits for the end of an execution, then speaks about what came after it
    if (!scene.judgmentScene.isActive()) {
      narrator.say(narratorLines(heard, now, view));
      heard = now;
    }
    if (shot) waiting = cinematicsWanted() && !document.hidden ? { shot, at: Date.now() } : null;
    if (!waiting) return;
    // The execution scene has the stage first
    if (scene.judgmentScene.isActive()) {
      if (waiting.shot.scene === 'end') waiting.at = Date.now();
      return;
    }
    const { shot: next, at } = waiting;
    waiting = null;
    if (Date.now() - at < LATE_MS) play(next);
  };

  el.addEventListener('click', (e) => {
    if ((e.target as Element).closest('.cine-skip')) stop();
  });
  // The short titles between two turns make way at the first touch: it is already meant for the game below.
  // On release, so that the touch itself still lands on what was seen.
  window.addEventListener('pointerup', () => {
    if (current && !holds(current)) stop();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') stop();
  });

  const controller: CinematicsController = {
    sync, skip: stop,
    holdsDialogs: () => holds(current) || holds(waiting?.shot),
    reset: () => {
      waiting = null;
      seen = null;
      heard = null;
      narrator.stop();
      clear();
    },
  };
  exposeForDev('__CINEMATICS__', controller);
  return controller;
}

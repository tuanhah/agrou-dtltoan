import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import { V2_VILLAGE_BENCHES, V2_VILLAGE_CENTER, V2_WORLD_HEIGHT, V2_WORLD_WIDTH } from '@/world/VillageV2Layout';
import type { GameShell } from './GameShell';

const HEAD = 100;
const FEET = 30;
/** Half the width of a seated player with their name. */
const SIDE = 62;
const benchY = V2_VILLAGE_BENCHES.map((b) => b.sitY);
/** Middle of the ring of seated players, as a share of the map's height. */
const RING = (Math.min(...benchY) - HEAD + Math.max(...benchY) + FEET) / 2 / V2_WORLD_HEIGHT;
const RING_RIGHT = (Math.max(...V2_VILLAGE_BENCHES.map((b) => b.sitX)) + SIDE) / V2_WORLD_WIDTH;

/** Page pixels at the window's edges that panels cover. */
export interface Covered {
  top: number;
  right: number;
  bottom: number;
}
const NONE: Covered = { top: 0, right: 0, bottom: 0 };

/** Part of the map above the window. The ring stays in the middle; a walking player is followed past it. */
export function mapPan(mapHeight: number, viewHeight: number, playerY: number | null, covered = NONE): number {
  const spare = mapHeight - viewHeight;
  if (spare <= 1) return 0;
  // A little lower than the middle: the narrator's line is at the top
  let pan = RING * mapHeight - (viewHeight + covered.top - covered.bottom) / 2 - 12;
  if (playerY !== null) {
    const scale = mapHeight / V2_WORLD_HEIGHT;
    pan = Math.max(pan, (playerY + FEET) * scale + 24 - viewHeight + covered.bottom);
    pan = Math.min(pan, (playerY - HEAD) * scale - 24 - covered.top);
  }
  return Math.max(0, Math.min(spare, pan));
}

/** Left edge of the map: in the middle, or further left when the side column would cover a bench. */
export function mapLeft(mapWidth: number, viewWidth: number, coveredRight: number): number {
  const free = viewWidth - coveredRight;
  const middle = (viewWidth - mapWidth) / 2;
  // Never so far that the picture ends before the column begins
  return Math.min(middle, Math.max(free - mapWidth, free - RING_RIGHT * mapWidth));
}

/** Where the map fills the whole window it is larger than it: this moves it, and keeps clear of the panels. */
export function mountMapPan(shell: GameShell, scene: CharacterPlayground): void {
  const { root } = shell;
  const map = shell.mapUi.parentElement!;
  const view = map.parentElement!;
  const header = root.querySelector<HTMLElement>('.gh-header')!;
  const dock = root.querySelector<HTMLElement>('.gh-dock')!;
  const wide = window.matchMedia('(min-width: 1001px) and (min-height: 561px)');
  let covered = NONE;
  let mapHeight = 0;
  let viewHeight = 0;
  let pan = -1;
  let jump = true;
  const follow = (delta: number) => {
    const want = mapPan(mapHeight, viewHeight, scene.isSeatLocked() ? null : scene.player.y, covered);
    const next = jump || Math.abs(want - pan) < 0.5 ? want : pan + (want - pan) * Math.min(1, delta / 160);
    jump = false;
    if (next === pan) return;
    pan = next;
    root.style.setProperty('--pan', `${pan.toFixed(1)}px`);
    // Taps are measured from the canvas's place on the page
    scene.scale.updateBounds();
  };
  const measure = () => {
    // A panel that grows a little moves the map gently, a new window size at once
    jump ||= mapHeight !== map.clientHeight || viewHeight !== view.clientHeight;
    mapHeight = map.clientHeight;
    viewHeight = view.clientHeight;
    if (!viewHeight) return;
    covered = wide.matches
      ? {
          top: header.getBoundingClientRect().bottom,
          // An open window moves the map only as far as a bench would be under it
          right: shell.sidebar.offsetWidth ? view.clientWidth - shell.sidebar.getBoundingClientRect().left : 0,
          bottom: viewHeight - dock.getBoundingClientRect().top,
        }
      : NONE;
    root.style.setProperty('--free-t', `${covered.top}px`);
    root.style.setProperty('--free-r', `${covered.right}px`);
    root.style.setProperty('--free-b', `${covered.bottom}px`);
    const left = mapLeft(map.clientWidth, view.clientWidth, covered.right);
    root.style.setProperty('--map-x', `${left.toFixed(1)}px`);
    // The column is not always full to the bottom: below it the picture must go on
    map.classList.toggle('gh-map-short', left + map.clientWidth < view.clientWidth - 0.5);
    root.style.setProperty('--fire', `${(left + (V2_VILLAGE_CENTER.x / V2_WORLD_WIDTH) * map.clientWidth).toFixed(1)}px`);
    if (jump) follow(0);
    scene.scale.updateBounds();
  };
  const sizes = new ResizeObserver(measure);
  for (const el of [map, view, header, dock, shell.sidebar]) sizes.observe(el);

  /** Panels the walking player is behind turn see-through. */
  const uncoverPlayer = () => {
    const walking = wide.matches && !scene.isSeatLocked();
    const box = walking ? scene.game.canvas.getBoundingClientRect() : null;
    const scale = box ? box.width / V2_WORLD_WIDTH : 0;
    const x = box ? box.left + scene.player.x * scale : 0;
    const y = box ? box.top + scene.player.y * scale : 0;
    for (const panel of [...dock.children, ...shell.sidebar.children]) {
      const r = box && panel.getBoundingClientRect();
      const behind = Boolean(r && x > r.left - 30 * scale && x < r.right + 30 * scale && y > r.top && y - HEAD * scale < r.bottom);
      panel.classList.toggle('gh-behind', behind);
    }
  };

  let sinceCheck = 0;
  scene.events.on('postupdate', (_time: number, delta: number) => {
    if (!viewHeight) return;
    sinceCheck += delta;
    if (sinceCheck > 120) {
      sinceCheck = 0;
      uncoverPlayer();
    }
    follow(delta);
  });
}

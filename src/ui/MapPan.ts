import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import { V2_VILLAGE_BENCHES, V2_WORLD_HEIGHT } from '@/world/VillageV2Layout';
import type { GameShell } from './GameShell';

const HEAD = 100;
const FEET = 30;
const benchY = V2_VILLAGE_BENCHES.map((b) => b.sitY);
/** Middle of the ring of seated players, as a share of the map's height. */
const RING = (Math.min(...benchY) - HEAD + Math.max(...benchY) + FEET) / 2 / V2_WORLD_HEIGHT;

/** Part of the map above the window. The ring stays in the middle; a walking player is followed past it. */
export function mapPan(mapHeight: number, viewHeight: number, playerY: number | null): number {
  const spare = mapHeight - viewHeight;
  if (spare <= 1) return 0;
  // A little lower than the middle: the narrator's line is at the top
  let pan = RING * mapHeight - viewHeight / 2 - 12;
  if (playerY !== null) {
    const scale = mapHeight / V2_WORLD_HEIGHT;
    pan = Math.max(pan, (playerY + FEET) * scale + 24 - viewHeight);
    pan = Math.min(pan, (playerY - HEAD) * scale - 24);
  }
  return Math.max(0, Math.min(spare, pan));
}

/** On phones the map fills the whole window and is higher than it: this moves it up and down. */
export function mountMapPan(shell: GameShell, scene: CharacterPlayground): void {
  const map = shell.mapUi.parentElement!;
  const view = map.parentElement!;
  let mapHeight = 0;
  let viewHeight = 0;
  let pan = -1;
  let jump = true;
  const sizes = new ResizeObserver(() => {
    mapHeight = map.clientHeight;
    viewHeight = view.clientHeight;
    jump = true;
  });
  sizes.observe(map);
  sizes.observe(view);
  scene.events.on('postupdate', (_time: number, delta: number) => {
    if (!viewHeight) return;
    const want = mapPan(mapHeight, viewHeight, scene.isSeatLocked() ? null : scene.player.y);
    const next = jump || Math.abs(want - pan) < 0.5 ? want : pan + (want - pan) * Math.min(1, delta / 160);
    jump = false;
    if (next === pan) return;
    pan = next;
    shell.root.style.setProperty('--pan', `${pan.toFixed(1)}px`);
    // Taps are measured from the canvas's place on the page
    scene.scale.updateBounds();
  });
}

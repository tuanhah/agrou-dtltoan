import {
  POINT_DIRECTION_LABELS_VI,
  POINT_TARGET_MANIFEST,
  PointDirection8,
  PointGender,
} from '@/characters/PointTargetRuntime';
import {
  SPRITE_APPEARANCE_PACKS,
  V3ActionName,
  V3Direction4,
  V3_DIRECTIONAL_CHAIR_FRAMES,
  getAllFramesForAppearance,
  sampleV3Clip,
} from '@/characters/SpriteV3Runtime';

export type LobbyPreviewActionId =
  | 'idle'
  | 'walk'
  | 'run'
  | 'chair'
  | 'jump'
  | 'heart'
  | 'like'
  | 'dislike'
  | 'think'
  | 'point'
  | 'vote'
  | 'surprised';

export interface LobbyActionOption {
  id: LobbyPreviewActionId;
  icon: string;
  labelVi: string;
}

export const LOBBY_PREVIEW_ACTIONS: readonly LobbyActionOption[] = [
  { id: 'idle', icon: '🧍', labelVi: 'Đứng' },
  { id: 'walk', icon: '🚶', labelVi: 'Đi bộ' },
  { id: 'run', icon: '🏃', labelVi: 'Chạy' },
  { id: 'chair', icon: '🪑', labelVi: 'Ngồi' },
  { id: 'jump', icon: '⬆️', labelVi: 'Nhảy' },
  { id: 'heart', icon: '❤️', labelVi: 'Tim' },
  { id: 'like', icon: '👍', labelVi: 'Thích' },
  { id: 'dislike', icon: '👎', labelVi: 'Chê' },
  { id: 'think', icon: '🤔', labelVi: 'Nghĩ' },
  { id: 'point', icon: '👉', labelVi: 'Chỉ tay' },
  { id: 'vote', icon: '✋', labelVi: 'Bỏ phiếu' },
  { id: 'surprised', icon: '😲', labelVi: 'Ngạc nhiên' },
] as const;

/**
 * 8 compass sectors in clockwise viewer turntable order (starting from Front = 0°):
 * 0° south (front), 45° southwest, 90° west (left), 135° northwest,
 * 180° north (back), 225° northeast, 270° east (right), 315° southeast.
 */
const TURNTABLE_SECTORS: readonly {
  dir8: PointDirection8;
  cardinal4: V3Direction4;
  horiz: 'east' | 'west';
  labelVi: string;
}[] = [
  { dir8: 'south', cardinal4: 'south', horiz: 'east', labelVi: 'Mặt trước' },
  { dir8: 'southwest', cardinal4: 'west', horiz: 'west', labelVi: 'Chéo trái' },
  { dir8: 'west', cardinal4: 'west', horiz: 'west', labelVi: 'Mặt trái' },
  { dir8: 'northwest', cardinal4: 'west', horiz: 'west', labelVi: 'Sau trái' },
  { dir8: 'north', cardinal4: 'north', horiz: 'east', labelVi: 'Mặt sau' },
  { dir8: 'northeast', cardinal4: 'east', horiz: 'east', labelVi: 'Sau phải' },
  { dir8: 'east', cardinal4: 'east', horiz: 'east', labelVi: 'Mặt phải' },
  { dir8: 'southeast', cardinal4: 'east', horiz: 'east', labelVi: 'Chéo phải' },
] as const;

/**
 * Empirically measured feet center offsets (in % of 384px frame width) so shoes rest
 * dead-center on the wooden stool's concentric center rings across every direction.
 */
const FEET_CENTER_FIX_PCT: Record<PointGender, Record<V3Direction4, number>> = {
  male: {
    south: -0.8,
    west: 2.7,
    north: -0.15,
    east: -2.5,
  },
  female: {
    south: -1.95,
    west: 3.1,
    north: -0.5,
    east: -2.85,
  },
};

const preloadedSrcs = new Set<string>();

function preloadUrl(url: string): void {
  if (preloadedSrcs.has(url) || typeof Image === 'undefined') return;
  preloadedSrcs.add(url);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
}

function preloadCharacterPack(gender: PointGender): void {
  const appearanceId = gender === 'female' ? 'default-female' : 'default-male';
  for (const frame of getAllFramesForAppearance(appearanceId)) {
    preloadUrl(frame.publicPath);
  }
  if (gender === 'male') {
    for (const df of V3_DIRECTIONAL_CHAIR_FRAMES) {
      preloadUrl(df.publicPath);
    }
  }
  for (const sector of TURNTABLE_SECTORS) {
    const meta = POINT_TARGET_MANIFEST.frames[gender]?.standing?.[sector.dir8];
    if (meta) {
      const fileName = meta.file.split('/').pop();
      if (fileName) preloadUrl(`/assets/point-target/frames/${fileName}`);
    }
  }
}

export interface LobbyCharacterStageController {
  setGender: (gender: PointGender) => void;
  setAction: (action: LobbyPreviewActionId) => void;
  setYawDegrees: (deg: number) => void;
  turnByDegrees: (deltaDeg: number) => void;
  getState: () => {
    gender: PointGender;
    action: LobbyPreviewActionId;
    yawDeg: number;
    direction8: PointDirection8;
    cardinal4: V3Direction4;
    frameSrc: string;
  };
  destroy: () => void;
}

function wrapDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function mountLobbyCharacterStage(opts: {
  stageEl: HTMLElement;
  spriteImg: HTMLImageElement;
  shadowEl: HTMLElement;
  angleLabelEl?: HTMLElement | null;
  turnLeftBtn: HTMLButtonElement;
  turnRightBtn: HTMLButtonElement;
  actionsBarEl: HTMLElement;
  initialGender: PointGender;
}): LobbyCharacterStageController {
  let gender: PointGender = opts.initialGender;
  let action: LobbyPreviewActionId = 'idle';
  let yawDeg = 0; // 0° = south (front)
  let actionStartMs = performance.now();
  let lastFrameSrc = '';
  let rafId = 0;
  let destroyed = false;

  // Pointer drag turntable state
  let dragging = false;
  let dragStartX = 0;
  let dragStartYaw = 0;

  const isReducedMotion = (): boolean =>
    document.documentElement.classList.contains('dtl-reduced-motion') ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const getSector = () => {
    const idx = Math.round(wrapDeg(yawDeg) / 45) % 8;
    return TURNTABLE_SECTORS[idx];
  };

  const resolveSpriteFrame = (nowMs: number): {
    src: string;
    fixX: number;
    liftPx: number;
    isSeated: boolean;
    facingLabelVi: string;
  } => {
    const sector = getSector();
    const appearanceId = gender === 'female' ? 'default-female' : 'default-male';
    const pack = SPRITE_APPEARANCE_PACKS[appearanceId];
    const manifest = pack.manifest;
    const elapsed = isReducedMotion() ? 0 : Math.max(0, nowMs - actionStartMs);

    // 1. 8-way full-body directional pointing (all 8 real 384x384 PNGs for BOTH Male & Female!)
    if (action === 'point') {
      const meta = POINT_TARGET_MANIFEST.frames[gender]?.standing?.[sector.dir8];
      if (meta) {
        const fileName = meta.file.split('/').pop() ?? `${gender}_standing_${sector.dir8}.png`;
        return {
          src: `/assets/point-target/frames/${fileName}`,
          fixX: FEET_CENTER_FIX_PCT[gender][sector.cardinal4] * 0.5,
          liftPx: 0,
          isSeated: false,
          facingLabelVi: `Chỉ ${POINT_DIRECTION_LABELS_VI[sector.dir8]}`,
        };
      }
    }

    // 2. Sitting directly on the wooden stool (all 8 sectors for Male V3; east/west for Female V1)
    if (action === 'chair') {
      if (gender === 'male') {
        const dirChairMap: Partial<Record<PointDirection8, string>> = {
          south: '/assets/characters/male_v3/directional/chair_south.png',
          north: '/assets/characters/male_v3/directional/chair_north.png',
          northeast: '/assets/characters/male_v3/directional/chair_north_east.png',
          northwest: '/assets/characters/male_v3/directional/chair_north_west.png',
        };
        const directUrl = dirChairMap[sector.dir8];
        if (directUrl) {
          return {
            src: directUrl,
            fixX: 0,
            liftPx: 0,
            isSeated: true,
            facingLabelVi: sector.labelVi,
          };
        }
      }
      const chairDir: 'east' | 'west' =
        sector.dir8 === 'west' || sector.dir8 === 'southwest' || sector.dir8 === 'northwest'
          ? 'west'
          : 'east';
      const clip = manifest.animations.chair[chairDir] ?? manifest.animations.chair.east!;
      const sampled = sampleV3Clip(clip, elapsed, false);
      const frameMeta = manifest.frames[sampled.frame];
      const fileName = frameMeta.file.split('/').pop() ?? `${sampled.frame}.png`;
      return {
        src: `${pack.framesPublicBasePath}/${fileName}`,
        fixX: FEET_CENTER_FIX_PCT[gender][chairDir] * 0.45,
        liftPx: 0,
        isSeated: true,
        facingLabelVi: chairDir === 'west' ? 'Ngồi quay trái' : 'Ngồi quay phải',
      };
    }

    // 3. Cardinal 4-way locomotion (`idle`, `walk`, `run`) or 2-way emotes/jump (`heart`, `like`, etc.)
    const v3Action = action as V3ActionName;
    const animGroup = manifest.animations[v3Action];
    const has4Way = Boolean(animGroup.south && animGroup.north);
    const chosenDir: V3Direction4 = has4Way
      ? sector.cardinal4
      : sector.dir8 === 'west' || sector.dir8 === 'southwest' || sector.dir8 === 'northwest'
        ? 'west'
        : 'east';
    const rawClip = animGroup[chosenDir] ?? animGroup.south ?? animGroup.east ?? manifest.animations.idle.south!;

    // For emote preview chips, skip any leading idle_* padding frame so the emote pops immediately
    // on click (and shows the actual hero pose under reduced motion instead of idle).
    const isEmotePreview =
      v3Action === 'heart' ||
      v3Action === 'like' ||
      v3Action === 'dislike' ||
      v3Action === 'think' ||
      v3Action === 'vote' ||
      v3Action === 'surprised';
    const effectiveClip =
      isEmotePreview && rawClip.frames.length > 1 && rawClip.frames[0].startsWith('idle_')
        ? {
            ...rawClip,
            frames: rawClip.frames.slice(1),
            durationsMs: rawClip.durationsMs.slice(1),
          }
        : rawClip;
    const reducedElapsed = isEmotePreview && effectiveClip.frames.length > 1 ? effectiveClip.durationsMs[0] + 10 : 0;
    const sampled = sampleV3Clip(effectiveClip, isReducedMotion() ? reducedElapsed : elapsed, true);
    const frameMeta = manifest.frames[sampled.frame];
    const fileName = frameMeta.file.split('/').pop() ?? `${sampled.frame}.png`;

    const dirLabelMap: Record<V3Direction4, string> = {
      south: 'Mặt trước',
      west: 'Mặt trái',
      north: 'Mặt sau',
      east: 'Mặt phải',
    };

    return {
      src: `${pack.framesPublicBasePath}/${fileName}`,
      fixX: FEET_CENTER_FIX_PCT[gender][chosenDir],
      liftPx: sampled.visualLiftPx,
      isSeated: false,
      facingLabelVi: dirLabelMap[chosenDir],
    };
  };

  const renderFrame = (nowMs: number): void => {
    if (destroyed) return;
    const resolved = resolveSpriteFrame(nowMs);
    if (resolved.src !== lastFrameSrc) {
      lastFrameSrc = resolved.src;
      opts.spriteImg.src = resolved.src;
    }

    const liftPct = (resolved.liftPx / 384) * 98;
    opts.spriteImg.style.setProperty('--feet-fix-x', `${resolved.fixX.toFixed(2)}%`);
    opts.spriteImg.style.setProperty('--pose-lift-y', `${liftPct.toFixed(2)}%`);
    opts.spriteImg.classList.toggle('is-seated', resolved.isSeated);
    opts.spriteImg.dataset.character = gender;
    opts.spriteImg.dataset.action = action;
    opts.spriteImg.dataset.direction = getSector().dir8;

    // Ground contact shadow gently shrinks during jump arc
    const liftRatio = Math.min(1, Math.max(0, resolved.liftPx / 48));
    const shadowScale = 1 - liftRatio * 0.34;
    const shadowOpacity = (resolved.isSeated ? 0.55 : 0.72) * (1 - liftRatio * 0.45);
    opts.shadowEl.style.transform = `translateX(-50%) scale(${shadowScale.toFixed(3)})`;
    opts.shadowEl.style.opacity = shadowOpacity.toFixed(2);
    if (opts.angleLabelEl) {
      opts.angleLabelEl.textContent = `↺ ${resolved.facingLabelVi} · ${Math.round(wrapDeg(yawDeg))}°`;
    }
  };

  const syncActionButtons = (): void => {
    opts.actionsBarEl.querySelectorAll<HTMLButtonElement>('[data-lobby-action]').forEach((btn) => {
      const id = btn.dataset.lobbyAction as LobbyPreviewActionId;
      const active = id === action;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };

  const renderActionButtons = (): void => {
    opts.actionsBarEl.innerHTML = LOBBY_PREVIEW_ACTIONS.map(
      (item) => `
        <button
          type="button"
          class="dtl-emote-chip ${item.id === action ? 'active' : ''}"
          data-lobby-action="${item.id}"
          aria-pressed="${item.id === action ? 'true' : 'false'}"
          title="${item.labelVi}"
        >
          <span class="dtl-emote-ico" aria-hidden="true">${item.icon}</span>
          <span class="dtl-emote-lbl">${item.labelVi}</span>
        </button>
      `
    ).join('');

    opts.actionsBarEl.querySelectorAll<HTMLButtonElement>('[data-lobby-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.lobbyAction as LobbyPreviewActionId;
        if (!next) return;
        action = action === next && next !== 'idle' ? 'idle' : next;
        actionStartMs = performance.now();
        syncActionButtons();
        renderFrame(actionStartMs);
      });
    });
  };

  const stepForCurrentAction = (): number => {
    if (action === 'point' || (action === 'chair' && gender === 'male')) return 45;
    if (action === 'idle' || action === 'walk' || action === 'run') return 90;
    return 180;
  };

  const onPointerDown = (e: PointerEvent): void => {
    // Do not intercept clicks on the left/right arrow buttons
    if ((e.target as HTMLElement | null)?.closest('button')) return;
    dragging = true;
    dragStartX = e.clientX;
    dragStartYaw = yawDeg;
    opts.stageEl.classList.add('is-dragging');
    try {
      opts.stageEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic pointer event
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (!dragging) return;
    const dx = e.clientX - dragStartX;
    // Drag right -> turn character to face right (clockwise turntable feel)
    yawDeg = wrapDeg(dragStartYaw - dx * 1.35);
    renderFrame(performance.now());
  };

  const endDrag = (e?: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    opts.stageEl.classList.remove('is-dragging');
    if (e) {
      try {
        opts.stageEl.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const step = stepForCurrentAction();
    yawDeg = wrapDeg(yawDeg + (e.deltaY > 0 ? step : -step));
    renderFrame(performance.now());
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    const step = stepForCurrentAction();
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      yawDeg = wrapDeg(yawDeg + step);
      renderFrame(performance.now());
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      yawDeg = wrapDeg(yawDeg - step);
      renderFrame(performance.now());
    }
  };

  const onTurnLeft = (): void => {
    yawDeg = wrapDeg(yawDeg + stepForCurrentAction());
    renderFrame(performance.now());
  };

  const onTurnRight = (): void => {
    yawDeg = wrapDeg(yawDeg - stepForCurrentAction());
    renderFrame(performance.now());
  };

  opts.stageEl.addEventListener('pointerdown', onPointerDown);
  opts.stageEl.addEventListener('pointermove', onPointerMove);
  opts.stageEl.addEventListener('pointerup', endDrag);
  opts.stageEl.addEventListener('pointercancel', endDrag);
  opts.stageEl.addEventListener('wheel', onWheel, { passive: false });
  opts.stageEl.addEventListener('keydown', onKeyDown);
  opts.turnLeftBtn.addEventListener('click', onTurnLeft);
  opts.turnRightBtn.addEventListener('click', onTurnRight);

  renderActionButtons();
  preloadCharacterPack(gender);
  renderFrame(performance.now());

  const tick = (nowMs: number) => {
    if (destroyed) return;
    renderFrame(nowMs);
    rafId = window.requestAnimationFrame(tick);
  };
  rafId = window.requestAnimationFrame(tick);

  return {
    setGender: (nextGender) => {
      if (gender === nextGender) return;
      gender = nextGender;
      preloadCharacterPack(gender);
      renderFrame(performance.now());
    },
    setAction: (nextAction) => {
      action = nextAction;
      actionStartMs = performance.now();
      syncActionButtons();
      renderFrame(actionStartMs);
    },
    setYawDegrees: (deg) => {
      yawDeg = wrapDeg(deg);
      renderFrame(performance.now());
    },
    turnByDegrees: (deltaDeg) => {
      yawDeg = wrapDeg(yawDeg + deltaDeg);
      renderFrame(performance.now());
    },
    getState: () => {
      const s = getSector();
      return {
        gender,
        action,
        yawDeg: Math.round(wrapDeg(yawDeg)),
        direction8: s.dir8,
        cardinal4: s.cardinal4,
        frameSrc: lastFrameSrc,
      };
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      opts.stageEl.removeEventListener('pointerdown', onPointerDown);
      opts.stageEl.removeEventListener('pointermove', onPointerMove);
      opts.stageEl.removeEventListener('pointerup', endDrag);
      opts.stageEl.removeEventListener('pointercancel', endDrag);
      opts.stageEl.removeEventListener('wheel', onWheel);
      opts.stageEl.removeEventListener('keydown', onKeyDown);
      opts.turnLeftBtn.removeEventListener('click', onTurnLeft);
      opts.turnRightBtn.removeEventListener('click', onTurnRight);
    },
  };
}

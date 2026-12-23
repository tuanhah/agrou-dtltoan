export interface DtlBadgeDefinition {
  id: string;
  name: string;
  img: string;
  textureKey: string;
}

export const DTL_BADGE_LIST: readonly DtlBadgeDefinition[] = Object.freeze([
  {
    id: 'tree',
    name: 'Huy hiệu Cổ Thụ',
    img: '/assets/dtl-title-v3/village.png',
    textureKey: 'dtl_badge_tree',
  },
  {
    id: 'moon',
    name: 'Huy hiệu Sói Bạc',
    img: '/assets/dtl-title-v3/white_wolf.png',
    textureKey: 'dtl_badge_moon',
  },
  {
    id: 'heart',
    name: 'Huy hiệu Tình Yêu',
    img: '/assets/dtl-title-v3/cupid_charm.png',
    textureKey: 'dtl_badge_heart',
  },
  {
    id: 'flute',
    name: 'Huy hiệu Khúc Ca',
    img: '/assets/dtl-title-v3/magic_flute.png',
    textureKey: 'dtl_badge_flute',
  },
  {
    id: 'shield',
    name: 'Huy hiệu Lá Chắn',
    img: '/assets/dtl-title-v3/guardian_shield.png',
    textureKey: 'dtl_badge_shield',
  },
]);

const BADGE_BY_ID = new Map<string, DtlBadgeDefinition>(
  DTL_BADGE_LIST.map((b) => [b.id, b])
);

export function getDtlBadgeInfo(badgeId: string | null | undefined): DtlBadgeDefinition | null {
  if (!badgeId) return null;
  return BADGE_BY_ID.get(badgeId) ?? null;
}

function escapeAttr(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Renders a crisp inline badge icon next to a player's name (empty string when none equipped). */
export function renderInlineBadgeHtml(
  badgeId: string | null | undefined,
  size: 'xs' | 'sm' | 'md' = 'sm'
): string {
  const info = getDtlBadgeInfo(badgeId);
  if (!info) return '';
  return `<img class="dtl-inline-badge dtl-inline-badge-${size}" src="${info.img}" alt="${escapeAttr(info.name)}" title="${escapeAttr(info.name)}" data-badge-id="${info.id}" />`;
}

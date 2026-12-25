import { ROLE_DEFINITIONS, RoleId } from '@/werewolf/RoleDefinitions';
import { getRoleEffectItemPublicPath } from '@/werewolf/RoleEffectsManifest';
import type { ClientMatchStateView } from '@/werewolf/WerewolfServerEngine';
import type { RoleMenuSkillId, RoleSkillMenuItem, RoleSkillTargetCandidate } from './RoleSkillMenu';

/**
 * Skill controls in the dock under the map.
 *
 * Pure presentation of the server-projected view + skill descriptors built by
 * `buildRoleSkillMenuItems` / `getValidTargetsForSkill`. It never decides eligibility on
 * its own: enabled/disabled, stock, skip and valid targets all come from the server view.
 * Private intel (journal, hints) is read only from fields the server filtered for this viewer.
 */

const HUD_ICON_BASE = '/assets/skill-hud-v2/icons';

type HudIcon =
  | 'heal_potion'
  | 'poison_potion'
  | 'guardian_shield'
  | 'wolf_token'
  | 'seer_orb'
  | 'cupid_charm'
  | 'hunter_bow'
  | 'vote_token'
  | 'spirit_charm'
  | 'peek_eye'
  | 'white_wolf'
  | 'magic_flute'
  | 'elder_staff';

const NEW_ICONS = new Set<HudIcon>(['peek_eye', 'white_wolf', 'magic_flute', 'elder_staff']);

export function hudIconUrl(icon: HudIcon): string {
  return NEW_ICONS.has(icon)
    ? `${HUD_ICON_BASE}/${icon}.png`
    : getRoleEffectItemPublicPath(icon as Parameters<typeof getRoleEffectItemPublicPath>[0]);
}

const SKILL_HUD_ICONS: Partial<Record<RoleMenuSkillId, HudIcon>> = {
  little_girl_peek: 'peek_eye',
  white_wolf_kill: 'white_wolf',
  pied_piper_charm: 'magic_flute',
  chief_appoint: 'vote_token',
};

export function skillIconUrl(item: RoleSkillMenuItem): string {
  const icon = SKILL_HUD_ICONS[item.skillId];
  return icon ? hudIconUrl(icon) : item.iconUrl;
}

export type SkillHudStatus = 'ready' | 'locked' | 'pending' | 'done' | 'holding' | 'observer';

export interface SkillHudLocalState {
  activeSkillId: RoleMenuSkillId | null;
  selectedTargetIds: string[];
  pending: boolean;
  holding: boolean;
  journalOpen: boolean;
  journalSeen: number;
  notice: { text: string; kind: 'info' | 'ok' | 'err' } | null;
}

/** Hold-to-use skills (Little Girl peek) vs target-selection skills. */
export function skillMode(item: RoleSkillMenuItem): 'hold' | 'target' {
  return item.skillId === 'little_girl_peek' ? 'hold' : 'target';
}

/** Eliminated viewer who still has one last act: Hunter's shot or naming the next chief. */
export const isLastActWindow = (view: ClientMatchStateView) =>
  (view.phase === 'HUNTER_REVENGE' && view.pendingHunterId === view.viewerId) ||
  (view.phase === 'CHIEF_SUCCESSION' && view.pendingChiefId === view.viewerId);

export function deriveSkillHudStatus(
  view: ClientMatchStateView,
  items: RoleSkillMenuItem[],
  local: Pick<SkillHudLocalState, 'pending' | 'holding'>,
): SkillHudStatus {
  if (local.pending) return 'pending';
  if (local.holding) return 'holding';
  if (!view.selfIsAlive && !isLastActWindow(view)) return 'observer';
  if (items.some((i) => i.enabled)) return 'ready';
  if (items.length > 0 && items.every((i) => i.consumed || i.skipped)) return 'done';
  return 'locked';
}

/** Roles with nothing to do in a night without a victim. */
const CALM_ROLES: RoleId[] = ['werewolf', 'white_wolf', 'little_girl'];

/** Short reason when there is no usable action (never reveals other players' secrets). */
export function lockedReason(view: ClientMatchStateView, items: RoleSkillMenuItem[]): { title: string; hint: string } {
  if (!view.selfIsAlive && !isLastActWindow(view)) {
    return { title: 'Bạn đã bị loại', hint: 'Kỹ năng thường đã khóa. Bạn có thể trò chuyện ở kênh linh hồn.' };
  }
  if (view.phase === 'HUNTER_REVENGE') {
    return { title: 'Lượt cuối của Thợ Săn', hint: 'Đang chờ Thợ Săn hành động.' };
  }
  if (view.phase === 'CHIEF_SUCCESSION') {
    return { title: 'Chọn Trưởng Làng mới', hint: 'Đang chờ Trưởng Làng cũ chọn người kế nhiệm.' };
  }
  if (view.phase === 'DAY_DISCUSSION') {
    return {
      title: view.dayNumber > 0 ? 'Đã sang bình minh' : 'Thảo luận ban ngày',
      hint: 'Nói hoặc nhắn xem bạn nghi ai. Sắp đến giờ bỏ phiếu.',
    };
  }
  if (view.phase === 'DAY_VOTE') {
    return { title: 'Đang biểu quyết', hint: 'Bỏ phiếu ẩn danh trên bảng phiếu.' };
  }
  if (items.length > 0 && items.every((i) => i.consumed || i.skipped)) {
    return { title: 'Đã hoàn tất lượt', hint: 'Chờ những người khác làm xong.' };
  }
  if (view.calmNight && CALM_ROLES.includes(view.selfRole!)) {
    return { title: 'Đêm đầu yên bình', hint: 'Đêm nay chưa ai bị hại. Hãy đợi trời sáng.' };
  }
  const reason = items.find((i) => !i.enabled && i.disabledReason)?.disabledReason;
  if (reason) return { title: 'Chưa đến lượt', hint: reason };
  if (view.villagerPowersDisabled && ROLE_DEFINITIONS[view.selfRole!]?.faction === 'villager') {
    return { title: 'Kỹ năng bị vô hiệu', hint: 'Già Làng chết vì chính dân làng, Phe Dân Làng mất kỹ năng.' };
  }
  switch (view.selfRole) {
    case 'villager':
      return { title: 'Ngủ yên trong đêm', hint: 'Dân Làng chỉ bỏ phiếu vào ban ngày.' };
    case 'elder':
      return { title: 'Kỹ năng bị động', hint: `Còn ${view.elderLivesRemaining}/1 mạng phụ chống Sói cắn.` };
    case 'tanner':
      return { title: 'Không có kỹ năng đêm', hint: 'Thắng nếu bị làng treo cổ.' };
    case 'hunter':
      return { title: 'Kỹ năng bị động', hint: 'Bắn trả khi máy chủ mở lượt cuối.' };
    case 'lovers':
      return { title: 'Cặp Đôi', hint: 'Sống chết có nhau. Chỉ bỏ phiếu ban ngày.' };
    case 'village_chief':
      return { title: 'Trưởng Làng', hint: 'Phiếu ban ngày tính ×2.' };
    default:
      return { title: 'Chưa đến lượt', hint: 'Không có kỹ năng chủ động ở pha này.' };
  }
}

const nameOf = (view: ClientMatchStateView, id: string | null | undefined) =>
  (id && view.players.find((p) => p.playerId === id)?.displayName) || id || '';

/** Owner-only private journal built strictly from viewer-filtered server fields. */
export function buildPrivateJournal(view: ClientMatchStateView): string[] {
  const out: string[] = [];
  const lover = view.selfLoverPartnerId
    ? view.players.find((p) => p.playerId === view.selfLoverPartnerId)
    : null;
  if (lover) out.push(`Cặp Đôi · Nửa kia của bạn: ${lover.displayName}${lover.isAlive ? '' : ' (đã rời làng)'}.`);
  if (view.selfRole === 'werewolf' || view.selfRole === 'white_wolf') {
    const mates = view.players.filter(
      (p) =>
        p.playerId !== view.viewerId &&
        (p.visibleRoleId === 'werewolf' || p.visibleRoleId === 'white_wolf'),
    );
    out.push(
      `Đồng đội Sói: ${mates.length ? mates.map((m) => m.displayName + (m.isAlive ? '' : ' (loại)')).join(', ') : 'chỉ còn bạn'}.`,
    );
  }
  if (view.selfRole === 'cupid' && view.cupidLinkedPairIds) {
    out.push(`Đã ghép đôi: ${nameOf(view, view.cupidLinkedPairIds[0])} ♥ ${nameOf(view, view.cupidLinkedPairIds[1])}.`);
  }
  for (const r of view.seerResults) {
    out.push(`Đêm ${r.night} · ${nameOf(view, r.targetId)}: ${r.isWerewolfFaction ? 'PHE MA SÓI' : 'không phải Ma Sói'}.`);
  }
  for (const r of view.littleGirlPeekResults) {
    const seen = `Sói là ${r.suspectIds.map((id) => nameOf(view, id)).join(' hoặc ')}`;
    out.push(`Đêm ${r.night} · Nhìn trộm: ${seen}${r.detectedByWolves ? ' · đã bị Sói bắt gặp' : ' · không bị phát hiện'}.`);
  }
  if (view.selfRole === 'pied_piper') {
    out.push(`Thôi miên: ${view.charmedAliveCount}/${view.charmedTargetTotal} người sống khác.`);
  }
  if (view.selfIsCharmed && view.selfRole !== 'pied_piper') {
    out.push('Bạn nghe tiếng sáo thôi miên văng vẳng quanh mình.');
  }
  if (view.wolfAlertMessageVi) out.push(`Cảnh báo đàn Sói: ${view.wolfAlertMessageVi}`);
  return out;
}

/** Private hint shown next to the action it concerns (owner only, current night). */
export function actionHint(view: ClientMatchStateView, item: RoleSkillMenuItem | null): string | null {
  if (!item) return null;
  switch (item.skillId) {
    case 'witch_heal':
      return view.witchWolfVictimId
        ? `Sói đang nhắm: ${nameOf(view, view.witchWolfVictimId)}. Chỉ bạn thấy.`
        : 'Đàn Sói chưa chốt nạn nhân.';
    case 'guard_cast':
      return view.guardBlockedTargetId
        ? `Không bảo vệ lại ${nameOf(view, view.guardBlockedTargetId)} (đêm trước).`
        : null;
    case 'wolf_attack':
      if (view.wolfPackTargetId) return `Đàn đang nhắm: ${nameOf(view, view.wolfPackTargetId)}.`;
      return view.nightUsedActions.includes('werewolf_kill')
        ? 'Đàn chưa thống nhất. Hòa phiếu thì đêm nay không ai bị cắn.'
        : null;
    case 'white_wolf_kill':
      return 'Lượt riêng của Sói Trắng. Đàn Sói không biết.';
    case 'little_girl_peek':
      return 'Giữ nút để quan sát lúc Sói thức. Chỉ bạn thấy thông tin.';
    default:
      return null;
  }
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** What each skill does to the person picked: the button says it with their name. */
const VERBS: Partial<Record<RoleMenuSkillId, { act: string; ask: string }>> = {
  vote_commit: { act: 'Bỏ phiếu cho', ask: 'bỏ phiếu' },
  witch_heal: { act: 'Cứu', ask: 'cứu' },
  witch_poison: { act: 'Đầu độc', ask: 'đầu độc' },
  chief_appoint: { act: 'Trao chức cho', ask: 'trao chức Trưởng Làng' },
  seer_inspect: { act: 'Soi', ask: 'soi' },
  guard_cast: { act: 'Bảo vệ', ask: 'bảo vệ' },
  wolf_attack: { act: 'Cắn', ask: 'cắn' },
  white_wolf_kill: { act: 'Cắn', ask: 'cắn' },
  cupid_link: { act: 'Ghép đôi', ask: 'ghép đôi' },
  pied_piper_charm: { act: 'Thôi miên', ask: 'thôi miên' },
  hunter_release: { act: 'Bắn', ask: 'bắn' },
};

/** Says what a confirmed skill did, for the middle of the screen. */
export const doneLine = (skillId: RoleMenuSkillId, names: string[]): string =>
  `✓ Đã ${(VERBS[skillId]?.act ?? 'chọn').toLowerCase()} ${names.join(' và ')}`;

function primaryLabel(item: RoleSkillMenuItem, local: SkillHudLocalState, picked: string): string {
  if (local.pending) return 'Đang xác nhận…';
  if (skillMode(item) === 'hold') return local.holding ? 'Đang nhìn trộm · Thả để dừng' : 'Giữ để nhìn trộm';
  return `${VERBS[item.skillId]?.act ?? 'Chọn'} ${picked}`;
}

/** The line that says whom to touch on the map; nothing once the button can say it. */
function askLine(view: ClientMatchStateView, item: RoleSkillMenuItem, targets: RoleSkillTargetCandidate[], picked: string, count: number): string {
  const verb = VERBS[item.skillId]?.ask ?? 'chọn';
  if (item.requiredTargets === 2) {
    if (!count) return `Chạm vào hai người bạn muốn ${verb}`;
    // With both picked the button names them
    return count < 2 ? `Mục tiêu ${count}/2: ${picked} · chạm thêm một người` : '';
  }
  if (count) return '';
  if (item.skillId === 'wolf_attack' && view.wolfPackTargetId) return 'Chạm người khác nếu muốn đổi';
  const valid = targets.filter((c) => c.valid);
  return valid.length === 1 ? `Chạm vào ${valid[0].displayName} để ${verb}` : `Chạm vào người bạn muốn ${verb}`;
}

function tileSubtitle(item: RoleSkillMenuItem): string {
  if (item.consumed || item.skipped) return item.stockLabel;
  if (!item.enabled) return item.stockLabel;
  if (skillMode(item) === 'hold') return 'Nhấn giữ';
  const pick =
    item.requiredTargets === 2
      ? item.minTargets === 1
        ? 'Chọn 1–2 người'
        : 'Chọn 2 người'
      : 'Chọn 1 người';
  return `${item.stockLabel} · ${pick}`;
}

/** The action the panel focuses: armed skill, else the first one the server enables. */
export function currentSkill(items: RoleSkillMenuItem[], activeSkillId: RoleMenuSkillId | null) {
  return (
    (activeSkillId && items.find((i) => i.skillId === activeSkillId && i.enabled)) ||
    items.find((i) => i.enabled) ||
    null
  );
}

export function renderSkillHudV2(
  view: ClientMatchStateView,
  items: RoleSkillMenuItem[],
  candidates: RoleSkillTargetCandidate[],
  local: SkillHudLocalState,
): string {
  const current = currentSkill(items, local.activeSkillId);
  const journal = buildPrivateJournal(view);
  const newCount = Math.max(0, journal.length - local.journalSeen);
  const hint = actionHint(view, current);
  const tiles = items
    .map((it) => {
      const selected = current?.skillId === it.skillId;
      const disabled = !it.enabled || local.pending || local.holding;
      return `<button type="button" class="shv2-tile${selected ? ' selected' : ''}${it.consumed ? ' consumed' : ''}"
        data-shv2-skill="${it.skillId}" ${disabled ? 'disabled' : ''} aria-pressed="${selected}"
        title="${esc(it.disabledReason ?? it.descriptionVi)}">
        <img src="${skillIconUrl(it)}" alt="" />
        <span><b>${esc(it.labelVi)}</b><small>${esc(tileSubtitle(it))}</small></span>
      </button>`;
    })
    .join('');

  const picked = local.selectedTargetIds.map((id) => nameOf(view, id)).join(' và ');
  let actionBlock = '';
  if (current) {
    const mode = skillMode(current);
    const canConfirm =
      mode === 'target' &&
      !local.pending &&
      local.selectedTargetIds.length >= current.minTargets &&
      local.selectedTargetIds.length <= current.requiredTargets &&
      local.selectedTargetIds.length > 0;
    const count = local.selectedTargetIds.length;
    const ask = mode === 'target' ? askLine(view, current, candidates, picked, count) : '';
    const holdBox =
      mode === 'hold'
        ? `<div class="shv2-hold"><p>Giữ nút để quan sát lúc Sói thức.</p><small>Thả tay là dừng ngay.</small></div>`
        : '';
    const primaryDisabled = mode === 'target' ? !canConfirm : local.pending;
    actionBlock = `
      ${hint && mode !== 'hold' ? `<div class="shv2-hint">${esc(hint)}</div>` : ''}
      ${holdBox}${ask ? `<div class="shv2-ask">${esc(ask)}</div>` : ''}
      <div class="shv2-actions">
        <button type="button" class="shv2-primary${local.holding ? ' holding' : ''}" data-shv2-primary="${mode}"
          ${primaryDisabled ? 'disabled' : ''} ${mode === 'target' && !count && !local.pending ? 'hidden' : ''}>${esc(primaryLabel(current, local, picked))}</button>
        ${count && !local.pending ? '<button type="button" class="shv2-clear" data-shv2-clear aria-label="Bỏ chọn" title="Bỏ chọn">×</button>' : ''}
        ${
          current.canSkip
            ? `<button type="button" class="shv2-secondary" data-shv2-skip="${current.skillId}" ${local.pending || local.holding ? 'disabled' : ''}>Bỏ qua</button>`
            : ''
        }
      </div>`;
  } else {
    const r = lockedReason(view, items);
    actionBlock = `<div class="shv2-status"><b>${esc(r.title)}</b><p>${esc(r.hint)}</p></div>`;
  }

  return `
    <div class="shv2-body">
      ${items.length ? `<div class="shv2-tiles${items.length === 1 ? ' single' : ''}" role="group" aria-label="Kỹ năng vai trò">${tiles}</div>` : ''}
      ${actionBlock}
      ${local.notice && !(local.notice.kind === 'ok' && current?.skillId === 'wolf_attack' && hint) ? `<div class="shv2-notice ${local.notice.kind}" role="status">${esc(local.notice.text)}</div>` : ''}
      <div class="shv2-journal">
        <button type="button" class="shv2-journal-toggle" data-shv2-journal aria-expanded="${local.journalOpen}">
          <span>📜 Nhật ký riêng</span>
          <span class="shv2-journal-right"><span class="shv2-count${newCount ? ' new' : ''}">${newCount ? '+' + newCount : journal.length}</span>${local.journalOpen ? '⌃' : '⌄'}</span>
        </button>
        ${
          local.journalOpen
            ? `<div class="shv2-journal-content">${
                journal.length ? journal.map((j) => `<p>${esc(j)}</p>`).join('') : '<p>Chưa có ghi nhận riêng.</p>'
              }</div>`
            : ''
        }
      </div>
    </div>`;
}

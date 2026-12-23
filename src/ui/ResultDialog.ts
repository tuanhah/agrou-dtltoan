import { renderInlineBadgeHtml } from '@/auth/dtlBadges';
import { didViewerWin } from '@/werewolf/BotBrain';
import { MATCH_MVP_COINS, MATCH_WIN_COINS, MatchScoreEntry } from '@/werewolf/MatchScoring';
import { ROLE_DEFINITIONS } from '@/werewolf/RoleDefinitions';
import type { ClientMatchStateView } from '@/werewolf/WerewolfServerEngine';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface MatchResultRenderOptions {
  /** A match with bots: it pays no coins, so none are shown. */
  practice?: boolean;
  rewardStatus?: {
    text: string;
    tone?: 'pending' | 'credited' | 'info';
  };
  badgesByPlayerId?: Record<string, string | null>;
}

/** Updates the live wallet sync pill inside an open match result dialog without re-rendering. */
export function updateResultRewardStatus(
  modal: HTMLElement,
  text: string,
  tone: 'pending' | 'credited' | 'info' = 'info'
): void {
  const el = modal.querySelector<HTMLElement>('[data-reward-sync]');
  if (!el) return;
  el.textContent = text;
  el.className = `match-reward-sync is-${tone}`;
}

function renderEntryRow(
  entry: MatchScoreEntry,
  rank: number,
  isViewer: boolean,
  badgeId?: string | null,
  practice = false
): string {
  const def = ROLE_DEFINITIONS[entry.roleId];
  const rowClasses = [
    'match-score-row',
    !entry.isAlive && 'dead',
    entry.isMvp && 'is-mvp',
    entry.won && !entry.isMvp && 'is-win',
    isViewer && 'is-me',
  ]
    .filter(Boolean)
    .join(' ');

  const rankBadge = entry.isMvp ? '👑' : `#${rank}`;
  const coinPill =
    entry.rewardCoins > 0 && !practice
      ? `<span class="match-coin-pill ${entry.isMvp ? 'mvp' : 'win'}">+${entry.rewardCoins} xu</span>`
      : '';
  const chips =
    entry.highlights.length > 0
      ? `<div class="match-highlight-row">${entry.highlights
          .map((h) => `<span class="match-highlight-chip">${esc(h)}</span>`)
          .join('')}</div>`
      : '';

  return `
    <li class="${rowClasses}" data-player-id="${esc(entry.playerId)}">
      <div class="match-score-rank">${rankBadge}</div>
      <div class="match-score-main">
        <div class="match-score-top">
          <span class="match-score-name">${esc(entry.displayName)}${renderInlineBadgeHtml(badgeId, 'xs')}${isViewer ? ' <em>(Bạn)</em>' : ''}</span>
          <b class="match-score-role" style="color:${def?.borderColor ?? 'inherit'}">${def?.nameVi ?? ''}</b>
          <small class="match-score-life">${entry.isAlive ? 'Sống sót' : 'Đã loại'}</small>
        </div>
        ${chips}
      </div>
      <div class="match-score-right">
        <strong class="match-score-pts">${entry.score} đ</strong>
        ${coinPill}
      </div>
    </li>
  `;
}

/** Fills `modal` with victory outcome, MVP spotlight, coin rewards, and full scoreboard. */
export function renderMatchResult(
  modal: HTMLElement,
  view: ClientMatchStateView,
  buttonsHtml: string,
  options: MatchResultRenderOptions = {}
): void {
  if (!view.victory) return;

  const practice = options.practice ?? false;
  const scoreboard = view.scoreboard;
  const selfEntry = scoreboard?.entries.find((e) => e.playerId === view.viewerId) ?? null;
  const mvpEntry = scoreboard?.mvpPlayerId
    ? scoreboard.entries.find((e) => e.playerId === scoreboard.mvpPlayerId) ?? null
    : null;

  const viewerWon = selfEntry ? selfEntry.won : didViewerWin(view);
  const title =
    view.victory.winner === 'none'
      ? 'Không ai thắng'
      : selfEntry?.isMvp
        ? '👑 Bạn là MVP!'
        : viewerWon
          ? 'Bạn thắng!'
          : 'Bạn thua';

  const bannerTone = selfEntry?.isMvp ? 'is-mvp' : viewerWon ? 'is-win' : 'is-loss';
  const bannerHeadline = selfEntry?.isMvp
    ? `👑 MVP trận đấu${practice ? '' : ` · +${MATCH_MVP_COINS} xu`}`
    : viewerWon
      ? `🏆 Chiến thắng${practice ? '' : ` · +${MATCH_WIN_COINS} xu`}`
      : practice
        ? 'Ván luyện tập'
        : 'Chưa nhận xu trận này';
  const rates = practice
    ? 'Chơi với bot không nhận xu'
    : `Thắng +${MATCH_WIN_COINS} xu · MVP +${MATCH_MVP_COINS} xu`;
  const bannerSub = selfEntry
    ? `Điểm của bạn: ${selfEntry.score} điểm · ${rates}`
    : rates;

  const syncText = options.rewardStatus?.text ?? '';
  const syncTone = options.rewardStatus?.tone ?? 'info';

  const badges = options.badgesByPlayerId ?? {};
  const mvpDef = mvpEntry ? ROLE_DEFINITIONS[mvpEntry.roleId] : null;
  const mvpHtml = mvpEntry
    ? `
      <div class="match-mvp-card" id="match-mvp-card">
        <div class="match-mvp-badge">👑 MVP</div>
        <div class="match-mvp-info">
          <div class="match-mvp-head">
            <strong>${esc(mvpEntry.displayName)}${renderInlineBadgeHtml(badges[mvpEntry.playerId], 'sm')}</strong>
            <span style="color:${mvpDef?.borderColor ?? '#fde68a'}">${mvpDef?.nameVi ?? ''}</span>
          </div>
          <div class="match-highlight-row">
            ${mvpEntry.highlights.map((h) => `<span class="match-highlight-chip mvp">${esc(h)}</span>`).join('')}
          </div>
        </div>
        <div class="match-mvp-reward">
          <b>${mvpEntry.score} điểm</b>
          ${practice ? '' : `<span class="match-coin-pill mvp">+${mvpEntry.rewardCoins} xu</span>`}
        </div>
      </div>
    `
    : '';

  const rowsHtml = scoreboard
    ? `<ul class="match-scoreboard-list" id="match-scoreboard-list">${scoreboard.entries
        .map((entry, idx) =>
          renderEntryRow(entry, idx + 1, entry.playerId === view.viewerId, badges[entry.playerId], practice)
        )
        .join('')}</ul>`
    : `<ul class="bot-roles">${view.players
        .map((p) => {
          const def = p.visibleRoleId ? ROLE_DEFINITIONS[p.visibleRoleId] : null;
          return `<li class="${p.isAlive ? '' : 'dead'}"><span>${esc(p.displayName)}</span>
            <b style="color:${def?.borderColor ?? 'inherit'}">${def?.nameVi ?? ''}</b>
            <small>${p.isAlive ? 'Còn sống' : 'Đã chết'}</small></li>`;
        })
        .join('')}</ul>`;

  modal.classList.remove('hidden');
  modal.innerHTML = `
    <div class="ww-backdrop"></div>
    <div class="ww-deck-dialog bot-dialog result-dialog" role="dialog" aria-modal="true" aria-labelledby="bot-title">
      <div class="match-result-head">
        <h2 id="bot-title">${title}</h2>
        <p>${esc(view.victory.reasonVi)}</p>
      </div>

      <div class="match-reward-banner ${bannerTone}" id="match-reward-banner">
        <div class="match-reward-main">
          <strong>${bannerHeadline}</strong>
          <small>${bannerSub}</small>
        </div>
        <span class="match-reward-sync is-${syncTone}" data-reward-sync>${esc(syncText)}</span>
      </div>

      ${mvpHtml}

      <div class="match-board-header">
        <span>Bảng điểm trận đấu</span>
        <small>${rates}</small>
      </div>
      ${rowsHtml}

      <div class="bot-actions">${buttonsHtml}</div>
    </div>`;
  modal.querySelector<HTMLElement>('.bot-actions button')?.focus();
}

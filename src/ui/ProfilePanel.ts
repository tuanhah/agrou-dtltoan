import type { VictoryResult } from '@/werewolf/WerewolfServerEngine';
import { ROLE_DEFINITIONS } from '@/werewolf/RoleDefinitions';
import { getRoleIntroSkillIconUrl } from '@/werewolf/RoleIntroModel';
import { FriendAction, MatchDetail, MatchItem, PlayerProfile, Relation, social } from '@/social/api';
import { ACHIEVEMENTS, AchievementId } from '../../shared/achievements.mjs';
import { renderInlineBadgeHtml } from '@/auth/dtlBadges';
import { escapeHtml } from './DtlLobbyModals';
import { achievementIcon, gameButton, gameTabs, icon, openGameModal, playerAvatar, progressBar, stateLine } from './kit/kit';

export type ProfileTab = 'profile' | 'titles' | 'history';

export const WINNER_TEXT: Record<VictoryResult['winner'], string> = {
  villager: 'Phe Dân Làng thắng', werewolf: 'Phe Ma Sói thắng', white_wolf: 'Sói Trắng thắng', tanner: 'Thằng Ngố thắng',
  pied_piper: 'Kẻ Thổi Sáo thắng', lovers: 'Cặp Đôi thắng', none: 'Không ai thắng',
};

const two = (n: number) => String(n).padStart(2, '0');
const when = (at: number) => {
  const d = new Date(at);
  return `${two(d.getHours())}:${two(d.getMinutes())} · ${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
};
const minutes = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 1 ? 'Dưới 1 phút' : m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`;
};
const roleName = (id: string) => ROLE_DEFINITIONS[id as keyof typeof ROLE_DEFINITIONS]?.nameVi ?? id;
const roleIcon = (id: string) => (id in ROLE_DEFINITIONS ? `<img class="pf-role" src="${getRoleIntroSkillIconUrl(id as keyof typeof ROLE_DEFINITIONS)}" alt="" />` : '');

/** Somebody's profile; one's own also has every title and the match history. */
export function openProfilePanel(publicId: string, first: ProfileTab, deps: {
  toast: (text: string) => void;
  editProfile: () => void;
  friend: (what: FriendAction, publicId: string) => Promise<Relation | null>;
  report: (publicId: string, name: string) => void;
  openPlayer: (publicId: string) => void;
}): void {
  const own = publicId === 'me';
  let tab = first;
  let profile: PlayerProfile | null = null;
  const modal = openGameModal({ id: 'dtl-player-profile', title: own ? 'HỒ SƠ CỦA BẠN' : 'HỒ SƠ NGƯỜI CHƠI', width: 860, height: 700 });
  modal.body.innerHTML = `<div class="pf-tabs"></div><div class="pf-page">${stateLine('loading', 'Đang mở hồ sơ…')}</div>`;
  const tabs = modal.body.querySelector<HTMLElement>('.pf-tabs')!;
  const page = modal.body.querySelector<HTMLElement>('.pf-page')!;

  const load = async () => {
    const res = await social.profile(publicId);
    if (!modal.isOpen()) return;
    if (!res.ok) {
      page.innerHTML = stateLine('error', res.error, true);
      return;
    }
    profile = res.profile;
    paint();
  };

  const paint = () => {
    if (!profile) return;
    tabs.innerHTML = gameTabs([{ id: 'profile', label: 'Hồ sơ' }, { id: 'titles', label: 'Danh hiệu' }, ...(own ? [{ id: 'history', label: 'Lịch sử trận' }] : [])], tab);
    paintFoot(profile);
    if (tab === 'profile') paintProfile(profile);
    else if (tab === 'titles') paintTitles(profile);
    else void paintHistory();
  };

  const paintFoot = (p: PlayerProfile) => {
    const b = (label: string, what: string, tone?: 'green' | 'red' | 'gold') => gameButton({ label, tone, attrs: `data-do="${what}"` });
    const byRelation: Record<Relation, string> = {
      self: b('Sửa hồ sơ', 'edit', 'gold'), none: b('Kết bạn', 'add', 'green'), sent: b('Thu hồi lời mời', 'cancel'), received: b('Đồng ý kết bạn', 'accept', 'green'),
      friend: b('Xóa bạn', 'remove'), blocked: b('Bỏ chặn', 'unblock'),
    };
    // The lists of titles and matches need the height on small screens
    modal.foot.hidden = tab !== 'profile';
    modal.foot.innerHTML = byRelation[p.relation] + (p.relation === 'self' ? '' : (p.relation === 'blocked' ? '' : b('Chặn', 'block')) + b('Báo cáo', 'report', 'red'));
  };

  const paintProfile = (p: PlayerProfile) => {
    const rate = p.matches ? `${Math.round((p.wins / p.matches) * 100)}%` : '—';
    const stat = (label: string, value: string) => `<div><strong>${value}</strong><span>${label}</span></div>`;
    const shown = p.achievements.filter((a) => a.unlockedAt);
    page.innerHTML = `
      <section class="pf-head">${playerAvatar(p.profileAvatar, p.frame)}
        <div><h2>${escapeHtml(p.displayName)}${renderInlineBadgeHtml(p.badge, 'sm')}</h2>${p.title ? `<em>${p.titleId ? icon(achievementIcon(p.titleId)) : ''}${escapeHtml(p.title)}</em>` : '<em class="none">Chưa chọn danh hiệu</em>'}
        <small>ID: ${escapeHtml(p.publicId)} · Vào làng ${when(p.joinedAt).split(' · ')[1]}</small></div></section>
      <section class="pf-stats">${stat('Số trận', String(p.matches))}${stat('Thắng', String(p.wins))}${stat('Tỷ lệ thắng', rate)}${stat('MVP', String(p.mvps))}
        ${stat('Thời gian chơi', p.matches ? minutes(p.playMs) : '—')}<div><strong>${p.favouriteRole ? roleIcon(p.favouriteRole) + roleName(p.favouriteRole) : '—'}</strong><span>Vai hay chơi</span></div></section>
      <p class="k-note">Chỉ tính ván trực tuyến đã kết thúc. Ván luyện với bot không được tính.</p>
      <h2>Danh hiệu đã mở</h2>
      ${shown.length ? `<div class="pf-badges">${shown.map((a) => {
        const rule = ACHIEVEMENTS.find((x) => x.id === a.id)!;
        return `<span title="${rule.rule}">${icon(achievementIcon(a.id))}${rule.name}</span>`;
      }).join('')}</div>` : '<p class="k-note">Chưa có danh hiệu nào.</p>'}`;
  };

  const paintTitles = (p: PlayerProfile) => {
    page.innerHTML = `<div class="pf-titles">${ACHIEVEMENTS.map((rule) => {
      const a = p.achievements.find((x) => x.id === rule.id)!;
      const using = p.titleId === rule.id;
      return `<article class="${a.unlockedAt ? 'got' : 'closed'} ${using ? 'using' : ''}">
        <span class="pf-medal">${icon(achievementIcon(rule.id))}${a.unlockedAt ? '' : icon('lock', 'pf-lock')}</span>
        <div><b>${rule.name}</b><p>${rule.rule}</p>${progressBar(a.progress, rule.goal, rule.name)}
        <small>${a.progress}/${rule.goal}${a.unlockedAt ? ` · Mở khóa ${when(a.unlockedAt).split(' · ')[1]}` : ''}</small></div>
        ${own && a.unlockedAt ? gameButton({ label: using ? 'Đang dùng' : 'Dùng', tone: using ? 'gold' : 'green', small: true, pressed: using, attrs: `data-title="${rule.id}"` }) : ''}</article>`;
    }).join('')}</div>`;
  };

  // --- History ----------------------------------------------------------------------------

  let items: MatchItem[] = [];
  let next: string | null = '';

  const matchRow = (m: MatchItem) => `
    <button type="button" class="k-row pf-match ${m.won ? 'won' : 'lost'}" data-match="${escapeHtml(m.id)}">
      ${icon(m.won ? 'victory' : 'defeat')}
      <span class="k-tag"><b>${m.won ? 'Chiến thắng' : 'Thất bại'}${m.isMvp ? ` ${icon('mvp')} MVP` : ''}</b><small>${when(m.endedAt)} · ${escapeHtml(m.mode || 'Cổ điển')} · ${m.playerCount} người</small></span>
      <span class="pf-played">${roleIcon(m.role)}<span><b>${roleName(m.role)}</b><small>${m.isAlive ? 'Sống sót' : 'Bị loại'} · ${m.score} điểm</small></span></span>
      <span class="pf-time">${icon('time')}${minutes(m.endedAt - m.startedAt)}</span></button>`;

  const paintHistory = async (more = false) => {
    if (!more) {
      items = [];
      next = '';
      page.innerHTML = stateLine('loading', 'Đang giở lại sổ làng…');
    }
    const res = await social.matches(next ?? '');
    if (!modal.isOpen() || tab !== 'history') return;
    if (!res.ok) {
      if (more) deps.toast(res.error);
      else page.innerHTML = stateLine('error', res.error, true);
      return;
    }
    items.push(...res.items);
    next = res.next;
    page.innerHTML = items.length
      ? `<div class="pf-matches">${items.map(matchRow).join('')}</div>${next ? `<div class="pf-more">${gameButton({ label: 'Xem thêm', attrs: 'data-more' })}</div>` : ''}`
      : stateLine('empty', 'Chưa có ván trực tuyến nào. Vào phòng cùng bạn bè để ghi trang đầu tiên.');
  };

  const showMatch = async (id: string) => {
    page.innerHTML = stateLine('loading', 'Đang mở ván đấu…');
    const res = await social.match(id);
    if (!modal.isOpen() || tab !== 'history') return;
    if (!res.ok) {
      page.innerHTML = stateLine('error', res.error, true);
      return;
    }
    page.innerHTML = matchPage(res.match);
  };

  const matchPage = (m: MatchDetail) => `
    <div class="pf-back">${gameButton({ label: '‹ Danh sách', small: true, attrs: 'data-back' })}</div>
    <section class="pf-result ${m.winner}">${icon(m.players.find((p) => p.isMe)?.won ? 'victory' : 'defeat')}
      <div><h2>${WINNER_TEXT[m.winner]}</h2><p>${escapeHtml(m.reason)}</p>
      <small>${escapeHtml(m.roomName)} · ${when(m.startedAt)} · ${minutes(m.endedAt - m.startedAt)} · ${m.nights} đêm${m.mvpName ? ` · MVP: ${escapeHtml(m.mvpName)}` : ''}</small></div></section>
    <h2>Người chơi và vai</h2>
    ${m.players.map((p) => `<div class="k-row pf-player ${p.isMe ? 'me' : ''}">
      ${p.publicId && !p.isMe ? `<button type="button" class="soc-face" data-player="${p.publicId}" aria-label="Xem hồ sơ">${playerAvatar(p.profileAvatar)}</button>` : playerAvatar(p.profileAvatar)}
      <div class="k-tag"><b>${escapeHtml(p.name)}${p.isMe ? ' (Bạn)' : ''}</b><small>${p.highlights.map(escapeHtml).join(' · ') || '—'}</small></div>
      <span class="pf-played">${roleIcon(p.role)}<span><b>${roleName(p.role)}</b><small>${p.isAlive ? 'Sống sót' : 'Bị loại'}${p.wasChief ? ' · Trưởng Làng' : ''}</small></span></span>
      <span class="pf-score">${p.isMvp ? icon('mvp') : p.won ? icon('victory') : ''}${p.score} đ</span></div>`).join('')}
    <h2>Diễn biến</h2><ol class="pf-log">${m.log.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ol>`;

  modal.el.addEventListener('click', (e) => {
    const el = e.target as Element;
    const hit = (name: string) => el.closest<HTMLElement>(`[data-${name}]`);
    const nextTab = hit('tab')?.dataset.tab as ProfileTab | undefined;
    if (nextTab) {
      tab = nextTab;
      paint();
      modal.body.scrollTop = 0;
    } else if (hit('retry')) void (profile ? paint() : load());
    else if (hit('match')) void showMatch(hit('match')!.dataset.match!);
    else if (hit('back')) void paintHistory();
    else if (hit('more')) {
      (hit('more') as HTMLButtonElement).disabled = true;
      void paintHistory(true);
    } else if (hit('player')) deps.openPlayer(hit('player')!.dataset.player!);
    else if (hit('title')) {
      const id = hit('title')!.dataset.title as AchievementId;
      const pick = profile?.titleId === id ? null : id;
      void social.setTitle(pick).then((res) => {
        if (!res.ok || !profile) return deps.toast(res.ok ? '' : res.error);
        profile = { ...profile, titleId: pick, title: res.title };
        paint();
        deps.toast(pick ? 'Đã đổi danh hiệu.' : 'Đã cất danh hiệu.');
      });
    } else if (hit('do') && profile) {
      const what = hit('do')!.dataset.do!;
      if (what === 'edit') {
        modal.close();
        deps.editProfile();
      } else if (what === 'report') deps.report(profile.publicId, profile.displayName);
      else {
        const button = hit('do') as HTMLButtonElement;
        if ((what === 'remove' || what === 'block') && button.dataset.sure === undefined) {
          button.dataset.sure = '';
          button.classList.add('red');
          button.textContent = what === 'remove' ? 'Bấm lần nữa để xóa' : 'Bấm lần nữa để chặn';
          return;
        }
        button.disabled = true;
        void deps.friend(what as FriendAction, profile.publicId).then((relation) => {
          if (profile && relation) profile = { ...profile, relation };
          if (profile && modal.isOpen()) paintFoot(profile);
        });
      }
    }
  });
  void load();
}

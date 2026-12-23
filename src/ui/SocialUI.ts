import './social.css';
import type { DtlRoomSummary, DtlUserProfile } from '@/auth/dtlAuthClient';
import { exposeForDev } from '@/dev/devMode';
import { FriendAction, LiveStatus, PlayerCard, Relation, RoomInvite, SocialLink, SocialMessage, social } from '@/social/api';
import { REPORT_REASONS, ReportReason, achievementById } from '../../shared/achievements.mjs';
import { ProfileTab, openProfilePanel } from './ProfilePanel';
import { GameModal, achievementIcon, gameButton, gameTabs, icon, openGameModal, playerAvatar, playerNameTag, showNote, stateLine } from './kit/kit';

export interface SocialUI {
  /** The signed-in account changed; null signs out. */
  setUser: (user: DtlUserProfile | null) => void;
  openFriends: () => void;
  /** `me`, or somebody's public id. */
  openProfile: (publicId?: string, tab?: ProfileTab) => void;
  openReport: (publicId: string, name: string) => void;
  /** Tells when an execution or a closing scene is on; good news waits for its end. */
  setBusyCheck: (busy: () => boolean) => void;
  /** Friend requests waiting for an answer. */
  onCount: (cb: (n: number) => void) => void;
}

export const STATUS_TEXT: Record<LiveStatus, string> = {
  online: 'Trực tuyến', room: 'Trong phòng chờ', playing: 'Đang chơi', offline: 'Ngoại tuyến',
};
const DONE_TEXT: Record<FriendAction, string> = {
  add: 'Đã gửi lời mời kết bạn.', accept: 'Hai bạn đã là bạn bè.', decline: 'Đã từ chối lời mời.', cancel: 'Đã thu hồi lời mời.',
  remove: 'Đã xóa khỏi danh sách bạn bè.', block: 'Đã chặn người chơi này.', unblock: 'Đã bỏ chặn.',
};

type Tab = 'friends' | 'received' | 'sent' | 'search';

/** Friends, invitations, profiles and reports, in the lobby and beside a running match alike. */
export function mountSocialUI(deps: {
  toast: (text: string) => void;
  /** The room this player sits in now. */
  getRoom: () => DtlRoomSummary | null;
  enterRoom: (room: DtlRoomSummary) => void;
  /** Around an accepted invite: the old room says goodbye while the new one opens. */
  setMoving: (moving: boolean) => void;
  editProfile: () => void;
}): SocialUI {
  let user: DtlUserProfile | null = null;
  let count = 0;
  let friendsModal: GameModal | null = null;
  let tab: Tab = 'friends';
  let refreshList: (() => void) | null = null;
  let isBusy = () => false;
  const counters = new Set<(n: number) => void>();
  const inviteNotes = new Map<string, { close: () => void }>();

  const setCount = (n: number) => {
    count = Math.max(0, n);
    counters.forEach((cb) => cb(count));
  };

  // --- Invitations ----------------------------------------------------------------------

  const answerInvite = async (invite: RoomInvite, accept: boolean) => {
    if (accept && deps.getRoom()?.matchActive) {
      deps.toast('Bạn đang chơi dở một ván. Hãy vào phòng mới sau khi ván kết thúc.');
      if (invite.msLeft > 0) showInvite(invite);
      return;
    }
    if (accept) deps.setMoving(true);
    const res = await social.answerInvite(invite.id, accept);
    if (accept) {
      if (res.ok && res.room) deps.enterRoom(res.room);
      else if (!res.ok) deps.toast(res.error);
      deps.setMoving(false);
    }
  };

  const showInvite = (invite: RoomInvite) => {
    inviteNotes.get(invite.id)?.close();
    const until = Date.now() + invite.msLeft;
    const answer = (accept: boolean) => {
      inviteNotes.delete(invite.id);
      void answerInvite({ ...invite, msLeft: until - Date.now() }, accept);
    };
    inviteNotes.set(invite.id, showNote({
      icon: 'mail', title: 'Mời vào phòng', ms: invite.msLeft,
      text: `${invite.from.displayName} mời bạn vào “${invite.roomName}” (${invite.playerCount}/${invite.maxPlayers} người).`,
      actions: [{ label: 'Vào phòng', tone: 'green', run: () => answer(true) }, { label: 'Từ chối', run: () => answer(false) }],
    }));
  };

  const showAchievements = (ids: Extract<SocialMessage, { t: 'achievements' }>['ids']) => {
    if (ids.length && isBusy()) {
      const owner = user?.userId;
      window.setTimeout(() => { if (user?.userId === owner) showAchievements(ids); }, 500);
      return;
    }
    for (const id of ids) {
      const rule = achievementById(id);
      if (!rule) continue;
      showNote({
        icon: achievementIcon(id), title: 'Mở khóa danh hiệu!', text: `${rule.name}: ${rule.rule}.`, ms: 9000,
        actions: [{ label: 'Xem danh hiệu', tone: 'gold', run: () => openProfile('me', 'titles') }],
      });
    }
    if (ids.length) void social.achievementsSeen();
  };

  const link = new SocialLink((m) => {
    switch (m.t) {
      case 'hello':
        setCount(m.requests);
        m.invites.forEach(showInvite);
        showAchievements(m.achievements);
        break;
      case 'request':
        setCount(count + 1);
        showNote({
          icon: 'add', title: 'Lời mời kết bạn', text: `${m.from.displayName} muốn kết bạn với bạn.`, ms: 12_000,
          actions: [
            { label: 'Đồng ý', tone: 'green', run: () => void act('accept', m.from.publicId) },
            { label: 'Xem', run: () => openFriends('received') },
          ],
        });
        break;
      case 'accepted':
        showNote({ icon: 'friends', title: 'Bạn mới', text: `${m.from.displayName} đã đồng ý kết bạn.` });
        break;
      case 'declined':
        deps.toast(`${m.from.displayName} chưa vào phòng được lúc này.`);
        break;
      case 'invite':
        showInvite(m.invite);
        break;
      case 'inviteGone':
        inviteNotes.get(m.id)?.close();
        inviteNotes.delete(m.id);
        break;
      case 'achievements':
        showAchievements(m.ids);
        break;
      default:
    }
    if (m.t !== 'achievements' && m.t !== 'hello') refreshList?.();
  });
  exposeForDev('__SOCIAL__', link);

  const act = async (what: FriendAction, publicId: string): Promise<Relation | null> => {
    const res = await social.friend(what, publicId);
    deps.toast(res.ok ? (what === 'add' && res.relation === 'friend' ? DONE_TEXT.accept : DONE_TEXT[what]) : res.error);
    const list = await social.friends();
    if (list.ok) setCount(list.received.length);
    refreshList?.();
    return res.ok ? res.relation : null;
  };

  // --- Friends panel ------------------------------------------------------------------------

  const openFriends = (first: Tab = 'friends') => {
    if (!user) return;
    tab = first;
    let query = '';
    let found: Array<PlayerCard & { relation: Relation }> | null = null;
    let run = 0;
    const invited = new Set<string>();
    const modal = openGameModal({ id: 'dtl-friends', title: 'BẠN BÈ', width: 780, onClose: () => { window.clearInterval(timer); refreshList = null; friendsModal = null; } });
    friendsModal = modal;
    modal.body.innerHTML = `<div class="soc-head"></div>
      <form class="soc-search" hidden><input class="k-input" maxlength="40" placeholder="Tên hoặc ID, ví dụ DTL-100001" aria-label="Tên hoặc ID người chơi" />
        <button type="submit" class="k-btn gold">Tìm</button></form>
      <div class="soc-list" aria-live="polite">${stateLine('loading', 'Đang mở sổ bạn bè…')}</div>`;
    const head = modal.body.querySelector<HTMLElement>('.soc-head')!;
    const form = modal.body.querySelector<HTMLFormElement>('.soc-search')!;
    const input = form.querySelector('input')!;
    const list = modal.body.querySelector<HTMLElement>('.soc-list')!;

    const row = (p: PlayerCard, line: string, actions: string) => `<div class="k-row" data-id="${p.publicId}">
      <button type="button" class="soc-face" data-do="profile" aria-label="Xem hồ sơ">${playerAvatar(p.profileAvatar, p.frame)}</button>
      ${playerNameTag(p.displayName, p.title, line, p.badge)}<div class="k-acts">${actions}</div></div>`;
    const btn = (label: string, what: string, tone?: 'green' | 'red' | 'gold', disabled = false) => gameButton({ label, tone, small: true, disabled, attrs: `data-do="${what}"` });
    const relationButtons = (r: Relation) => ({
      none: btn('Kết bạn', 'add', 'green'), sent: btn('Thu hồi', 'cancel'), received: btn('Đồng ý', 'accept', 'green') + btn('Từ chối', 'decline'),
      friend: btn('Xem hồ sơ', 'profile'), blocked: btn('Bỏ chặn', 'unblock'), self: '',
    })[r];

    const paint = async () => {
      const mine = ++run;
      const res = await social.friends();
      if (mine !== run || !modal.isOpen()) return;
      if (!res.ok) {
        list.innerHTML = stateLine('error', res.error, true);
        return;
      }
      setCount(res.received.length);
      head.innerHTML = gameTabs([
        { id: 'friends', label: `Bạn bè (${res.friends.length})` }, { id: 'received', label: 'Lời mời đến', count: res.received.length },
        { id: 'sent', label: 'Đã gửi' }, { id: 'search', label: 'Tìm người chơi' },
      ], tab);
      form.hidden = tab !== 'search';
      let html: string;
      if (tab === 'friends') {
        const room = deps.getRoom();
        const canInvite = (s: LiveStatus) => room && !room.matchActive && (s === 'online' || s === 'room');
        html = res.friends.map((f) => row(f, `<span class="k-live ${f.status}">${STATUS_TEXT[f.status]}</span>`,
          (canInvite(f.status) ? btn(invited.has(f.publicId) ? 'Đã mời' : 'Mời vào phòng', 'invite', 'gold', invited.has(f.publicId)) : '')
          + btn('Hồ sơ', 'profile') + btn('Xóa', 'remove'))).join('')
          || stateLine('empty', 'Chưa có bạn nào. Mở “Tìm người chơi” để kết bạn bằng tên hoặc ID.');
        if (res.blocked.length) html += `<h2>Đã chặn</h2>${res.blocked.map((b) => row(b, b.publicId, btn('Bỏ chặn', 'unblock'))).join('')}`;
      } else if (tab === 'received') {
        html = res.received.map((p) => row(p, p.publicId, relationButtons('received') + btn('Chặn', 'block'))).join('') || stateLine('empty', 'Không có lời mời nào.');
      } else if (tab === 'sent') {
        html = res.sent.map((p) => row(p, p.publicId, relationButtons('sent'))).join('') || stateLine('empty', 'Bạn chưa gửi lời mời nào.');
      } else {
        html = !found
          ? stateLine('empty', `Nhập tên hoặc ID để tìm. ID của bạn: ${user?.publicId ?? ''}`)
          : found.map((p) => row(p, p.publicId, relationButtons(p.relation))).join('') || stateLine('empty', 'Không tìm thấy người chơi nào.');
      }
      // Asking again before removing somebody stays on screen through a refresh
      if (list.innerHTML !== html && !list.querySelector('[data-sure]')) list.innerHTML = html;
    };
    const search = async () => {
      query = input.value.trim();
      if (!query) return;
      list.innerHTML = stateLine('loading', 'Đang tìm…');
      const res = await social.search(query);
      if (!modal.isOpen()) return;
      if (res.ok) found = res.results;
      else deps.toast(res.error);
      void paint();
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void search();
    });
    modal.body.addEventListener('click', (e) => {
      const el = e.target as Element;
      const nextTab = el.closest<HTMLElement>('[data-tab]')?.dataset.tab as Tab | undefined;
      if (nextTab) {
        tab = nextTab;
        list.innerHTML = stateLine('loading', 'Đang tải…');
        void paint();
        if (tab === 'search') window.setTimeout(() => input.focus(), 60);
        return;
      }
      if (el.closest('[data-retry]')) return void paint();
      const button = el.closest<HTMLButtonElement>('[data-do]');
      const id = el.closest<HTMLElement>('[data-id]')?.dataset.id;
      if (!button || !id) return;
      const what = button.dataset.do!;
      if (what === 'profile') return openProfile(id);
      if (what === 'invite') {
        const room = deps.getRoom();
        if (!room) return;
        button.disabled = true;
        void social.invite(room.code, id).then((res) => {
          deps.toast(res.ok ? 'Đã gửi lời mời vào phòng.' : res.error);
          if (res.ok) {
            invited.add(id);
            window.setTimeout(() => invited.delete(id), 120_000);
          }
          void paint();
        });
        return;
      }
      if ((what === 'remove' || what === 'block') && button.dataset.sure === undefined) {
        button.dataset.sure = '';
        button.classList.add('red');
        button.textContent = what === 'remove' ? 'Xóa thật?' : 'Chặn thật?';
        window.setTimeout(() => {
          if (!button.isConnected) return;
          delete button.dataset.sure;
          void paint();
        }, 4000);
        return;
      }
      delete button.dataset.sure;
      button.disabled = true;
      void act(what as FriendAction, id).then((relation) => {
        const hit = found?.find((p) => p.publicId === id);
        if (hit && relation) hit.relation = relation;
        void paint();
      });
    });
    refreshList = () => void paint();
    // Nobody announces that a friend joined a room or began to play: look again while this is open
    const timer = window.setInterval(() => {
      if (!document.hidden && tab === 'friends') void paint();
    }, 10_000);
    void paint();
  };

  // --- Profile and report ---------------------------------------------------------------------

  const openProfile = (publicId = 'me', first: ProfileTab = 'profile') => {
    if (!user) return;
    openProfilePanel(publicId === user.publicId ? 'me' : publicId, first, {
      toast: deps.toast,
      editProfile: deps.editProfile,
      friend: act,
      report: openReport,
      openPlayer: (id) => openProfile(id),
    });
  };

  const openReport = (publicId: string, name: string) => {
    const modal = openGameModal({ id: 'dtl-report', title: 'BÁO CÁO', width: 520, height: 560 });
    modal.body.innerHTML = `<div class="soc-report">${icon('report')}<p>Báo cáo <b></b> với quản trị viên. Người này không biết ai đã báo cáo.</p></div>
      <fieldset class="soc-reasons"><legend>Lý do</legend>${Object.entries(REPORT_REASONS).map(([id, label]) =>
        `<label><input type="radio" name="reason" value="${id}" /> ${label}</label>`).join('')}</fieldset>
      <label class="soc-note">Kể thêm (không bắt buộc)<textarea class="k-input" maxlength="300"></textarea></label><p class="k-note" role="status"></p>`;
    modal.body.querySelector('b')!.textContent = name;
    modal.foot.hidden = false;
    modal.foot.innerHTML = gameButton({ label: 'Hủy', attrs: 'data-close' }) + gameButton({ label: 'Gửi báo cáo', tone: 'red', attrs: 'data-send' });
    const send = modal.foot.querySelector<HTMLButtonElement>('[data-send]')!;
    const say = modal.body.querySelector<HTMLElement>('.k-note')!;
    send.addEventListener('click', () => {
      const reason = modal.body.querySelector<HTMLInputElement>('input:checked')?.value as ReportReason | undefined;
      say.className = 'k-note err';
      if (!reason) {
        say.textContent = 'Hãy chọn một lý do.';
        return;
      }
      send.disabled = true;
      void social.report(publicId, reason, modal.body.querySelector('textarea')!.value).then((res) => {
        if (res.ok) {
          modal.close();
          deps.toast('Đã gửi báo cáo. Cảm ơn bạn đã giữ làng sạch đẹp.');
          return;
        }
        send.disabled = false;
        say.textContent = res.error;
      });
    });
  };

  return {
    setUser: (next) => {
      const same = next?.userId === user?.userId;
      user = next;
      if (same) return;
      link.stop();
      friendsModal?.close();
      inviteNotes.forEach((n) => n.close());
      inviteNotes.clear();
      setCount(0);
      if (next) link.start();
    },
    openFriends: () => openFriends(),
    openProfile,
    openReport,
    setBusyCheck: (busy) => { isBusy = busy; },
    onCount: (cb) => {
      counters.add(cb);
      cb(count);
    },
  };
}

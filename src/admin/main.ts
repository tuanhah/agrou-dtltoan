/** The /admin page. Every right is checked by server/adminApi.mjs; this file only draws. */

type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Builds elements from text, never from HTML: names and messages come from players. */
function h(tag: string, props: Props = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value as EventListener);
    else if (key === 'value') (el as HTMLInputElement).value = String(value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  el.append(...children.filter((c): c is Node | string => Boolean(c)));
  return el;
}

const num = (n: number) => n.toLocaleString('vi-VN');
const vnd = (n: number) => `${num(n)} đ`;
const when = (t: number | null) => (t ? new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const signed = (n: number) => `${n > 0 ? '+' : ''}${num(n)}`;

const root = document.getElementById('admin')!;
let me: { publicId: string; displayName: string } | null = null;

async function call(method: string, path: string, body?: unknown): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`/api/admin/${path}`, {
      method,
      ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error('Không kết nối được máy chủ.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && me) {
    me = null;
    document.querySelectorAll('dialog').forEach((d) => d.remove());
    drawLogin('Phiên đã hết hạn, hãy đăng nhập lại.');
  }
  if (!res.ok) throw new Error(data.error ?? 'Có lỗi xảy ra, hãy thử lại.');
  return data;
}

function toast(message: string, bad = false): void {
  document.querySelector('.toast')?.remove();
  // A popover stays above an open dialog
  const el = h('div', { class: `toast${bad ? ' bad' : ''}`, role: 'status', popover: 'manual' }, message);
  document.body.append(el);
  el.showPopover();
  setTimeout(() => el.remove(), 4000);
}

const field = (label: string, input: HTMLElement, hint?: string) =>
  h('label', { class: 'field' }, h('span', {}, label), input, hint && h('small', {}, hint));
const check = (name: string, label: string, on: boolean) =>
  h('label', { class: 'check' }, h('input', { type: 'checkbox', name, checked: on }), label);
const badge = (text: string, tone = '') => h('span', { class: `badge ${tone}` }, text);

/** A form in a dialog. `send` gets the fields; an error stays in the dialog with what was typed. */
function ask(title: string, fields: Child[], action: string, send: (f: FormData) => Promise<void>, danger = false): void {
  const error = h('p', { class: 'error', role: 'alert' });
  const ok = h('button', { type: 'submit', class: danger ? 'danger' : 'primary' }, action) as HTMLButtonElement;
  const dialog = h('dialog', {}, h('form', {
    onsubmit: async (ev: Event) => {
      ev.preventDefault();
      if (ok.disabled) return;
      ok.disabled = true;
      error.textContent = '';
      try {
        await send(new FormData(ev.target as HTMLFormElement));
        dialog.close();
      } catch (err) {
        error.textContent = (err as Error).message;
        ok.disabled = false;
      }
    },
  }, h('h2', {}, title), ...fields, error,
  h('div', { class: 'actions' }, h('button', { type: 'button', onclick: () => dialog.close() }, 'Huỷ'), ok))) as HTMLDialogElement;
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

function table(heads: string[], rows: HTMLElement[], empty: string): HTMLElement {
  if (!rows.length) return h('p', { class: 'empty' }, empty);
  // Keep mobile labels in sync with each table's Vietnamese column headings.
  for (const tr of rows) {
    Array.from(tr.children).forEach((cell, i) => {
      if (heads[i]) cell.setAttribute('data-label', heads[i]);
    });
  }
  return h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, ...heads.map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, ...rows)));
}
const row = (...cells: Child[]) => h('tr', {}, ...cells.map((c) => h('td', {}, c)));

function pager(data: { page: number; pages: number; total: number }, go: (page: number) => void): HTMLElement {
  return h('div', { class: 'pager' }, h('span', {}, `${num(data.total)} mục · trang ${data.page}/${data.pages}`),
    h('button', { type: 'button', disabled: data.page <= 1, onclick: () => go(data.page - 1) }, 'Trước'),
    h('button', { type: 'button', disabled: data.page >= data.pages, onclick: () => go(data.page + 1) }, 'Sau'));
}

function select(name: string, value: string, options: [string, string][], onchange?: () => void): HTMLSelectElement {
  return h('select', { name, onchange }, ...options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))) as HTMLSelectElement;
}

/** Search box and filter above a list; `load` runs again for every change. */
function listPage(title: string, tools: { search?: string; filters?: HTMLSelectElement[]; extra?: HTMLElement },
  load: (query: URLSearchParams) => Promise<Child[]>): HTMLElement & { reload: () => void } {
  const out = h('div', { 'aria-live': 'polite' });
  const search = tools.search ? (h('input', { type: 'search', placeholder: tools.search, 'aria-label': tools.search }) as HTMLInputElement) : null;
  let page = 1;
  let turn = 0;
  let timer = 0;
  const run = async () => {
    const mine = ++turn;
    const query = new URLSearchParams({ page: String(page) });
    if (search?.value) query.set('q', search.value);
    for (const f of tools.filters ?? []) if (f.value) query.set(f.name, f.value);
    try {
      const parts = await load(query);
      // A slow answer must not replace a newer one
      if (mine === turn) out.replaceChildren(...parts.filter((c): c is Node | string => Boolean(c)));
    } catch (err) {
      if (mine === turn) out.replaceChildren(h('p', { class: 'error' }, (err as Error).message));
    }
  };
  const again = () => {
    page = 1;
    void run();
  };
  search?.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(again, 250);
  });
  tools.filters?.forEach((f) => f.addEventListener('change', again));
  const el = h('section', {}, h('div', { class: 'bar' }, h('h1', {}, title), search, ...(tools.filters ?? []), tools.extra), out);
  el.addEventListener('page', (ev) => {
    page = (ev as CustomEvent<number>).detail;
    void run();
  });
  void run();
  return Object.assign(el, { reload: () => void run() });
}
const goPage = (el: () => HTMLElement) => (page: number) => el().dispatchEvent(new CustomEvent('page', { detail: page }));

// --- Overview ----------------------------------------------------------------------

function overview(): HTMLElement {
  return listPage('Tổng quan', { extra: h('button', { type: 'button', onclick: () => open('overview') }, 'Làm mới') }, async () => {
    const s = (await call('GET', 'stats')).stats;
    const tile = (label: string, value: string, note = '', to = '', art = to) =>
      h(to ? 'button' : 'div', { class: 'tile', ...(to && { type: 'button', onclick: () => open(to) }) },
        emblem(art), h('span', {}, label), h('strong', {}, value), note && h('small', {}, note));
    return [
      h('div', { class: 'tiles' },
        tile('Người chơi', num(s.players), `${num(s.newToday)} mới hôm nay · ${num(s.banned)} bị khoá`, 'players'),
        tile('Đang trong phòng', num(s.online), `${num(s.rooms)} phòng · ${num(s.matches)} trận đang chơi`, 'rooms'),
        tile('Nạp tháng này', vnd(s.revenueMonth), `Hôm nay ${vnd(s.revenueToday)} · tổng ${vnd(s.revenueTotal)}`, 'orders'),
        tile('Đơn chờ duyệt', num(s.waitingOrders), '', 'orders', 'waiting'),
        tile('Xu người chơi đang giữ', num(s.coins), '', '', 'balance'),
        tile('Thông báo đang hiện', num(s.announcements), '', 'notices')),
      !s.paymentConfigured && h('p', { class: 'note' },
        'Cổng thanh toán chưa được cấu hình, nên người chơi chưa tự tạo đơn nạp được. Khi nhận chuyển khoản, hãy vào Người chơi, chọn tài khoản rồi bấm "Ghi nhận nạp tiền".'),
    ];
  });
}

// --- Notices -----------------------------------------------------------------------

const LEVELS: [string, string][] = [['info', 'Tin tức'], ['event', 'Sự kiện'], ['maintenance', 'Bảo trì']];
const levelName = (v: string) => LEVELS.find(([k]) => k === v)?.[1] ?? v;
/** `datetime-local` speaks local time without a zone. */
const toInput = (t: number | null) => (t ? new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const fromInput = (v: FormDataEntryValue | null) => (v ? new Date(String(v)).getTime() : null);

function noticeState(a: any): HTMLElement {
  const now = Date.now();
  if (!a.active) return badge('Đang tắt');
  if (a.startsAt && a.startsAt > now) return badge('Đã hẹn giờ', 'gold');
  if (a.endsAt && a.endsAt <= now) return badge('Đã hết hạn');
  return badge('Đang hiện', 'green');
}

function editNotice(a: any | null, done: () => void): void {
  const body = h('textarea', { name: 'body', rows: 5, maxlength: 2000, required: true }) as HTMLTextAreaElement;
  body.value = a?.body ?? '';
  ask(a ? 'Sửa thông báo' : 'Thông báo mới', [
    field('Tiêu đề', h('input', { name: 'title', required: true, minlength: 3, maxlength: 80, value: a?.title ?? '' })),
    field('Nội dung', body, 'Xuống dòng được giữ nguyên.'),
    field('Loại', select('level', a?.level ?? 'info', LEVELS), 'Thông báo Bảo trì còn hiện một dòng ngắn cho người đang trong phòng.'),
    h('div', { class: 'pair' },
      field('Hiện từ', h('input', { type: 'datetime-local', name: 'startsAt', value: toInput(a?.startsAt ?? null) }), 'Để trống: hiện ngay'),
      field('Đến', h('input', { type: 'datetime-local', name: 'endsAt', value: toInput(a?.endsAt ?? null) }), 'Để trống: không hết hạn')),
    check('active', 'Bật thông báo', a?.active ?? true),
    check('pinned', 'Ghim lên đầu', a?.pinned ?? false),
  ], a ? 'Lưu' : 'Đăng', async (f) => {
    const data = {
      title: f.get('title'), body: f.get('body'), level: f.get('level'), active: f.has('active'), pinned: f.has('pinned'),
      startsAt: fromInput(f.get('startsAt')), endsAt: fromInput(f.get('endsAt')),
    };
    await (a ? call('PATCH', `announcements/${a.id}`, data) : call('POST', 'announcements', data));
    toast(a ? 'Đã lưu thông báo.' : 'Đã đăng thông báo.');
    done();
  });
}

function notices(): HTMLElement {
  const page = listPage('Thông báo', {
    extra: h('button', { type: 'button', class: 'primary', onclick: () => editNotice(null, page.reload) }, 'Thông báo mới'),
  }, async () => {
    const { items } = await call('GET', 'announcements');
    if (!items.length) return [h('p', { class: 'empty' }, 'Chưa có thông báo nào.')];
    return items.map((a: any) => h('article', { class: 'notice' },
      h('header', {}, noticeState(a), badge(levelName(a.level)), a.pinned && badge('Ghim', 'gold'), h('time', {}, when(a.startsAt ?? a.createdAt), a.endsAt ? ` → ${when(a.endsAt)}` : '')),
      h('h2', {}, a.title), h('p', {}, a.body),
      h('div', { class: 'actions' },
        h('button', { type: 'button', onclick: () => editNotice(a, page.reload) }, 'Sửa'),
        h('button', { type: 'button', onclick: () => call('PATCH', `announcements/${a.id}`, { active: !a.active }).then(page.reload, (e) => toast(e.message, true)) }, a.active ? 'Tắt' : 'Bật'),
        h('button', {
          type: 'button', class: 'danger', onclick: () => ask('Xoá thông báo?', [h('p', {}, a.title)], 'Xoá', async () => {
            await call('DELETE', `announcements/${a.id}`);
            page.reload();
          }, true),
        }, 'Xoá'))));
  });
  return page;
}

// --- Players -----------------------------------------------------------------------

const TX: Record<string, string> = {
  topup: 'Nạp tiền',
  shop_purchase: 'Mua cửa hàng',
  admin_adjust: 'Admin điều chỉnh',
  voucher: 'Quà voucher',
  match_reward: 'Thưởng trận đấu',
};
const PACKS: [string, string][] = [['100:10000', '100 xu · 10.000 đ'], ['550:50000', '550 xu · 50.000 đ'], ['1200:100000', '1.200 xu · 100.000 đ'], ['', 'Tự nhập']];
const reasonField = () => field('Lý do', h('input', { name: 'reason', required: true, minlength: 3, maxlength: 200 }), 'Được lưu vào nhật ký.');

function portrait(p: any): HTMLElement {
  const src = p.profileAvatar.type === 'upload' ? p.profileAvatar.url : `/assets/dtl-title-v3/${p.profileAvatar.id}.png`;
  return h('img', { class: 'portrait', src, alt: '' });
}

function askTopup(p: any, done: (balance?: number) => void): void {
  const coins = h('input', { type: 'number', name: 'coins', min: 1, max: 10_000_000, required: true, value: 100 }) as HTMLInputElement;
  const money = h('input', { type: 'number', name: 'amountVnd', min: 1000, step: 1, required: true, value: 10000 }) as HTMLInputElement;
  const pack = select('pack', PACKS[0][0], PACKS, () => {
    if (pack.value) [coins.value, money.value] = pack.value.split(':');
  });
  ask(`Ghi nhận nạp tiền cho ${p.displayName}`, [
    h('p', { class: 'note' }, 'Chỉ bấm sau khi đã thấy tiền trong tài khoản ngân hàng của bạn.'),
    field('Gói', pack), h('div', { class: 'pair' }, field('Số xu', coins), field('Số tiền (đ)', money)),
    field('Mã giao dịch ngân hàng', h('input', { name: 'reference', required: true, minlength: 4, maxlength: 64, autocomplete: 'off' }), 'Mỗi mã chỉ dùng được một lần, để không cộng trùng.'),
  ], 'Cộng xu', async (f) => {
    const r = await call('POST', `players/${p.publicId}/topup`, { coins: Number(f.get('coins')), amountVnd: Number(f.get('amountVnd')), reference: f.get('reference') });
    toast(`Đã cộng xu. Số dư mới: ${num(r.balance)}.`);
    done();
  });
}

function copyButton(value: string): HTMLElement {
  return h('button', { type: 'button', onclick: async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast('Đã sao chép mã.');
    } catch {
      toast('Hãy chọn mã và sao chép thủ công.', true);
    }
  } }, 'Sao chép mã');
}

async function showPlayer(id: string, changed: () => void): Promise<void> {
  const box = h('div', {});
  const dialog = h('dialog', { class: 'wide', 'aria-label': 'Người chơi' }, box) as HTMLDialogElement;
  const draw = async () => {
    const p = (await call('GET', `players/${id}`)).player;
    const after = () => {
      changed();
      void draw().catch((e) => toast(e.message, true));
    };
    const post = async (action: string, body: unknown, message: string) => {
      const r = await call('POST', `players/${id}/${action}`, body);
      toast(message);
      after();
      return r;
    };
    const button = (label: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: cls, onclick }, label);
    box.replaceChildren(
      h('div', { class: 'who' }, portrait(p), h('div', {}, h('h2', {}, p.displayName), h('p', {}, `${p.publicId} · ${p.email}`)),
        h('button', { type: 'button', class: 'close', onclick: () => dialog.close() }, 'Đóng')),
      p.ban ? h('p', { class: 'error' }, `Bị khoá ${p.ban.until ? `đến ${when(p.ban.until)}` : 'vĩnh viễn'}. Lý do: ${p.ban.reason}`) : '',
      h('dl', {}, ...[['Số dư', `${num(p.coins)} xu`], ['Đã nạp', vnd(p.paidVnd)], ['Ngày tạo', when(p.createdAt)], ['Đang ở phòng', p.room ?? 'Không'], ['Vật phẩm', String(p.owned.length)]]
        .flatMap(([k, v]) => [h('div', {}, h('dt', {}, k), h('dd', {}, v))])),
      p.deleted ? h('div', {},
        h('p', {class: 'error'}, `Đã xóa lúc ${when(p.deleted.at)}. Lý do: ${p.deleted.reason}`),
        button('Khôi phục tài khoản', () => ask('Khôi phục tài khoản?', [
          h('p', {}, `Mở lại hồ sơ ${p.displayName} (${id}). Lệnh khóa còn hạn vẫn có hiệu lực.`),
        ], 'Khôi phục', async () => void (await post('restore', {}, 'Đã khôi phục tài khoản.'))), 'primary')
      ) : h('div', { class: 'actions left' },
        button('Ghi nhận nạp tiền', () => askTopup(p, after), 'primary'),
        button('Cộng/trừ xu', () => {
          // One per form, so sending it twice cannot pay twice
          const requestId = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
          ask(`Cộng/trừ xu của ${p.displayName}`, [
            field('Số xu', h('input', { type: 'number', name: 'amount', required: true, step: 1 }), `Số âm để trừ. Hiện có ${num(p.coins)} xu. Không tính vào doanh thu.`), reasonField(),
          ], 'Áp dụng', async (f) => void (await post('coins', { amount: Number(f.get('amount')), reason: f.get('reason'), requestId }, 'Đã cập nhật số dư.')));
        }),
        button('Đổi tên', () => ask('Đổi tên hiển thị', [field('Tên mới', h('input', { name: 'displayName', required: true, minlength: 2, maxlength: 24, value: p.displayName }))], 'Lưu',
          async (f) => void (await post('rename', { displayName: f.get('displayName') }, 'Đã đổi tên.')))),
        p.profileAvatar.type === 'upload' && button('Gỡ ảnh đại diện', () => ask('Gỡ ảnh đại diện?', [h('p', {}, 'Ảnh đã tải lên bị xoá và đổi về ảnh mặc định.')], 'Gỡ ảnh',
          async () => void (await post('reset-avatar', {}, 'Đã gỡ ảnh.')), true)),
        !p.isAdmin && !p.ban && button('Tạo mã khôi phục', () => ask('Tạo mã đặt lại mật khẩu?', [
          h('p', {}, `Xác minh chủ tài khoản ${p.email} trước khi gửi mã. Mã mới thay thế mã cũ. Mật khẩu hiện tại vẫn dùng được cho đến khi người chơi tự đặt lại.`),
        ], 'Tạo mã', async () => {
          const r = await post('reset-password', {}, 'Đã tạo mã khôi phục.');
          ask('Mã khôi phục', [
            h('p', {}, `Gửi riêng cho ${p.displayName}. Mã hiện một lần, dùng trước ${when(r.expiresAt)}.`),
            h('p', { class: 'secret' }, r.code), copyButton(r.code),
            h('p', { class: 'note' }, 'Người chơi chọn Quên mật khẩu ở trang đăng nhập rồi nhập email, mã và mật khẩu mới.'),
          ], 'Đã ghi lại', async () => {});
        })),
        p.recoveryUntil && button('Hủy mã khôi phục', () => void post('cancel-reset', {}, 'Đã hủy mã.').catch(e => toast(e.message, true))),
        !p.isAdmin && button('Xóa tài khoản', () => ask('Xóa tài khoản ' + p.displayName + '?', [
          h('p', {class: 'note'}, 'Người chơi bị đăng xuất và ẩn khỏi tìm kiếm. Số dư, vật phẩm và giao dịch được giữ lại. Có thể khôi phục trong danh sách Đã xóa.'),
          field('Nhập ID để xác nhận · ' + id, h('input', {name: 'confirmId', required: true, autocomplete: 'off'})), reasonField(),
        ], 'Xác nhận xóa', async f => void (await post('delete', {confirmId: f.get('confirmId'), reason: f.get('reason')}, 'Đã xóa tài khoản.')), true), 'danger'),
        p.isAdmin ? badge('Quản trị viên', 'gold') : p.ban
          ? button('Mở khoá', () => void post('unban', {}, 'Đã mở khoá.').catch((e) => toast(e.message, true)))
          : button('Khoá tài khoản', () => ask(`Khoá ${p.displayName}?`, [
            field('Thời hạn', select('days', '1', [['1', '1 ngày'], ['3', '3 ngày'], ['7', '7 ngày'], ['30', '30 ngày'], ['0', 'Vĩnh viễn']])), reasonField(),
            h('p', { class: 'note' }, 'Người chơi bị đăng xuất, rời phòng ngay và sẽ thấy lý do này khi đăng nhập.'),
          ], 'Khoá', async (f) => void (await post('ban', { days: Number(f.get('days')), reason: f.get('reason') }, 'Đã khoá tài khoản.')), true), 'danger')),
      h('h3', {}, '50 giao dịch gần nhất'),
      table(['Thời gian', 'Loại', 'Xu', 'Số tiền', 'Ghi chú'], p.ledger.map((t: any) =>
        row(when(t.createdAt), TX[t.type] ?? t.type, signed(t.coins), t.amountVnd ? vnd(t.amountVnd) : '—', t.itemName ? t.itemName + ' · ' + t.note : t.note ?? t.providerTxId ?? t.orderId)), 'Chưa có giao dịch.'));
  };
  try {
    await draw();
  } catch (err) {
    return toast((err as Error).message, true);
  }
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

function players(): HTMLElement {
  const page = listPage('Người chơi', {
    search: 'Tìm tên, ID hoặc email',
    filters: [select('filter', '', [['', 'Chưa xóa'], ['banned', 'Đang bị khoá'], ['deleted', 'Đã xóa']]), select('sort', '', [['', 'Mới nhất'], ['coins', 'Nhiều xu nhất']])],
  }, async (query) => {
    const data = await call('GET', `players?${query}`);
    return [table(['Người chơi', 'ID', 'Email', 'Xu', 'Ngày tạo', 'Trạng thái'], data.items.map((p: any) => row(
      h('button', { type: 'button', class: 'link', onclick: () => void showPlayer(p.publicId, page.reload) }, portrait(p), p.displayName),
      p.publicId, p.email, num(p.coins), when(p.createdAt),
      p.deleted ? badge('Đã xóa', 'red') : p.ban ? badge('Bị khoá', 'red') : p.room ? badge(`Trong ${p.room}`, 'green') : p.isAdmin ? badge('Quản trị viên', 'gold') : '—')), 'Không tìm thấy người chơi.'),
    pager(data, goPage(() => page))];
  });
  return page;
}

// --- Vouchers ---------------------------------------------------------------------

function vouchers(): HTMLElement {
  let catalog: [string, string][] = [];
  const create = h('button', {type: 'button', class: 'primary', disabled: true, onclick: () => {
    const reward = select('reward', '', [['', 'Xu trong game'], ...catalog]);
    const coins = h('input', {type: 'number', min: 1, max: 10000000, required: true, name: 'coins'}) as HTMLInputElement;
    const amount = field('Số xu mỗi lượt', coins);
    reward.addEventListener('change', () => { amount.hidden = coins.disabled = Boolean(reward.value); });
    const code = h('input', {name: 'code', required: true, minlength: 4, maxlength: 32, autocomplete: 'off'}) as HTMLInputElement;
    const random = h('button', {type: 'button', onclick: () => {
      const bytes = crypto.getRandomValues(new Uint8Array(8));
      code.value = 'DTL-' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    }}, 'Tạo ngẫu nhiên');
    ask('Tạo voucher', [
      field('Mã voucher', code, '4–32 ký tự, dùng chữ A–Z, số, dấu - hoặc _. Không phân biệt chữ hoa và thường.'),
      random, field('Phần thưởng', reward), amount,
      field('Tổng số lượt', h('input', {type: 'number', min: 1, max: 1000000, required: true, value: 1, name: 'limit'}), 'Mỗi tài khoản nhận một lần. Đặt 1 cho mã tặng riêng.'),
      field('Hạn sử dụng', h('input', {type: 'datetime-local', name: 'endsAt'}), 'Theo giờ máy của bạn. Bỏ trống để không giới hạn thời gian.'),
    ], 'Phát hành', async (f) => {
      const r = await call('POST', 'vouchers', {
        code: f.get('code'), limit: Number(f.get('limit')), endsAt: fromInput(f.get('endsAt')),
        ...(f.get('reward') ? {itemId: f.get('reward')} : {coins: Number(f.get('coins'))}),
      });
      toast('Đã phát hành ' + r.voucher.code);
      open('vouchers');
    });
  }}, 'Tạo voucher') as HTMLButtonElement;
  const states: Record<string, string> = {active: 'Đang mở', paused: 'Tạm dừng', expired: 'Hết hạn', full: 'Hết lượt'};
  const page = listPage('Voucher', {search: 'Tìm mã voucher', extra: create}, async query => {
    const data = await call('GET', `vouchers?${query}`);
    catalog = data.catalog.map((i: {id: string; name: string}) => [i.id, i.name]);
    create.disabled = false;
    return [table(['Mã', 'Quà mỗi lượt', 'Đã dùng', 'Hạn dùng', 'Trạng thái', 'Thao tác'], data.items.map((v: any) => row(
      h('strong', {class:'voucher-code'}, v.code), v.reward, num(v.used) + ' / ' + num(v.limit),
      v.endsAt ? when(v.endsAt) : 'Không giới hạn', badge(states[v.state], v.state === 'active' ? 'green' : ''),
      h('div', { class: 'actions left' }, copyButton(v.code),
        v.used < v.limit && (!v.endsAt || v.endsAt > Date.now()) && h('button', { type:'button', onclick: async () => {
          try {
            await call('PATCH', 'vouchers/' + v.code, {active: !v.active});
            page.reload();
          } catch (err) { toast((err as Error).message, true); }
        }}, v.active ? 'Tạm dừng' : 'Mở lại'))
    )), 'Chưa có voucher phù hợp.'), pager(data, goPage(() => page))];
  });
  return page;
}

// --- Orders ------------------------------------------------------------------------

const STATUS: Record<string, [string, string]> = {
  pending: ['Chờ thanh toán', 'gold'], manual_review: ['Cần kiểm tra', 'red'], paid: ['Đã cộng xu', 'green'],
  expired: ['Hết hạn', ''], cancelled: ['Đã huỷ', ''], failed: ['Thất bại', ''],
};

function orders(): HTMLElement {
  const page = listPage('Nạp tiền', {
    search: 'Tìm mã đơn, mã giao dịch, tên hoặc ID',
    filters: [select('status', '', [['', 'Tất cả'], ['waiting', 'Chờ duyệt'], ['paid', 'Đã cộng xu'], ['expired', 'Hết hạn'], ['cancelled', 'Đã huỷ']])],
  }, async (query) => {
    const data = await call('GET', `orders?${query}`);
    return [table(['Mã đơn', 'Người chơi', 'Số tiền', 'Xu', 'Thời gian', 'Trạng thái', ''], data.items.map((o: any) => {
      const [label, tone] = STATUS[o.status] ?? [o.status, ''];
      const open = ['pending', 'manual_review', 'expired'].includes(o.status);
      return row(h('span', {}, o.orderId, o.providerTxId && h('small', {}, `Mã GD ${o.providerTxId}`)),
        o.player ? h('button', { type: 'button', class: 'link', onclick: () => void showPlayer(o.player.publicId, page.reload) }, o.player.displayName) : '—',
        vnd(o.amountVnd), num(o.coins), when(o.createdAt), badge(label, tone),
        open && h('div', { class: 'actions' },
          h('button', {
            type: 'button', class: 'primary', onclick: () => ask(`Duyệt đơn ${o.orderId}`, [
              h('p', { class: 'note' }, `Chỉ duyệt khi ngân hàng đã nhận đủ ${vnd(o.amountVnd)}. ${o.player?.displayName ?? ''} sẽ được cộng ${num(o.coins)} xu.`),
              field('Mã giao dịch ngân hàng', h('input', { name: 'reference', required: true, minlength: 4, maxlength: 64, autocomplete: 'off' })),
            ], 'Duyệt và cộng xu', async (f) => {
              await call('POST', `orders/${o.orderId}/approve`, { reference: f.get('reference') });
              toast('Đã duyệt đơn.');
              page.reload();
            }),
          }, 'Duyệt'),
          h('button', {
            type: 'button', onclick: () => ask(`Từ chối đơn ${o.orderId}?`, [reasonField()], 'Từ chối', async (f) => {
              await call('POST', `orders/${o.orderId}/reject`, { reason: f.get('reason') });
              page.reload();
            }, true),
          }, 'Từ chối')));
    }), 'Chưa có đơn nạp nào.'), pager(data, goPage(() => page))];
  });
  return page;
}

// --- Rooms and log -----------------------------------------------------------------

function rooms(): HTMLElement {
  const page = listPage('Phòng chơi', { extra: h('button', { type: 'button', onclick: () => page.reload() }, 'Làm mới') }, async () => {
    const { items } = await call('GET', 'rooms');
    return [table(['Mã', 'Tên phòng', 'Người chơi', 'Trạng thái', 'Tạo lúc', ''], items.map((r: any) => row(
      r.code, h('span', {}, r.name, r.isPrivate && h('small', {}, 'Riêng tư')),
      h('span', {}, `${r.players.length}/${r.maxPlayers}`, h('small', {}, r.players.map((p: any) => p.displayName).join(', '))),
      r.matchActive ? badge('Đang chơi', 'green') : badge('Sảnh chờ'), when(r.createdAt),
      h('button', {
        type: 'button', class: 'danger', onclick: () => ask(`Đóng phòng ${r.code}?`, [h('p', {}, `${r.players.length} người sẽ bị đưa về sảnh${r.matchActive ? ' và trận đang chơi sẽ mất' : ''}.`)], 'Đóng phòng', async () => {
          await call('POST', `rooms/${r.code}/close`, {});
          page.reload();
        }, true),
      }, 'Đóng'))), 'Không có phòng nào.')];
  });
  return page;
}

const ACTIONS: Record<string, string> = {
  login: 'Đăng nhập', topup: 'Ghi nhận nạp tiền', order_reject: 'Từ chối đơn', coins: 'Cộng/trừ xu', rename: 'Đổi tên', reset_avatar: 'Gỡ ảnh đại diện',
  delete: 'Xóa tài khoản', restore: 'Khôi phục tài khoản', 'reset-password': 'Cấp mã khôi phục', 'cancel-reset': 'Hủy mã khôi phục',
  recovered: 'Người chơi đặt lại mật khẩu', voucher_create: 'Tạo voucher', voucher_toggle: 'Đổi trạng thái voucher',
  reset_password: 'Cấp lại mật khẩu', ban: 'Khoá tài khoản', unban: 'Mở khoá', notice_new: 'Đăng thông báo', notice_edit: 'Sửa thông báo', notice_delete: 'Xoá thông báo', room_close: 'Đóng phòng', report_done: 'Xử lý báo cáo',
};

function reports(): HTMLElement {
  const page = listPage('Báo cáo', {}, async (query) => {
    const data = await call('GET', `reports?${query}`);
    const who = (p: any) => h('span', {}, p.displayName, h('small', {}, p.publicId));
    return [table(['Thời gian', 'Bị báo cáo', 'Lý do', 'Người báo cáo', 'Phòng', 'Trạng thái', ''], data.items.map((r: any) => row(
      when(r.at), who(r.target), h('span', {}, r.reason, r.note && h('small', {}, r.note)), who(r.reporter), r.room ?? '—',
      r.doneAt ? badge('Đã xử lý') : badge('Chờ xem', 'gold'),
      r.doneAt ? '' : h('button', {
        type: 'button', onclick: async () => {
          await call('POST', `reports/${r.id}/done`, {});
          page.reload();
        },
      }, 'Đã xử lý'))), 'Chưa có báo cáo nào.'), pager(data, goPage(() => page))];
  });
  return page;
}

function history(): HTMLElement {
  const page = listPage('Nhật ký', {}, async (query) => {
    const data = await call('GET', `log?${query}`);
    return [table(['Thời gian', 'Người thực hiện', 'Việc', 'Đối tượng', 'Chi tiết'],
      data.items.map((l: any) => row(when(l.at), l.actorName ?? l.adminName, ACTIONS[l.action] ?? l.action, l.target, l.detail || '—')), 'Chưa có gì.'), pager(data, goPage(() => page))];
  });
  return page;
}

// --- Frame -------------------------------------------------------------------------

const PAGES: Record<string, [string, () => HTMLElement]> = {
  overview: ['Tổng quan', overview], notices: ['Thông báo', notices], players: ['Người chơi', players],
  vouchers: ['Voucher', vouchers], orders: ['Nạp tiền', orders], rooms: ['Phòng chơi', rooms], reports: ['Báo cáo', reports], log: ['Nhật ký', history],
};

function open(name: string): void {
  if (location.hash.slice(1) === name) drawApp();
  else location.hash = name;
}

function emblem(name: string): HTMLElement {
  return h('i', { class: 'emblem', 'data-art': name, 'aria-hidden': 'true' });
}

function brand(): HTMLElement {
  return h('strong', { class: 'brand', 'aria-hidden': 'true' }, h('span', {}, 'DTL'));
}

function drawApp(): void {
  if (!me) return;
  const current = PAGES[location.hash.slice(1)] ? location.hash.slice(1) : 'overview';
  root.replaceChildren(h('div', { class: 'frame' },
    h('nav', { 'aria-label': 'Trang quản trị' }, brand(),
      ...Object.entries(PAGES).map(([key, [label]]) => h('a', { href: `#${key}`, 'aria-current': key === current ? 'page' : undefined }, emblem(key), label)),
      h('div', { class: 'me' },
        h('div', { class: 'identity' }, emblem('chief'), h('span', {}, me.displayName, h('small', {}, me.publicId))),
        h('button', {
          type: 'button', onclick: async () => {
            await call('POST', 'logout', {}).catch(() => {});
            me = null;
            drawLogin();
          },
        }, 'Đăng xuất'))),
    h('main', { 'data-page': current }, PAGES[current][1]())));
}

function drawLogin(message = ''): void {
  const error = h('p', { class: 'error', role: 'alert' }, message);
  const ok = h('button', { type: 'submit', class: 'primary' }, 'Đăng nhập') as HTMLButtonElement;
  root.replaceChildren(h('form', {
    class: 'login', onsubmit: async (ev: Event) => {
      ev.preventDefault();
      const f = new FormData(ev.target as HTMLFormElement);
      ok.disabled = true;
      try {
        me = (await call('POST', 'login', { email: f.get('email'), password: f.get('password') })).admin;
        drawApp();
      } catch (err) {
        error.textContent = (err as Error).message;
        ok.disabled = false;
      }
    },
  }, brand(), h('h1', {}, 'Quản trị DTL'),
  field('Email', h('input', { type: 'email', name: 'email', required: true, autocomplete: 'username' })),
  field('Mật khẩu', h('input', { type: 'password', name: 'password', required: true, autocomplete: 'current-password' })), error, ok));
}

window.addEventListener('hashchange', drawApp);
call('GET', 'me').then((r) => {
  me = r.admin;
  drawApp();
}, () => drawLogin());

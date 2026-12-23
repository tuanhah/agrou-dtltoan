import {
  DtlRoomSummary,
  DtlShopItem,
  DtlUserProfile,
  DtlWalletSummary,
  ProfileAvatarData,
  RoomSettingsInput,
  buyShopItem,
  createServerRoom,
  createTopupOrder,
  equipInventoryItem,
  fetchRoomsList,
  fetchShopCatalog,
  fetchWalletSummary,
  redeemVoucher,
  getDtlIconPath,
  joinServerRoom,
  updateAccountProfile,
  updateServerRoom,
  uploadProfileAvatar,
  validateAvatarFileClient,
  validateDisplayNameClient,
} from '@/auth/dtlAuthClient';
import { renderInlineBadgeHtml } from '@/auth/dtlBadges';
import { RoomSettingsMode, bindRoomSettings, roomSettingsHtml } from './RoomSettingsDialog';

export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c] ?? c));
}

export function formatNumberVi(n: number): string {
  return Number(n || 0).toLocaleString('vi-VN');
}

export function getPortraitSrc(avatar: ProfileAvatarData): string {
  if (avatar.type === 'upload') return avatar.url || '/assets/dtl-title-v3/male.png';
  return avatar.id === 'female' ? '/assets/dtl-title-v3/female.png' : '/assets/dtl-title-v3/male.png';
}

export function renderPortraitMarkup(
  avatar: ProfileAvatarData,
  opts?: { size?: 'small' | 'large' | 'normal'; frame?: string | null; id?: string }
): string {
  const cls = [
    'dtl-portrait',
    opts?.size && opts.size !== 'normal' ? opts.size : '',
    avatar.type === 'upload' ? 'is-uploaded' : '',
    opts?.frame ? `frame-${opts.frame}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const alt =
    avatar.type === 'upload'
      ? 'Ảnh đại diện cá nhân'
      : avatar.id === 'female'
        ? 'Nữ mặc định'
        : 'Nam mặc định';
  return `<span class="${cls}"${opts?.id ? ` id="${opts.id}"` : ''}><img src="${escapeHtml(getPortraitSrc(avatar))}" alt="${alt}" /></span>`;
}

export interface DtlLobbyModalsController {
  openProfile: (user: DtlUserProfile) => void;
  openVoucher: (user: DtlUserProfile) => void;
  openWallet: (user: DtlUserProfile) => Promise<void>;
  openInventory: (user: DtlUserProfile) => Promise<void>;
  openShop: (user: DtlUserProfile) => Promise<void>;
  openCreateRoom: (user: DtlUserProfile) => void;
  openRoomSettings: (room: DtlRoomSummary) => void;
  openFindRooms: (user: DtlUserProfile) => Promise<void>;
  openConfirmLeave: (onConfirm: () => void, warning?: string) => void;
  close: () => void;
  isOpen: () => boolean;
}

export function mountDtlLobbyModals(deps: {
  onUserUpdated: (user: DtlUserProfile) => void;
  onEnterGameRoom: (room?: DtlRoomSummary) => void;
  onRoomUpdated: (room: DtlRoomSummary) => void;
  isSoundOn: () => boolean;
  onToast: (message: string) => void;
}): DtlLobbyModalsController {
  const backdrop = document.createElement('div');
  backdrop.id = 'dtl-wood-modal-backdrop';
  backdrop.className = 'dtl-wood-modal-backdrop hidden';
  document.body.appendChild(backdrop);

  let previousFocus: HTMLElement | null = null;
  let openModalName: string | null = null;

  const close = () => {
    openModalName = null;
    backdrop.classList.add('hidden');
    backdrop.innerHTML = '';
    if (previousFocus && document.contains(previousFocus)) {
      previousFocus.focus();
    }
    previousFocus = null;
  };

  const openShell = (name: string, html: string) => {
    if (!previousFocus && document.activeElement instanceof HTMLElement) {
      previousFocus = document.activeElement;
    }
    openModalName = name;
    backdrop.classList.remove('hidden');
    backdrop.innerHTML = html;
    backdrop.querySelectorAll('[data-dtl-close]').forEach((el) => {
      el.addEventListener('click', close);
    });
  };

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) close();
  });
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && openModalName) close();
  });

  // =========================================================================
  // 1. EDIT PROFILE & AVATAR UPLOAD MODAL (reference/02_Edit_Profile.png)
  // =========================================================================
  const openProfile = (user: DtlUserProfile) => {
    let draftName = user.displayName;
    let draftAvatar: ProfileAvatarData = { ...user.profileAvatar };
    let uploading = false;
    let saving = false;
    const stats = user.stats ?? { matchesPlayed: 0, wins: 0, mvpCount: 0, totalScore: 0 };

    openShell(
      'profile',
      `
      <section class="dtl-wood-dialog" role="dialog" aria-modal="true" aria-labelledby="dtl-profile-title">
        <h1 class="dtl-dialog-title" id="dtl-profile-title">CHỈNH SỬA HỒ SƠ</h1>
        <button type="button" class="dtl-icon-btn dtl-dialog-close" data-dtl-close aria-label="Đóng">
          <img src="${getDtlIconPath('close')}" alt="" />
        </button>

        <form id="dtl-profile-form" novalidate>
          <div class="dtl-profile-grid">
            <section class="dtl-avatar-col">
              <h2>Ảnh đại diện</h2>
              <div id="dtl-preview-avatar-slot">${renderPortraitMarkup(draftAvatar, { size: 'large', frame: user.equip.frame })}</div>
              <button type="button" class="dtl-wood-btn gold" id="dtl-upload-trigger">TẢI ẢNH LÊN</button>
              <input id="dtl-avatar-file" type="file" accept="image/png,image/jpeg,image/webp" hidden />
              <button type="button" class="dtl-wood-btn green" id="dtl-choose-avatar-btn">CHỌN AVATAR</button>
            </section>

            <section class="dtl-profile-fields">
              <div class="dtl-profile-stats" id="dtl-profile-stats" aria-label="Thành tích đấu trường">
                <div class="dtl-stat-box"><span>Số trận</span><strong>${formatNumberVi(stats.matchesPlayed)}</strong></div>
                <div class="dtl-stat-box"><span>Chiến thắng</span><strong>${formatNumberVi(stats.wins)}</strong></div>
                <div class="dtl-stat-box is-mvp"><span>👑 MVP</span><strong>${formatNumberVi(stats.mvpCount)}</strong></div>
                <div class="dtl-stat-box"><span>Tổng điểm</span><strong>${formatNumberVi(stats.totalScore)}</strong></div>
              </div>
              <small class="dtl-stats-rule">Thưởng tự động: Thắng trận +5 xu · MVP +10 xu</small>

              <label for="dtl-player-id">ID người chơi</label>
              <div class="dtl-id-row">
                <input id="dtl-player-id" class="dtl-wood-input" value="${escapeHtml(user.publicId)}" readonly />
                <button type="button" class="dtl-icon-btn" id="dtl-copy-id" aria-label="Sao chép ID" title="Sao chép ID">
                  <img src="${getDtlIconPath('copy')}" alt="" />
                </button>
              </div>
              <small>ID cố định · Không thể thay đổi</small>

              <label for="dtl-profile-name">Tên hiển thị</label>
              <input id="dtl-profile-name" class="dtl-wood-input" maxlength="24" minlength="2" required value="${escapeHtml(user.displayName)}" autocomplete="off" />
              <small id="dtl-char-count">${Array.from(user.displayName).length} / 24</small>

              <label>Avatar trong game</label>
              <div class="dtl-avatar-picker" id="dtl-avatar-picker" role="group" aria-label="Chọn avatar đã sở hữu">
                ${(['male', 'female'] as const)
                  .map(
                    (av) => `
                  <button type="button" class="dtl-avatar-choice" data-pick-avatar="${av}" aria-pressed="${draftAvatar.type === 'game' && draftAvatar.id === av}">
                    ${renderPortraitMarkup({ type: 'game', id: av })}
                    <img class="dtl-avatar-check" src="${getDtlIconPath('check')}" alt="" aria-hidden="true" />
                    <span>${av === 'male' ? 'Nam mặc định' : 'Nữ mặc định'}</span>
                  </button>
                `
                  )
                  .join('')}
              </div>

              <p class="dtl-feedback" id="dtl-profile-feedback" role="status"></p>
            </section>
          </div>

          <div class="dtl-dialog-footer">
            <button type="button" class="dtl-wood-btn brown" data-dtl-close>HỦY</button>
            <button type="submit" class="dtl-wood-btn gold" id="dtl-profile-save">LƯU THAY ĐỔI</button>
          </div>
        </form>
      </section>
      `
    );

    const feedbackEl = backdrop.querySelector('#dtl-profile-feedback') as HTMLElement;
    const previewSlot = backdrop.querySelector('#dtl-preview-avatar-slot') as HTMLElement;
    const nameInput = backdrop.querySelector('#dtl-profile-name') as HTMLInputElement;
    const charCount = backdrop.querySelector('#dtl-char-count') as HTMLElement;
    const fileInput = backdrop.querySelector('#dtl-avatar-file') as HTMLInputElement;
    const saveBtn = backdrop.querySelector('#dtl-profile-save') as HTMLButtonElement;
    const uploadBtn = backdrop.querySelector('#dtl-upload-trigger') as HTMLButtonElement;

    const setFeedback = (msg: string, tone: 'info' | 'ok' | 'err' = 'info') => {
      feedbackEl.textContent = msg;
      feedbackEl.className = `dtl-feedback ${tone === 'info' ? '' : tone}`;
    };

    const syncPreview = () => {
      previewSlot.innerHTML = renderPortraitMarkup(draftAvatar, { size: 'large', frame: user.equip.frame });
      backdrop.querySelectorAll('[data-pick-avatar]').forEach((b) => {
        const av = b.getAttribute('data-pick-avatar');
        b.setAttribute('aria-pressed', String(draftAvatar.type === 'game' && draftAvatar.id === av));
      });
      charCount.textContent = `${Array.from(nameInput.value).length} / 24`;
    };

    nameInput.addEventListener('input', () => {
      draftName = nameInput.value;
      charCount.textContent = `${Array.from(draftName).length} / 24`;
    });

    backdrop.querySelector('#dtl-copy-id')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(user.publicId);
        setFeedback(`Đã sao chép ID ${user.publicId}.`, 'ok');
      } catch {
        const idInput = backdrop.querySelector('#dtl-player-id') as HTMLInputElement;
        idInput.focus();
        idInput.select();
        setFeedback('ID đã được chọn sẵn — nhấn Ctrl+C để sao chép.', 'info');
      }
    });

    backdrop.querySelector('#dtl-choose-avatar-btn')?.addEventListener('click', () => {
      const first = backdrop.querySelector('[data-pick-avatar]') as HTMLElement | null;
      first?.focus();
    });

    backdrop.querySelectorAll('[data-pick-avatar]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const av = btn.getAttribute('data-pick-avatar') as 'male' | 'female';
        draftAvatar = { type: 'game', id: av };
        syncPreview();
        setFeedback(`Đã chọn avatar ${av === 'male' ? 'Nam mặc định' : 'Nữ mặc định'}. Nhấn Lưu thay đổi.`, 'info');
      });
    });

    uploadBtn.addEventListener('click', () => {
      if (!uploading) fileInput.click();
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      const check = validateAvatarFileClient(file);
      if (!check.ok) {
        fileInput.value = '';
        setFeedback(check.error, 'err');
        return;
      }
      uploading = true;
      uploadBtn.disabled = true;
      saveBtn.disabled = true;
      setFeedback('Đang tải ảnh lên...', 'info');

      const res = await uploadProfileAvatar(file!);
      fileInput.value = '';
      uploading = false;
      uploadBtn.disabled = false;
      saveBtn.disabled = false;

      if (!res.ok || !res.avatar) {
        setFeedback(res.error ?? 'Không thể tải ảnh lên.', 'err');
        return;
      }
      draftAvatar = res.avatar;
      syncPreview();
      setFeedback('Ảnh đại diện đã xử lý xong. Nhấn "LƯU THAY ĐỔI" để áp dụng.', 'ok');
    });

    backdrop.querySelector('#dtl-profile-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (saving || uploading) return;
      const check = validateDisplayNameClient(nameInput.value);
      if (!check.ok) {
        setFeedback(check.error, 'err');
        return;
      }
      saving = true;
      saveBtn.disabled = true;
      setFeedback('Đang lưu hồ sơ...', 'info');

      const res = await updateAccountProfile({
        displayName: check.value,
        profileAvatar: draftAvatar,
      });
      saving = false;
      saveBtn.disabled = false;

      if (!res.ok || !res.user) {
        setFeedback(res.error ?? 'Lưu hồ sơ thất bại.', 'err');
        return;
      }
      deps.onUserUpdated(res.user);
      close();
      deps.onToast('Đã lưu thay đổi hồ sơ thành công.');
    });

    nameInput.focus();
  };

  // =========================================================================
  // 2. WALLET & TOP-UP MODAL (reference/03_Topup.png — ZERO FAKE PAYMENTS!)
  // =========================================================================
  const openVoucher = (user: DtlUserProfile) => {
    openShell('voucher', `
      <section class="dtl-wood-dialog compact dtl-voucher" role="dialog" aria-modal="true" aria-labelledby="dtl-voucher-title">
        <button type="button" class="dtl-icon-btn dtl-dialog-close" data-dtl-close aria-label="Đóng">
          <img src="${getDtlIconPath('close')}" alt="" />
        </button>
        <h1 class="dtl-dialog-title" id="dtl-voucher-title">VOUCHER</h1>
        <img class="dtl-voucher-art" src="/assets/dtl-title-v3/trophy.png" alt="" />
        <p>Quà dành cho <b>${escapeHtml(user.displayName)}</b></p>
        <small>${escapeHtml(user.publicId)} · <span id="dtl-voucher-balance">${formatNumberVi(user.coins)} xu</span></small>
        <form>
          <label for="dtl-voucher-code">Mã voucher</label>
          <input class="dtl-wood-input" id="dtl-voucher-code" required maxlength="32" minlength="4"
            placeholder="Nhập mã quà tặng" autocomplete="off" autocapitalize="characters" spellcheck="false" />
          <p class="dtl-feedback" role="status">Mỗi tài khoản nhận quà một lần cho mỗi mã.</p>
          <button type="submit" class="dtl-wood-btn gold">Nhận quà</button>
        </form>
      </section>`);
    const form = backdrop.querySelector('form')!;
    const input = form.querySelector('input')!;
    const button = form.querySelector('button')!;
    const feedback = form.querySelector<HTMLElement>('[role=status]')!;
    const balance = backdrop.querySelector<HTMLElement>('#dtl-voucher-balance')!;
    input.focus();
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (button.disabled) return;
      input.disabled = button.disabled = true;
      feedback.className = 'dtl-feedback';
      feedback.textContent = 'Đang kiểm tra mã…';
      const result = await redeemVoucher(input.value);
      input.disabled = button.disabled = false;
      if (!result.ok || result.data.user?.publicId !== user.publicId) {
        feedback.classList.add('err');
        feedback.textContent = result.error || 'Phiên đăng nhập đã thay đổi. Hãy tải lại trang.';
        input.select();
        return;
      }
      deps.onUserUpdated(result.data.user);
      const message = 'Đã nhận ' + result.data.reward + '!';
      if (!form.isConnected) return deps.onToast(message);
      feedback.classList.add('ok');
      feedback.textContent = message;
      balance.textContent = formatNumberVi(result.data.user.coins) + ' xu';
      input.value = '';
      input.focus();
    };
  };

  const openWallet = async (user: DtlUserProfile) => {
    openShell(
      'wallet',
      `
      <section class="dtl-wood-dialog" role="dialog" aria-modal="true" aria-labelledby="dtl-topup-title">
        <h1 class="dtl-dialog-title" id="dtl-topup-title">NẠP XU DTL</h1>
        <button type="button" class="dtl-icon-btn dtl-dialog-close" data-dtl-close aria-label="Đóng">
          <img src="${getDtlIconPath('close')}" alt="" />
        </button>
        <p class="dtl-feedback">Đang tải thông tin ví xu...</p>
      </section>
      `
    );

    const res = await fetchWalletSummary();
    if (openModalName !== 'wallet') return;

    if (!res.ok || !res.wallet) {
      openShell(
        'wallet',
        `
        <section class="dtl-wood-dialog compact" role="dialog" aria-modal="true" aria-labelledby="dtl-topup-title">
          <h1 class="dtl-dialog-title" id="dtl-topup-title">NẠP XU DTL</h1>
          <button type="button" class="dtl-icon-btn dtl-dialog-close" data-dtl-close aria-label="Đóng">
            <img src="${getDtlIconPath('close')}" alt="" />
          </button>
          <p class="dtl-feedback err">${escapeHtml(res.error ?? 'Không tải được dữ liệu ví.')}</p>
          <div class="dtl-dialog-footer">
            <button type="button" class="dtl-wood-btn green" id="dtl-wallet-retry">THỬ LẠI</button>
          </div>
        </section>
        `
      );
      backdrop.querySelector('#dtl-wallet-retry')?.addEventListener('click', () => void openWallet(user));
      return;
    }

    renderWalletView(user, res.wallet);
  };

  const renderWalletView = (user: DtlUserProfile, wallet: DtlWalletSummary) => {
    let selectedPkgId: 'small' | 'medium' | 'large' = 'medium';
    let submitting = false;

    const getPkg = () => wallet.packages.find((p) => p.id === selectedPkgId) ?? wallet.packages[0];

    openShell(
      'wallet',
      `
      <section class="dtl-wood-dialog" role="dialog" aria-modal="true" aria-labelledby="dtl-topup-title">
        <h1 class="dtl-dialog-title" id="dtl-topup-title">NẠP XU DTL</h1>
        <button type="button" class="dtl-icon-btn dtl-dialog-close" data-dtl-close aria-label="Đóng">
          <img src="${getDtlIconPath('close')}" alt="" />
        </button>

        <div class="dtl-balance-line">
          <span>Số dư hiện tại <span class="dtl-coin-icon" aria-hidden="true">✦</span> <b id="dtl-wallet-balance">${formatNumberVi(wallet.balance)} xu</b></span>
          <div style="display:flex;align-items:center;gap:8px;">
            <small>${wallet.providerConfigured ? `Cổng thanh toán: ${escapeHtml(wallet.providerName)}` : 'Cổng thanh toán thực chưa cấu hình'}</small>
            <button type="button" class="dtl-icon-btn sm" id="dtl-wallet-refresh" aria-label="Làm mới số dư" title="Làm mới số dư">
              <img src="${getDtlIconPath('refresh')}" alt="" />
            </button>
          </div>
        </div>

        <div class="dtl-packages" role="group" aria-label="Chọn gói nạp xu">
          ${wallet.packages
            .map(
              (pkg, idx) => `
            <button type="button" class="dtl-package ${pkg.id === selectedPkgId ? 'selected' : ''}" data-dtl-pkg="${pkg.id}" aria-pressed="${pkg.id === selectedPkgId}">
              <img class="dtl-pkg-check" src="${getDtlIconPath('check')}" alt="" aria-hidden="true" />
              <span class="dtl-coin-pile" aria-hidden="true">${'● '.repeat(idx + 3).trim()}</span>
              <strong>${formatNumberVi(pkg.coins)} xu</strong>
              <span>${formatNumberVi(pkg.priceVnd)} đ</span>
            </button>
          `
            )
            .join('')}
        </div>

        <div class="dtl-payment-row">
          <div>
            <label for="dtl-pay-method">Phương thức thanh toán</label>
            <select id="dtl-pay-method" class="dtl-wood-select">
              <option value="vietqr">${wallet.providerConfigured ? escapeHtml(wallet.providerName) : 'VietQR / Chuyển khoản (chưa kích hoạt)'}</option>
            </select>
          </div>
          <div class="dtl-summary">
            <span id="dtl-sel-coins">Đã chọn: ${formatNumberVi(getPkg().coins)} xu</span>
            <strong id="dtl-sel-price">Tổng thanh toán: ${formatNumberVi(getPkg().priceVnd)} đ</strong>
          </div>
        </div>

        ${
          !wallet.providerConfigured
            ? `
            <div class="dtl-provider-notice" role="status">
              <img src="${getDtlIconPath('info')}" alt="" aria-hidden="true" />
              <div>
                <strong>Cổng thanh toán thực chưa được cấu hình trên máy chủ.</strong>
                Hệ thống không tạo mã QR chuyển khoản giả và không cộng xu mô phỏng. Mã QR ủng hộ ở trang đầu tách biệt hoàn toàn với ví xu trong game.
              </div>
            </div>
          `
            : ''
        }

        <div class="dtl-tx-list" aria-label="Lịch sử giao dịch của bạn">
          ${
            wallet.transactions.length > 0
              ? wallet.transactions
                  .map((tx) => {
                    const label =
                      tx.type === 'match_reward'
                        ? tx.rewardKind === 'mvp'
                          ? '👑 Thưởng MVP trận đấu'
                          : '🏆 Thưởng thắng trận'
                        : {
                            topup: 'Nạp xu',
                            shop_purchase: 'Mua cửa hàng',
                            admin_adjust: 'Điều chỉnh',
                            voucher: 'Quà voucher',
                          }[tx.type] ?? 'Giao dịch';
                    return `
                <div class="dtl-tx-row">
                  <span>${label} · <code>${escapeHtml(tx.orderId)}</code></span>
                  <strong>${tx.itemName ? escapeHtml(tx.itemName) : (tx.coins >= 0 ? '+' : '') + formatNumberVi(tx.coins) + ' xu'} (${escapeHtml(tx.status)})</strong>
                </div>
              `;
                  })
                  .join('')
              : '<div class="dtl-tx-row"><span>Chưa có giao dịch ví nào.</span><small>Chơi game nhận +5 xu khi thắng · +10 xu khi đạt MVP</small></div>'
          }
        </div>

        <p class="dtl-feedback" id="dtl-topup-feedback" role="status"></p>

        <div class="dtl-dialog-footer">
          <span class="dtl-footer-note">Xu chỉ được cộng sau khi máy chủ xác thực giao dịch thành công từ cổng thanh toán.</span>
          <button type="button" class="dtl-wood-btn gold" id="dtl-continue-topup" ${!wallet.providerConfigured ? 'disabled' : ''}>
            TIẾP TỤC
          </button>
        </div>
      </section>
      `
    );

    const selCoinsEl = backdrop.querySelector('#dtl-sel-coins') as HTMLElement;
    const selPriceEl = backdrop.querySelector('#dtl-sel-price') as HTMLElement;
    const fbEl = backdrop.querySelector('#dtl-topup-feedback') as HTMLElement;
    const contBtn = backdrop.querySelector('#dtl-continue-topup') as HTMLButtonElement;

    backdrop.querySelector('#dtl-wallet-refresh')?.addEventListener('click', () => void openWallet(user));

    backdrop.querySelectorAll('[data-dtl-pkg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedPkgId = btn.getAttribute('data-dtl-pkg') as 'small' | 'medium' | 'large';
        const pkg = getPkg();
        backdrop.querySelectorAll('[data-dtl-pkg]').forEach((b) => {
          const on = b.getAttribute('data-dtl-pkg') === selectedPkgId;
          b.classList.toggle('selected', on);
          b.setAttribute('aria-pressed', String(on));
        });
        selCoinsEl.textContent = `Đã chọn: ${formatNumberVi(pkg.coins)} xu`;
        selPriceEl.textContent = `Tổng thanh toán: ${formatNumberVi(pkg.priceVnd)} đ`;
      });
    });

    contBtn.addEventListener('click', async () => {
      if (submitting || !wallet.providerConfigured) return;
      submitting = true;
      contBtn.disabled = true;
      fbEl.textContent = 'Đang tạo đơn hàng...';
      const idemKey = `topup_${selectedPkgId}_${Date.now()}`;
      const res = await createTopupOrder(selectedPkgId, idemKey);
      submitting = false;
      contBtn.disabled = !wallet.providerConfigured;
      if (!res.ok || !res.order) {
        fbEl.className = 'dtl-feedback err';
        fbEl.textContent = res.error ?? 'Không thể tạo đơn nạp xu.';
        return;
      }
      fbEl.className = 'dtl-feedback ok';
      fbEl.textContent = `Đã tạo đơn ${res.order.orderId} (${formatNumberVi(res.order.coins)} xu · ${formatNumberVi(res.order.amountVnd)} đ). Đang chờ xác nhận từ cổng thanh toán.`;
    });
  };

  // =========================================================================
  // 3. INVENTORY & IN-MATCH CHARACTER MODAL
  // =========================================================================
  const openInventory = async (user: DtlUserProfile) => {
    const catRes = await fetchShopCatalog();
    const ownedItems = catRes.catalog.filter((it) => user.owned.includes(it.id));

    openShell(
      'inventory',
      `
      <section class="dtl-wood-dialog" role="dialog" aria-modal="true" aria-labelledby="dtl-inv-title">
        <h1 class="dtl-dialog-title" id="dtl-inv-title">TỦ ĐỒ & NHÂN VẬT</h1>
        <button type="button" class="dtl-icon-btn dtl-dialog-close" data-dtl-close aria-label="Đóng">
          <img src="${getDtlIconPath('close')}" alt="" />
        </button>

        <div class="dtl-profile-fields" style="margin-bottom:18px;">
          <label>Nhân vật trong trận</label>
          <div class="dtl-avatar-picker" role="group" aria-label="Chọn nhân vật trong trận">
            ${(['male', 'female'] as const)
              .map(
                (ch) => `
              <button type="button" class="dtl-avatar-choice" data-inv-char="${ch}" aria-pressed="${user.character === ch}">
                ${renderPortraitMarkup({ type: 'game', id: ch })}
                <img class="dtl-avatar-check" src="${getDtlIconPath('check')}" alt="" aria-hidden="true" />
                <span>${ch === 'male' ? 'Nam mặc định' : 'Nữ mặc định'}</span>
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <label style="display:block;font-weight:700;margin-bottom:10px;">Vật phẩm trang trí đã sở hữu (${ownedItems.length})</label>
        <div class="dtl-card-grid">
          ${
            ownedItems.length > 0
              ? ownedItems
                  .map((it) => {
                    const equipped = user.equip[it.type] === it.id;
                    return `
                      <article class="dtl-shop-card">
                        <img src="/assets/dtl-title-v3/${escapeHtml(it.img)}" alt="${escapeHtml(it.name)}" />
                        <h3>${escapeHtml(it.name)}</h3>
                        <p>${escapeHtml(it.desc)}</p>
                        <button type="button" class="dtl-wood-btn ${equipped ? 'brown' : 'green'}" data-equip-type="${it.type}" data-equip-id="${equipped ? '' : it.id}">
                          ${equipped ? 'ĐANG DÙNG · GỠ' : 'TRANG BỊ'}
                        </button>
                      </article>
                    `;
                  })
                  .join('')
              : '<p class="dtl-feedback">Bạn chưa sở hữu vật phẩm trang trí nào.</p>'
          }
        </div>
        <p class="dtl-feedback" id="dtl-inv-feedback" role="status"></p>
      </section>
      `
    );

    const fb = backdrop.querySelector('#dtl-inv-feedback') as HTMLElement;

    backdrop.querySelectorAll('[data-inv-char]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ch = btn.getAttribute('data-inv-char') as 'male' | 'female';
        const res = await updateAccountProfile({ character: ch });
        if (!res.ok || !res.user) {
          fb.className = 'dtl-feedback err';
          fb.textContent = res.error ?? 'Đổi nhân vật thất bại.';
          return;
        }
        deps.onUserUpdated(res.user);
        deps.onToast(`Đã chọn nhân vật ${ch === 'male' ? 'Nam mặc định' : 'Nữ mặc định'}.`);
        void openInventory(res.user);
      });
    });

    backdrop.querySelectorAll('[data-equip-type]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const type = btn.getAttribute('data-equip-type') as 'badge' | 'frame';
        const rawId = btn.getAttribute('data-equip-id');
        const res = await equipInventoryItem(type, rawId ? rawId : null);
        if (!res.ok || !res.user) {
          fb.className = 'dtl-feedback err';
          fb.textContent = res.error ?? 'Không thể trang bị vật phẩm.';
          return;
        }
        deps.onUserUpdated(res.user);
        void openInventory(res.user);
      });
    });
  };

  // =========================================================================
  // 4. COSMETIC SHOP MODAL (Real server catalog & idempotent purchase)
  // =========================================================================
  const openShop = async (user: DtlUserProfile) => {
    const res = await fetchShopCatalog();
    const items: DtlShopItem[] = res.catalog;

    openShell(
      'shop',
      `
      <section class="dtl-wood-dialog" role="dialog" aria-modal="true" aria-labelledby="dtl-shop-title">
        <h1 class="dtl-dialog-title" id="dtl-shop-title">CỬA HÀNG DTL</h1>
        <button type="button" class="dtl-icon-btn dtl-dialog-close" data-dtl-close aria-label="Đóng">
          <img src="${getDtlIconPath('close')}" alt="" />
        </button>

        <div class="dtl-balance-line">
          <span>Số dư ví <span class="dtl-coin-icon" aria-hidden="true">✦</span> <b>${formatNumberVi(user.coins)} xu</b></span>
          <small>Chỉ vật phẩm trang trí hồ sơ · Không ảnh hưởng sức mạnh/vai trò</small>
        </div>

        <div class="dtl-card-grid">
          ${items
            .map((it) => {
              const isOwned = user.owned.includes(it.id);
              const canAfford = user.coins >= it.price;
              return `
                <article class="dtl-shop-card">
                  <img src="/assets/dtl-title-v3/${escapeHtml(it.img)}" alt="${escapeHtml(it.name)}" />
                  <h3>${escapeHtml(it.name)}</h3>
                  <p>${escapeHtml(it.desc)}</p>
                  <button type="button" class="dtl-wood-btn ${isOwned ? 'brown' : 'gold'}" data-buy-id="${it.id}" ${isOwned || !canAfford ? 'disabled' : ''}>
                    ${isOwned ? 'ĐÃ SỞ HỮU' : `${formatNumberVi(it.price)} XU`}
                  </button>
                </article>
              `;
            })
            .join('')}
        </div>
        <p class="dtl-feedback" id="dtl-shop-feedback" role="status"></p>
      </section>
      `
    );

    const fb = backdrop.querySelector('#dtl-shop-feedback') as HTMLElement;
    backdrop.querySelectorAll('[data-buy-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-buy-id')!;
        (btn as HTMLButtonElement).disabled = true;
        const buyRes = await buyShopItem(id, `buy_${id}_${Date.now()}`);
        if (!buyRes.ok || !buyRes.user) {
          fb.className = 'dtl-feedback err';
          fb.textContent = buyRes.error ?? 'Mua vật phẩm thất bại.';
          (btn as HTMLButtonElement).disabled = false;
          return;
        }
        deps.onUserUpdated(buyRes.user);
        deps.onToast('Đã mua vật phẩm và thêm vào Tủ đồ!');
        void openShop(buyRes.user);
      });
    });
  };

  // =========================================================================
  // 5. CREATE ROOM & FIND ROOMS MODALS (Real server rooms -> Live Phaser Village)
  // =========================================================================
  const openCreateRoom = (user: DtlUserProfile) => {
    showRoomSettings({ kind: 'create', name: `Làng của ${user.displayName}` }, async (input) => {
      const res = await createServerRoom({ ...input, micEnabled: true });
      if (!res.ok || !res.room) return res.error ?? 'Không thể tạo phòng.';
      close();
      deps.onToast(`Đã tạo phòng ${res.room.code} — đang vào làng...`);
      deps.onEnterGameRoom(res.room);
      return null;
    });
  };

  /** In-room settings: the host edits, everyone else (or anyone during a match) only reads. */
  const openRoomSettings = (room: DtlRoomSummary) => {
    showRoomSettings({ kind: 'edit', room }, async (input) => {
      const res = await updateServerRoom(room.code, input);
      if (!res.ok || !res.room) return res.error ?? 'Không thể lưu cài đặt phòng.';
      close();
      deps.onRoomUpdated(res.room);
      deps.onToast('Đã lưu cài đặt phòng. Thời gian mới áp dụng từ ván sau.');
      return null;
    });
  };

  const showRoomSettings = (
    mode: RoomSettingsMode,
    submit: (input: RoomSettingsInput) => Promise<string | null>
  ) => {
    openShell('room-settings', roomSettingsHtml(mode));
    bindRoomSettings(backdrop, mode, { submit, isSoundOn: deps.isSoundOn });
  };

  const openFindRooms = async (user: DtlUserProfile) => {
    const res = await fetchRoomsList();
    let rooms = res.rooms;

    const paint = (filterText = '') => {
      const q = filterText.trim().toLowerCase();
      const list = rooms.filter(
        (r) => !q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || r.hostName.toLowerCase().includes(q)
      );
      const listEl = backdrop.querySelector('#dtl-room-list') as HTMLElement | null;
      if (!listEl) return;
      listEl.innerHTML =
        list.length > 0
          ? list
              .map(
                (r) => `
              <div class="dtl-room-item">
                <div>
                  <strong>${escapeHtml(r.name)} (${escapeHtml(r.code)})</strong>
                  <small>Chủ phòng: ${escapeHtml(r.hostName)} · ${r.playerCount}/${r.maxPlayers} người · ${escapeHtml(r.mode)}${r.isPrivate ? ' · Riêng tư' : ''}</small>
                </div>
                <button type="button" class="dtl-wood-btn green" style="width:140px;min-height:44px;font-size:15px;" data-join-code="${escapeHtml(r.code)}" data-join-priv="${r.isPrivate}">VÀO PHÒNG</button>
              </div>
            `
              )
              .join('')
          : '<div class="dtl-room-item"><span>Chưa có phòng nào đang mở. Bạn có thể tạo phòng mới hoặc bấm Chơi nhanh để vào làng ngay.</span></div>';

      listEl.querySelectorAll('[data-join-code]').forEach((b) => {
        b.addEventListener('click', async () => {
          const code = b.getAttribute('data-join-code')!;
          const isPriv = b.getAttribute('data-join-priv') === 'true';
          const pw = isPriv ? window.prompt('Nhập mật khẩu phòng riêng tư:') ?? '' : '';
          const jRes = await joinServerRoom(code, pw);
          const fb = backdrop.querySelector('#dtl-rooms-fb') as HTMLElement;
          if (!jRes.ok || !jRes.room) {
            fb.className = 'dtl-feedback err';
            fb.textContent = jRes.error ?? 'Không thể vào phòng.';
            return;
          }
          close();
          deps.onEnterGameRoom(jRes.room);
        });
      });
    };

    openShell(
      'find-rooms',
      `
      <section class="dtl-wood-dialog" role="dialog" aria-modal="true" aria-labelledby="dtl-fr-title">
        <h1 class="dtl-dialog-title" id="dtl-fr-title">TÌM PHÒNG CHƠI</h1>
        <button type="button" class="dtl-icon-btn dtl-dialog-close" data-dtl-close aria-label="Đóng">
          <img src="${getDtlIconPath('close')}" alt="" />
        </button>

        <div class="dtl-search-bar">
          <input id="dtl-room-search" class="dtl-wood-input" placeholder="Tìm theo tên phòng, mã phòng hoặc chủ phòng..." />
          <button type="button" class="dtl-icon-btn" id="dtl-room-search-btn" aria-label="Tìm kiếm">
            <img src="${getDtlIconPath('search')}" alt="" />
          </button>
          <button type="button" class="dtl-icon-btn" id="dtl-room-refresh-btn" aria-label="Làm mới danh sách phòng">
            <img src="${getDtlIconPath('refresh')}" alt="" />
          </button>
        </div>

        <div class="dtl-room-list" id="dtl-room-list"></div>
        <p class="dtl-feedback" id="dtl-rooms-fb" role="status"></p>

        <div class="dtl-dialog-footer">
          <button type="button" class="dtl-wood-btn brown" data-dtl-close>ĐÓNG</button>
          <button type="button" class="dtl-wood-btn gold" id="dtl-rooms-create-shortcut">TẠO PHÒNG MỚI</button>
        </div>
      </section>
      `
    );

    paint('');
    const searchInput = backdrop.querySelector('#dtl-room-search') as HTMLInputElement;
    searchInput.addEventListener('input', () => paint(searchInput.value));
    backdrop.querySelector('#dtl-room-search-btn')?.addEventListener('click', () => paint(searchInput.value));
    backdrop.querySelector('#dtl-room-refresh-btn')?.addEventListener('click', async () => {
      const fresh = await fetchRoomsList();
      rooms = fresh.rooms;
      paint(searchInput.value);
      deps.onToast('Đã làm mới danh sách phòng.');
    });
    backdrop.querySelector('#dtl-rooms-create-shortcut')?.addEventListener('click', () => openCreateRoom(user));
  };

  // =========================================================================
  // 7. SAFE LEAVE MATCH CONFIRMATION MODAL
  // =========================================================================
  const openConfirmLeave = (onConfirm: () => void, warning = 'Bạn có chắc muốn rời ngôi làng hiện tại để quay về Sảnh chính DTL?') => {
    openShell(
      'confirm-leave',
      `
      <section class="dtl-wood-dialog compact" role="dialog" aria-modal="true" aria-labelledby="dtl-leave-title">
        <h1 class="dtl-dialog-title" id="dtl-leave-title">RỜI PHÒNG CHƠI?</h1>
        <button type="button" class="dtl-icon-btn dtl-dialog-close" data-dtl-close aria-label="Đóng">
          <img src="${getDtlIconPath('close')}" alt="" />
        </button>
        <p style="font-size:15px;line-height:1.55;margin:6px 0 12px;color:#f4e4c6;">
          ${warning}
        </p>
        <div class="dtl-dialog-footer">
          <button type="button" class="dtl-wood-btn brown" data-dtl-close>Ở LẠI</button>
          <button type="button" class="dtl-wood-btn gold" id="dtl-confirm-leave-ok">VỀ SẢNH CHÍNH</button>
        </div>
      </section>
      `
    );
    backdrop.querySelector('#dtl-confirm-leave-ok')?.addEventListener('click', () => {
      close();
      onConfirm();
    });
  };

  return {
    openProfile,
    openWallet,
    openVoucher,
    openInventory,
    openShop,
    openCreateRoom,
    openRoomSettings,
    openFindRooms,
    openConfirmLeave,
    close,
    isOpen: () => openModalName !== null,
  };
}

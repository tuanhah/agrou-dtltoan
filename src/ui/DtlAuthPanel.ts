import {
  DtlUserProfile,
  getDtlIconPath,
  loginAccount,
  recoverAccount,
  registerAccount,
  validateDisplayNameClient,
} from '@/auth/dtlAuthClient';

export type DtlAuthMode = 'login' | 'register';

export type DtlAuthFieldKey = 'displayName' | 'email' | 'password' | 'confirm';

export interface DtlAuthValidationResult {
  ok: boolean;
  fields: Partial<Record<DtlAuthFieldKey, string>>;
}

export interface DtlAuthLayoutMetrics {
  narrow: boolean;
  width: number;
  x: number;
  verticalScroll: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeAuthMode(value: unknown): DtlAuthMode {
  return value === 'register' ? 'register' : 'login';
}

/**
 * Pure client-side pre-validation matching the real DTL server policy
 * (`server/dtlAuthCore.mjs`):
 * - Register: displayName 2-24 chars (NFC, no control chars), valid email, password >= 8 chars, confirm matches
 * - Login: valid email, non-empty password
 */
export function validateDtlAuthForm(
  mode: DtlAuthMode,
  data: { displayName?: string; email?: string; password?: string; confirm?: string }
): DtlAuthValidationResult {
  const fields: Partial<Record<DtlAuthFieldKey, string>> = {};
  const email = String(data.email ?? '').trim();
  const password = String(data.password ?? '');

  if (mode === 'register') {
    const nameCheck = validateDisplayNameClient(String(data.displayName ?? ''));
    if (!nameCheck.ok) {
      fields.displayName = nameCheck.error;
    }
  }

  if (!email || !EMAIL_RE.test(email)) {
    fields.email = 'Vui lòng nhập địa chỉ email hợp lệ.';
  }

  if (!password) {
    fields.password = 'Vui lòng nhập mật khẩu.';
  } else if (mode === 'register' && password.length < 8) {
    fields.password = 'Mật khẩu phải có ít nhất 8 ký tự.';
  }

  if (mode === 'register' && String(data.confirm ?? '') !== password) {
    fields.confirm = 'Mật khẩu xác nhận không khớp.';
  }

  return { ok: Object.keys(fields).length === 0, fields };
}

/**
 * Pure responsive layout model matching `DTL_Auth_Responsive_V2` breakpoints:
 * - Desktop landscape (`vw > 1000` and `vw / vh > 1.25`): 53% left column / 47% right character art,
 *   wooden panel width `clamp(480px, 35.4vw, 760px)` bounded by available column width.
 * - Tablet / portrait / narrow (`vw <= 1000` or `vw / vh <= 1.25`): centered single column up to `600px`.
 */
export function computeAuthResponsiveLayout(vw: number, vh: number): DtlAuthLayoutMetrics {
  const safeW = Math.max(240, vw);
  const safeH = Math.max(240, vh);
  const narrow = safeW <= 1000 || safeW / safeH <= 1.25;
  const avail = safeW - (safeW <= 520 ? 20 : 36);
  const width = narrow
    ? Math.min(600, avail)
    : Math.min(Math.max(480, safeW * 0.354), 760, (safeW - 32) * 0.53);
  return {
    narrow,
    width,
    x: narrow ? (safeW - width) / 2 : (safeW - width - (safeW - 32) * 0.47) / 2,
    verticalScroll: safeH < 700,
  };
}

export interface DtlAuthPanelCallbacks {
  onBack: () => void;
  onModeSwitch: (mode: DtlAuthMode) => void;
  onAuthenticated: (user: DtlUserProfile) => void;
}

export interface DtlAuthPanelController {
  getMode: () => DtlAuthMode;
  setMode: (mode: DtlAuthMode, options?: { focusInput?: boolean }) => void;
  setError: (message: string) => void;
  destroy: () => void;
}

const FIELD_ID_MAP: Record<DtlAuthFieldKey, string> = {
  displayName: 'dtl-display-name',
  email: 'dtl-email',
  password: 'dtl-password',
  confirm: 'dtl-confirm-password',
};

/**
 * Shared DTL Auth Responsive V2 Component (Login & Register).
 *
 * - Mounted ONCE for both `/login` and `/register` so switching tabs updates form state in-place
 *   without reloading the background art or losing the entered email address.
 * - Connects directly to real server APIs (`loginAccount` / `registerAccount`); zero mock auth,
 *   zero guest bypass, never logs or persists passwords.
 */
export function mountDtlAuthPanel(
  container: HTMLElement,
  initialMode: DtlAuthMode,
  callbacks: DtlAuthPanelCallbacks
): DtlAuthPanelController {
  let mode: DtlAuthMode = normalizeAuthMode(initialMode);
  let submitting = false;
  let recovering = false;
  let destroyed = false;

  container.innerHTML = `
    <main class="dtl-auth-screen" aria-label="Tài khoản DTL">
      <div class="dtl-auth-scene-art" aria-hidden="true"></div>

      <header class="dtl-auth-top-nav">
        <button
          type="button"
          class="dtl-auth-back-btn"
          id="dtl-auth-back"
          aria-label="Quay lại trang đầu"
        >
          <img src="${getDtlIconPath('back')}" alt="" aria-hidden="true" />
          <span>Quay lại</span>
        </button>
      </header>

      <div class="dtl-auth-grid">
        <section
          class="dtl-auth-panel"
          id="dtl-auth-panel"
          aria-labelledby="dtl-auth-heading"
          data-mode="${mode}"
        >
          <div class="dtl-auth-logo" aria-label="DTL">
            <img
              class="dtl-auth-logo-crest"
              src="/assets/dtl-title-v3/moon-crest.png"
              alt=""
              aria-hidden="true"
            />
            <div class="dtl-auth-logo-plaque">DTL</div>
          </div>

          <h1 id="dtl-auth-heading">ĐĂNG NHẬP</h1>

          <nav class="dtl-auth-tabs" aria-label="Chọn hình thức tài khoản">
            <button
              type="button"
              id="dtl-tab-login"
              data-mode="login"
              aria-pressed="true"
            >
              Đăng nhập
            </button>
            <button
              type="button"
              id="dtl-tab-register"
              data-mode="register"
              aria-pressed="false"
            >
              Đăng ký
            </button>
          </nav>

          <form class="dtl-auth-form" id="dtl-auth-form" novalidate>
            <div class="dtl-auth-field" id="dtl-name-field" hidden>
              <label for="dtl-display-name">Tên hiển thị</label>
              <input
                id="dtl-display-name"
                name="displayName"
                type="text"
                autocomplete="nickname"
                minlength="2"
                maxlength="24"
                placeholder="Ví dụ: Toàn"
                disabled
              />
            </div>

            <div class="dtl-auth-field">
              <label for="dtl-email">Email</label>
              <input
                id="dtl-email"
                name="email"
                type="email"
                autocomplete="username"
                inputmode="email"
                placeholder="ban@example.com"
                required
              />
            </div>

            <div class="dtl-auth-field">
              <div id="dtl-recovery" class="dtl-auth-field" hidden>
                <label for="dtl-recovery-code">Mã khôi phục</label>
                <input id="dtl-recovery-code" autocomplete="one-time-code" maxlength="64" placeholder="Dán mã quản trị viên gửi" disabled />
                <small>Mã dùng một lần trong 15 phút. Nếu chưa có mã, hãy liên hệ quản trị viên.</small>
              </div>
              <div class="dtl-pw-label">
                <label for="dtl-password">Mật khẩu</label>
                <button type="button" id="dtl-forgot">Quên mật khẩu?</button>
              </div>
              <div class="dtl-auth-secret-row">
                <input
                  id="dtl-password"
                  name="password"
                  type="password"
                  autocomplete="current-password"
                  placeholder="Nhập mật khẩu của bạn"
                  required
                />
                <button
                  type="button"
                  class="dtl-auth-eye"
                  id="dtl-toggle-pw"
                  data-toggle="dtl-password"
                  aria-label="Hiện mật khẩu"
                  aria-pressed="false"
                  title="Hiện mật khẩu"
                >
                  <img src="${getDtlIconPath('eye')}" alt="" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div class="dtl-auth-field" id="dtl-confirm-field" hidden>
              <label for="dtl-confirm-password">Nhập lại mật khẩu</label>
              <div class="dtl-auth-secret-row">
                <input
                  id="dtl-confirm-password"
                  name="confirmPassword"
                  type="password"
                  autocomplete="new-password"
                  placeholder="Nhập lại mật khẩu"
                  disabled
                />
                <button
                  type="button"
                  class="dtl-auth-eye"
                  id="dtl-toggle-confirm-pw"
                  data-toggle="dtl-confirm-password"
                  aria-label="Hiện mật khẩu xác nhận"
                  aria-pressed="false"
                  title="Hiện mật khẩu xác nhận"
                >
                  <img src="${getDtlIconPath('eye')}" alt="" aria-hidden="true" />
                </button>
              </div>
            </div>

            <p
              class="dtl-auth-feedback"
              id="dtl-auth-error"
              role="alert"
              aria-live="polite"
              hidden
            ></p>

            <button type="submit" class="dtl-auth-primary" id="dtl-auth-submit">
              ĐĂNG NHẬP
            </button>
          </form>
        </section>
      </div>
    </main>
  `;

  const screenEl = container.querySelector('.dtl-auth-screen') as HTMLElement;
  const panelEl = container.querySelector('#dtl-auth-panel') as HTMLElement;
  const headingEl = container.querySelector('#dtl-auth-heading') as HTMLElement;
  const backBtn = container.querySelector('#dtl-auth-back') as HTMLButtonElement;
  const loginTabBtn = container.querySelector('#dtl-tab-login') as HTMLButtonElement;
  const registerTabBtn = container.querySelector('#dtl-tab-register') as HTMLButtonElement;
  const formEl = container.querySelector('#dtl-auth-form') as HTMLFormElement;
  const nameFieldEl = container.querySelector('#dtl-name-field') as HTMLElement;
  const confirmFieldEl = container.querySelector('#dtl-confirm-field') as HTMLElement;
  const nameInput = container.querySelector('#dtl-display-name') as HTMLInputElement;
  const emailInput = container.querySelector('#dtl-email') as HTMLInputElement;
  const pwInput = container.querySelector('#dtl-password') as HTMLInputElement;
  const confirmInput = container.querySelector('#dtl-confirm-password') as HTMLInputElement;
  const pwToggleBtn = container.querySelector('#dtl-toggle-pw') as HTMLButtonElement;
  const confirmToggleBtn = container.querySelector('#dtl-toggle-confirm-pw') as HTMLButtonElement;
  const errorEl = container.querySelector('#dtl-auth-error') as HTMLElement;
  const submitBtn = container.querySelector('#dtl-auth-submit') as HTMLButtonElement;

  const forgot = container.querySelector<HTMLButtonElement>('#dtl-forgot')!;
  const recovery = container.querySelector<HTMLElement>('#dtl-recovery')!;
  const code = container.querySelector<HTMLInputElement>('#dtl-recovery-code')!;
  const passwordLabel = container.querySelector<HTMLLabelElement>('label[for="dtl-password"]')!;
  const setFeedback = (message = '') => {
    errorEl.classList.remove('success');
    errorEl.textContent = message;
    errorEl.hidden = !message;
  };

  const resetValidationState = () => {
    for (const id of Object.values(FIELD_ID_MAP)) {
      const el = container.querySelector(`#${id}`) as HTMLInputElement | null;
      el?.removeAttribute('aria-invalid');
    }
    setFeedback('');
  };

  const setPasswordVisibility = (
    input: HTMLInputElement,
    toggleBtn: HTMLButtonElement,
    show: boolean
  ) => {
    input.type = show ? 'text' : 'password';
    toggleBtn.setAttribute('aria-pressed', String(show));
    const isConfirm = input.id === 'dtl-confirm-password';
    const label = `${show ? 'Ẩn' : 'Hiện'}${isConfirm ? ' mật khẩu xác nhận' : ' mật khẩu'}`;
    toggleBtn.setAttribute('aria-label', label);
    toggleBtn.title = label;
    const img = toggleBtn.querySelector('img') as HTMLImageElement | null;
    if (img) {
      img.src = getDtlIconPath(show ? 'eye_off' : 'eye');
    }
  };

  const syncSubmitButtonLabel = () => {
    const isReg = mode === 'register';
    forgot.disabled = submitBtn.disabled = submitting;
    if (recovering) {
      submitBtn.textContent = submitting ? 'ĐANG LƯU…' : 'LƯU MẬT KHẨU';
      return;
    }
    submitBtn.textContent = submitting
      ? isReg
        ? 'ĐANG TẠO...'
        : 'ĐANG ĐĂNG NHẬP...'
      : isReg
        ? 'ĐĂNG KÝ'
        : 'ĐĂNG NHẬP';
  };

  const applyMode = (nextMode: DtlAuthMode, focusInput = false, recover = false) => {
    recovering = recover;
    mode = normalizeAuthMode(nextMode);
    const isReg = mode === 'register';

    document.title = recovering ? 'DTL — Khôi phục mật khẩu' : isReg ? 'DTL — Đăng ký' : 'DTL — Đăng nhập';
    screenEl.setAttribute('aria-label', recovering ? 'Khôi phục mật khẩu DTL' : isReg ? 'Tạo tài khoản DTL' : 'Đăng nhập DTL');
    panelEl.dataset.mode = recovering ? 'register' : mode;
    code.value = '';
    recovery.hidden = code.disabled = !recovering;
    forgot.hidden = isReg;
    forgot.textContent = recovering ? 'Về đăng nhập' : 'Quên mật khẩu?';
    passwordLabel.textContent = recovering ? 'Mật khẩu mới' : 'Mật khẩu';
    panelEl.classList.toggle('is-recovering', recovering);
    headingEl.textContent = recovering ? 'ĐẶT LẠI MẬT KHẨU' : isReg ? 'TẠO TÀI KHOẢN' : 'ĐĂNG NHẬP';

    loginTabBtn.setAttribute('aria-pressed', String(!isReg));
    loginTabBtn.classList.toggle('active', !isReg);
    registerTabBtn.setAttribute('aria-pressed', String(isReg));
    registerTabBtn.classList.toggle('active', isReg);

    nameFieldEl.hidden = !isReg;
    const settingPassword = isReg || recovering;
    confirmFieldEl.hidden = !settingPassword;
    nameInput.disabled = !isReg;
    nameInput.required = isReg;
    confirmInput.disabled = !settingPassword;
    confirmInput.required = settingPassword;
    confirmToggleBtn.disabled = !settingPassword;
    pwInput.autocomplete = settingPassword ? 'new-password' : 'current-password';
    pwInput.placeholder = settingPassword ? 'Ít nhất 8 ký tự' : 'Nhập mật khẩu của bạn';
    if (settingPassword) {
      pwInput.minLength = 8;
    } else {
      pwInput.removeAttribute('minlength');
    }

    // Preserve email across tabs, clear secrets & hide password visibility
    pwInput.value = '';
    confirmInput.value = '';
    setPasswordVisibility(pwInput, pwToggleBtn, false);
    setPasswordVisibility(confirmInput, confirmToggleBtn, false);

    resetValidationState();
    syncSubmitButtonLabel();

    if (focusInput) {
      window.setTimeout(() => {
        if (destroyed) return;
        const target = isReg ? nameInput : emailInput.value.trim() ? pwInput : emailInput;
        target.focus();
      }, 20);
    }
  };

  backBtn.addEventListener('click', () => {
    if (submitting) return;
    resetValidationState();
    callbacks.onBack();
  });

  loginTabBtn.addEventListener('click', () => {
    if (submitting || (mode === 'login' && !recovering)) return;
    applyMode('login', true);
    callbacks.onModeSwitch('login');
  });

  registerTabBtn.addEventListener('click', () => {
    if (submitting || mode === 'register') return;
    applyMode('register', true);
    callbacks.onModeSwitch('register');
  });

  forgot.addEventListener('click', () => {
    if (submitting) return;
    applyMode('login', false, !recovering);
    (recovering && emailInput.value ? code : emailInput).focus();
  });

  pwToggleBtn.addEventListener('click', () => {
    setPasswordVisibility(pwInput, pwToggleBtn, pwInput.type === 'password');
  });

  confirmToggleBtn.addEventListener('click', () => {
    if (confirmInput.disabled) return;
    setPasswordVisibility(confirmInput, confirmToggleBtn, confirmInput.type === 'password');
  });

  formEl.addEventListener('input', (ev) => {
    const target = ev.target as HTMLElement | null;
    target?.removeAttribute('aria-invalid');
    if (!errorEl.hidden) {
      setFeedback('');
    }
  });

  formEl.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (submitting || destroyed) return;
    resetValidationState();

    const email = emailInput.value.trim();
    const password = pwInput.value;
    const displayName = nameInput.value.trim();
    const confirm = confirmInput.value;

    const validation = validateDtlAuthForm(mode, {
      displayName,
      email,
      password,
      confirm,
    });

    if (!validation.ok) {
      const invalidKeys = Object.keys(validation.fields) as DtlAuthFieldKey[];
      for (const k of invalidKeys) {
        const fieldEl = container.querySelector(`#${FIELD_ID_MAP[k]}`) as HTMLInputElement | null;
        fieldEl?.setAttribute('aria-invalid', 'true');
      }
      const firstKey = invalidKeys[0];
      setFeedback(validation.fields[firstKey] ?? 'Vui lòng kiểm tra lại thông tin.');
      const firstInput = container.querySelector(`#${FIELD_ID_MAP[firstKey]}`) as HTMLInputElement | null;
      firstInput?.focus();
      return;
    }

    if (recovering) {
      if (!code.value.trim()) {
        setFeedback('Hãy nhập mã khôi phục.');
        code.focus();
        return;
      }
      if (password.length < 8 || password.length > 128 || password !== confirm) {
        setFeedback(password !== confirm ? 'Mật khẩu xác nhận không khớp.' : 'Mật khẩu phải có 8–128 ký tự.');
        return;
      }
      submitting = true;
      syncSubmitButtonLabel();
      const result = await recoverAccount(email, code.value, password);
      if (destroyed) return;
      submitting = false;
      syncSubmitButtonLabel();
      if (!result.ok) return setFeedback(result.error || 'Không thể đặt lại mật khẩu.');
      applyMode('login', true);
      setFeedback('Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.');
      errorEl.classList.add('success');
      return;
    }

    submitting = true;
    syncSubmitButtonLabel();

    try {
      const res =
        mode === 'register'
          ? await registerAccount(displayName, email, password)
          : await loginAccount(email, password);

      if (destroyed) return;
      submitting = false;

      if (!res.ok || !res.user) {
        syncSubmitButtonLabel();
        setFeedback(
          res.error ??
            (mode === 'register'
              ? 'Không thể tạo tài khoản. Vui lòng thử lại.'
              : 'Đăng nhập thất bại. Vui lòng thử lại.')
        );
        if (res.status === 409) {
          emailInput.setAttribute('aria-invalid', 'true');
          emailInput.focus();
        } else if (res.status === 401) {
          pwInput.setAttribute('aria-invalid', 'true');
          pwInput.focus();
        }
        return;
      }

      formEl.reset();
      setPasswordVisibility(pwInput, pwToggleBtn, false);
      setPasswordVisibility(confirmInput, confirmToggleBtn, false);
      callbacks.onAuthenticated(res.user);
    } catch {
      if (destroyed) return;
      submitting = false;
      syncSubmitButtonLabel();
      setFeedback('Không thể kết nối máy chủ. Vui lòng thử lại sau.');
    }
  });

  applyMode(mode, true);

  return {
    getMode: () => mode,
    setMode: (nextMode, options) => applyMode(nextMode, options?.focusInput ?? false),
    setError: (msg) => setFeedback(msg),
    destroy: () => {
      destroyed = true;
    },
  };
}

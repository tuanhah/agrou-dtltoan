import type { MatchPhase } from '@/werewolf/WerewolfServerEngine';

export interface LittleGirlPeekDisplayParams {
  viewerId: string;
  ownerId: string;
  nightNumber: number;
  /** Exactly one of these players is a wolf */
  suspectNames: string[];
  detectedByWolves: boolean;
  reducedMotion?: boolean;
  /** Skill HUD V2 hold-to-peek: stay open until the player releases (no auto-close). */
  persistUntilClosed?: boolean;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Strictly client-local gradual vision-opening overlay for the Little Girl ("Cô Bé")
 * peeking during the Werewolf wake window.
 *
 * Privacy & safety guarantees:
 * - Renders ONLY when `viewerId === ownerId` (never shown to any other player).
 * - Immediately tears down on viewer change, phase transition out of NIGHT, or dismissal.
 * - Uses soft nocturnal eyelids gradually opening a moonlit horizontal aperture (reduced-motion safe).
 */
export class LittleGirlPeekOverlay {
  private el: HTMLElement;
  private activeOwnerId: string | null = null;
  private openTimer: number | null = null;
  private closeTimer: number | null = null;

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    this.el.id = 'lg-peek-overlay';
    this.el.className = 'lg-peek-overlay hidden';
    this.el.setAttribute('aria-live', 'polite');
    this.el.setAttribute('role', 'status');
    root.appendChild(this.el);
  }

  public showForAuthorizedViewer(params: LittleGirlPeekDisplayParams): boolean {
    if (params.viewerId !== params.ownerId) {
      this.hideImmediate();
      return false;
    }

    this.clearTimers();
    this.activeOwnerId = params.ownerId;
    const rm = Boolean(params.reducedMotion);

    this.el.className = `lg-peek-overlay${rm ? ' is-reduced-motion' : ''}`;
    this.el.dataset.ownerId = params.ownerId;
    this.el.dataset.night = String(params.nightNumber);
    this.el.innerHTML = `
      <div class="lg-peek-lid lg-peek-lid-top"></div>
      <div class="lg-peek-lid lg-peek-lid-bottom"></div>
      <div class="lg-peek-vignette"></div>
      <div class="lg-peek-card">
        <div class="lg-peek-kicker">👀 CÔ BÉ · NHÌN TRỘM ĐÊM ${params.nightNumber} · CHỈ MÌNH BẠN THẤY</div>
        <div class="lg-peek-result">
          ${
            params.suspectNames.length > 0
              ? `Bạn khẽ hé mắt trong màn đêm và thoáng thấy bóng Sói: đó là ${params.suspectNames.map((n) => `<strong>${escapeHtml(n)}</strong>`).join(' hoặc ')}.`
              : 'Màn đêm quá tối, bạn chưa nhìn rõ bóng dáng Ma Sói nào.'
          }
        </div>
        <div class="lg-peek-risk ${params.detectedByWolves ? 'danger' : 'safe'}">
          ${
            params.detectedByWolves
              ? '⚠️ Đàn Sói đã bắt gặp bạn! Bạn sẽ chết thay nạn nhân đêm nay.'
              : '🤫 Bạn giữ im lặng tuyệt đối — đàn Sói chưa phát hiện ra.'
          }
        </div>
        <button type="button" id="lg-peek-dismiss" class="btn-mini lg-peek-close-btn">🙈 Nhắm mắt lại</button>
      </div>
    `;

    this.el.querySelector('#lg-peek-dismiss')?.addEventListener('click', () => {
      this.closeGracefully();
    });

    // Trigger gradual aperture opening on next animation frame
    if (rm) {
      this.el.classList.add('is-open');
    } else {
      this.openTimer = window.setTimeout(() => {
        this.el.classList.add('is-open');
      }, 45);
    }

    // Auto-close softly after 5.4s (persistent private intel remains in RoleSkillMenu)
    if (!params.persistUntilClosed) {
      this.closeTimer = window.setTimeout(() => {
        this.closeGracefully();
      }, 5400);
    }

    return true;
  }

  public syncViewerAndPhase(viewerId: string, phase: MatchPhase): void {
    if (!this.isVisible()) return;
    if (phase !== 'NIGHT' || this.activeOwnerId !== viewerId) {
      this.hideImmediate();
    }
  }

  public closeGracefully(): void {
    this.clearTimers();
    this.el.classList.remove('is-open');
    this.closeTimer = window.setTimeout(() => {
      this.hideImmediate();
    }, 340);
  }

  public hideImmediate(): void {
    this.clearTimers();
    this.activeOwnerId = null;
    this.el.className = 'lg-peek-overlay hidden';
    this.el.removeAttribute('data-owner-id');
    this.el.innerHTML = '';
  }

  public isVisible(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public getActiveOwnerId(): string | null {
    return this.activeOwnerId;
  }

  private clearTimers(): void {
    if (this.openTimer !== null) {
      window.clearTimeout(this.openTimer);
      this.openTimer = null;
    }
    if (this.closeTimer !== null) {
      window.clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
  }

  public destroy(): void {
    this.hideImmediate();
    this.el.remove();
  }
}

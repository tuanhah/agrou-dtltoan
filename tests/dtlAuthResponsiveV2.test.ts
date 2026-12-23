import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeAuthResponsiveLayout,
  normalizeAuthMode,
  validateDtlAuthForm,
} from '@/ui/DtlAuthPanel';

describe('DTL Auth Responsive V2 — Model, Layout & Title Cleanup', () => {
  it('normalizes auth modes and validates login & register according to server policy', () => {
    expect(normalizeAuthMode('register')).toBe('register');
    expect(normalizeAuthMode('login')).toBe('login');
    expect(normalizeAuthMode('unknown')).toBe('login');

    expect(
      validateDtlAuthForm('login', {
        email: 'toan@example.com',
        password: 'MyPassword123',
      }).ok
    ).toBe(true);

    const badLogin = validateDtlAuthForm('login', { email: 'not-an-email', password: '' });
    expect(badLogin.ok).toBe(false);
    expect(badLogin.fields.email).toBeTruthy();
    expect(badLogin.fields.password).toBeTruthy();

    const shortReg = validateDtlAuthForm('register', {
      displayName: 'A',
      email: 'toan@example.com',
      password: 'short',
      confirm: 'mismatch',
    });
    expect(shortReg.ok).toBe(false);
    expect(shortReg.fields.displayName).toBeTruthy();
    expect(shortReg.fields.password).toBeTruthy();
    expect(shortReg.fields.confirm).toBeTruthy();

    expect(
      validateDtlAuthForm('register', {
        displayName: 'Minh Toàn',
        email: 'toan@example.com',
        password: 'ValidPassword123',
        confirm: 'ValidPassword123',
      }).ok
    ).toBe(true);
  });

  it('computes desktop 53/47 and tablet/mobile centered layout metrics across all 9 target viewports', () => {
    // 1920x1080 desktop: ~680px wooden panel centered in left 53%
    const d1920 = computeAuthResponsiveLayout(1920, 1080);
    expect(d1920.narrow).toBe(false);
    expect(Math.round(d1920.width)).toBe(680);
    expect(d1920.x).toBeGreaterThan(100);
    expect(d1920.x + d1920.width).toBeLessThan(1920 * 0.54);

    // 1366x768 laptop: ~484px
    const d1366 = computeAuthResponsiveLayout(1366, 768);
    expect(d1366.narrow).toBe(false);
    expect(Math.round(d1366.width)).toBe(484);

    // 1280x720 desktop: clamped to 480px
    const d1280 = computeAuthResponsiveLayout(1280, 720);
    expect(d1280.narrow).toBe(false);
    expect(Math.round(d1280.width)).toBe(480);

    // 2560x1440 & 3440x1440 ultrawide: capped at 760px
    expect(computeAuthResponsiveLayout(2560, 1440).width).toBe(760);
    expect(computeAuthResponsiveLayout(3440, 1440).width).toBe(760);

    // Narrow/portrait viewports switch cleanly to centered single-column
    for (const [vw, vh] of [
      [768, 1024],
      [390, 844],
      [320, 568],
    ]) {
      const m = computeAuthResponsiveLayout(vw, vh);
      expect(m.narrow).toBe(true);
      expect(m.width).toBeLessThanOrEqual(Math.min(600, vw - 20));
      expect(m.x).toBeGreaterThanOrEqual(10);
    }
  });

  it('removes the old Title screen subtitle note and enforces autofill + 9-slice frame rules in dtl-auth-v2.css', () => {
    const titleSrc = fs.readFileSync(path.resolve('src/ui/DtlTitleScreen.ts'), 'utf8');
    expect(titleSrc).not.toContain('6–12 người chơi · Yêu cầu đăng nhập tài khoản');
    expect(titleSrc).not.toContain('dtl-title-note');

    const authCss = fs.readFileSync(path.resolve('src/ui/dtl-auth-v2.css'), 'utf8');
    expect(authCss).toContain(':autofill');
    expect(authCss).toContain(':-webkit-autofill');
    expect(authCss).toContain('#1a352a');
    expect(authCss).toContain("url('/assets/dtl-title-v3/donate-frame.png')");
    expect(authCss).toContain("url('/assets/dtl-title-v3/splash.webp')");
    expect(authCss).toContain("url('/assets/dtl-title-v3/button-gold.png')");
    expect(authCss).toContain("url('/assets/dtl-title-v3/button-wood.png')");
    expect(authCss).toContain('grid-template-columns: minmax(0, 53%) minmax(0, 47%)');
  });
});

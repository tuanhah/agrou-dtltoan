/** Development build (`npm run dev`); false in the built game. */
export const IS_DEV_BUILD: boolean = Boolean(import.meta.env?.DEV);

/** Labs, previews and debug panels: a development build opened with `?dev=1`. Never in the built game. */
export function isDevToolsEnabled(): boolean {
  if (!IS_DEV_BUILD || typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('dev') === '1';
}

/** Test handles on `window`, for browser tests. The built game exposes none. */
export function exposeForDev(name: string, value: unknown): void {
  if (IS_DEV_BUILD && typeof window !== 'undefined') (window as unknown as Record<string, unknown>)[name] = value;
}

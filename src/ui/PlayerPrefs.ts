/** Comfort settings of this device: text size, vibration and safer colours. */
const KEYS = { text: 'dtl-text-size', buzz: 'dtl-buzz', colours: 'dtl-safe-colours' } as const;
const TEXT_SIZES = { normal: 1, large: 1.12, huge: 1.25 } as const;
type TextSize = keyof typeof TEXT_SIZES;
const TEXT_LABELS: Record<TextSize, string> = { normal: 'Vừa', large: 'Lớn', huge: 'Rất lớn' };

/** Sent on `window` when names on the map need their new size. */
export const TEXT_SIZE_EVENT = 'dtl-text-size';

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private windows: kept until the page closes
  }
};

const storedText = read(KEYS.text);
const prefs = {
  text: (storedText && Object.hasOwn(TEXT_SIZES, storedText) ? storedText : 'normal') as TextSize,
  buzz: read(KEYS.buzz) !== 'off',
  safeColours: read(KEYS.colours) === 'on',
};

export const textScale = (): number => TEXT_SIZES[prefs.text];
export const safeColours = (): boolean => prefs.safeColours;

/** iPhones have no vibration for web pages. */
const canBuzz = typeof navigator !== 'undefined' && 'vibrate' in navigator && navigator.maxTouchPoints > 0;
/** A short shake when the player has something to do. */
export const buzz = (): void => {
  if (prefs.buzz && canBuzz) navigator.vibrate([120, 60, 120]);
};

export function applyPlayerPrefs(): void {
  const root = document.documentElement;
  root.style.setProperty('--text', String(textScale()));
  root.classList.toggle('dtl-safe-colours', prefs.safeColours);
  window.dispatchEvent(new Event(TEXT_SIZE_EVENT));
}

export const playerPrefsHtml = (): string => `
  <label class="dtl-switch-row"><span>Cỡ chữ trong ván</span>
    <select id="dtl-set-text" class="dtl-set-select">${(Object.keys(TEXT_SIZES) as TextSize[])
      .map((id) => `<option value="${id}" ${id === prefs.text ? 'selected' : ''}>${TEXT_LABELS[id]}</option>`).join('')}</select></label>
  ${canBuzz ? `<label class="dtl-switch-row"><span>Rung khi đến lượt</span>
    <input type="checkbox" class="dtl-switch" id="dtl-set-buzz" ${prefs.buzz ? 'checked' : ''} /></label>` : ''}
  <label class="dtl-switch-row"><span>Màu dễ phân biệt</span>
    <input type="checkbox" class="dtl-switch" id="dtl-set-colours" ${prefs.safeColours ? 'checked' : ''} /></label>`;

export function bindPlayerPrefs(root: ParentNode): void {
  root.querySelector<HTMLSelectElement>('#dtl-set-text')?.addEventListener('change', (e) => {
    prefs.text = (e.target as HTMLSelectElement).value as TextSize;
    write(KEYS.text, prefs.text);
    applyPlayerPrefs();
  });
  root.querySelector<HTMLInputElement>('#dtl-set-buzz')?.addEventListener('change', (e) => {
    prefs.buzz = (e.target as HTMLInputElement).checked;
    write(KEYS.buzz, prefs.buzz ? 'on' : 'off');
    buzz();
  });
  root.querySelector<HTMLInputElement>('#dtl-set-colours')?.addEventListener('change', (e) => {
    prefs.safeColours = (e.target as HTMLInputElement).checked;
    write(KEYS.colours, prefs.safeColours ? 'on' : 'off');
    applyPlayerPrefs();
  });
}

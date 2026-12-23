/** The finger is the main way to point: phones and tablets, not laptops with a touch screen. */
export const IS_TOUCH = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);

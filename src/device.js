// What the game is running on. TOUCH: fingers are the main way in (a phone or a tablet), so the ride gets buttons on the screen
// and the keyboard hints go. PHONE: a touch device with a small screen, which also gets a lighter city (see main.js and world2.js):
// smaller wall textures, which a screen that size cannot show anyway, and a shorter reach for the full-detail streets, because a
// phone's browser closes a page that takes too much memory. ?touch and ?phone turn them on for a try-out on a computer.
const Q = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
export const TOUCH = coarse || Q.has('touch') || Q.has('phone');
export const PHONE = (coarse && typeof screen !== 'undefined' && Math.min(screen.width, screen.height) <= 500) || Q.has('phone');
if (TOUCH && typeof document !== 'undefined') document.documentElement.classList.add('touch');

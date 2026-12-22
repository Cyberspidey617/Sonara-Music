/*
 * Motion, after Apple's: things move because something caused them to, with
 * springs rather than linear tweens, and elements that persist across a change
 * (the artwork going full screen, the sidebar selection) travel to their new
 * place instead of disappearing and reappearing.
 *
 * - View transitions morph shared elements (`view-transition-name`) between two
 *   states of the UI: the now-playing artwork, the sidebar selection, the page.
 * - Elastic glass, as in liquid-glass-react: floating glass leans toward a nearby
 *   pointer and squishes when pressed, then springs back.
 *
 * Everything is skipped when Windows' "Animation effects" is off.
 */
import { flushSync } from 'react-dom';

const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const prefersReducedMotion = () => reducedMotion?.matches ?? false;

export const hasViewTransitions = typeof document !== 'undefined' && 'startViewTransition' in document;

type StartViewTransition = (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };

/** Runs a state change as a view transition, so named elements morph between the two states. */
export function transition(change: () => void) {
  const start = (document as unknown as { startViewTransition?: StartViewTransition }).startViewTransition;
  if (!start || prefersReducedMotion() || document.hidden) {
    change();
    return;
  }
  // A newer change takes over from this one: its animation is skipped, which isn't an error.
  start.call(document, () => flushSync(change)).ready.catch(() => undefined);
}

/* ---- Elastic glass ------------------------------------------------------------------- */

const ZONE = 90; // px around the element where it starts to react
let pointer: { x: number; y: number } | null = null;
let pressed: HTMLElement | null = null;
let frame = 0;
const REST_LIGHT = 135; // light from the top left, when no pointer is near
const lights = new WeakMap<HTMLElement, number>();

/** Turns the light on an element's rim to `deg`, the short way round from where it is. */
function setLight(el: HTMLElement, deg: number) {
  const from = lights.get(el) ?? REST_LIGHT;
  const to = from + ((((deg - from) % 360) + 540) % 360) - 180;
  if (Math.abs(to - from) < 0.5) return;
  lights.set(el, to);
  el.style.setProperty('--light', `${to.toFixed(1)}deg`);
}

function update() {
  frame = 0;
  const els = document.querySelectorAll<HTMLElement>('.elastic');
  for (const el of els) {
    if (el.matches(':disabled')) continue;
    const k = Number(el.dataset.elastic || 1); // per-element strength
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    let tx = 0;
    let ty = 0;
    let sx = 1;
    let sy = 1;
    let light = REST_LIGHT;
    if (pointer) {
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = pointer.x - cx;
      const dy = pointer.y - cy;
      const ex = Math.max(0, Math.abs(dx) - r.width / 2);
      const ey = Math.max(0, Math.abs(dy) - r.height / 2);
      const edge = Math.hypot(ex, ey);
      if (edge < ZONE) {
        const fade = 1 - edge / ZONE;
        const dist = Math.hypot(dx, dy) || 1;
        // The light swings toward the pointer but stays by the corners: lit from straight below or above, a
        // whole long edge would shine.
        light = REST_LIGHT + 40 * Math.sin(Math.atan2(-dx, dy) - (REST_LIGHT * Math.PI) / 180) * fade;
        const nx = dx / dist;
        const ny = dy / dist;
        const stretch = Math.min(dist / 240, 1) * 0.18 * fade * k;
        // Lean toward the pointer, and stretch along the direction it is in.
        const size = Math.min(1, 60 / Math.max(r.width, r.height));
        tx = dx * 0.06 * fade * k * size;
        ty = dy * 0.06 * fade * k * size;
        sx = 1 + Math.abs(nx) * stretch * 0.3 - Math.abs(ny) * stretch * 0.15;
        sy = 1 + Math.abs(ny) * stretch * 0.3 - Math.abs(nx) * stretch * 0.15;
      }
    }
    if (pressed && (el === pressed || el.contains(pressed))) {
      // Liquid squish: wider and shorter under the finger.
      sx *= 1 + 0.09 * k;
      sy *= 1 - 0.12 * k;
    }
    setLight(el, light);
    el.style.setProperty('--ex', `${tx.toFixed(2)}px`);
    el.style.setProperty('--ey', `${ty.toFixed(2)}px`);
    el.style.setProperty('--esx', sx.toFixed(4));
    el.style.setProperty('--esy', sy.toFixed(4));
  }
}

const schedule = () => {
  if (!frame) frame = requestAnimationFrame(update);
};

export function installElasticGlass() {
  if (prefersReducedMotion()) return;
  window.addEventListener('pointermove', (e) => ((pointer = { x: e.clientX, y: e.clientY }), schedule()), { passive: true });
  window.addEventListener('pointerdown', (e) => ((pressed = (e.target as Element).closest?.('.elastic') as HTMLElement | null), schedule()), { passive: true });
  const release = () => ((pressed = null), schedule());
  window.addEventListener('pointerup', release, { passive: true });
  window.addEventListener('pointercancel', release, { passive: true });
  document.addEventListener('pointerleave', () => ((pointer = null), release()));
  window.addEventListener('blur', () => ((pointer = null), release()));
}

/* ---- 3D tilt ------------------------------------------------------------------------- */

/*
 * Artwork marked .tilt leans toward the pointer in 3D (up to ~7°, scaled by data-tilt) and its
 * .shine highlight moves with it. Only the element under the pointer is touched.
 */
let tilted: HTMLElement | null = null;

function untilt(el: HTMLElement) {
  el.style.removeProperty('--tilt-x');
  el.style.removeProperty('--tilt-y');
  el.style.removeProperty('--shine-x');
  el.style.removeProperty('--shine-y');
  el.style.removeProperty('--shine-on');
  delete el.dataset.tilting;
}

if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointermove',
    (e) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>('.tilt') ?? null;
      if (tilted && tilted !== el) untilt(tilted);
      tilted = el;
      if (!el || prefersReducedMotion()) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      const k = Number(el.dataset.tilt || 1);
      el.dataset.tilting = '';
      el.style.setProperty('--tilt-x', `${((0.5 - y) * 12 * k).toFixed(2)}deg`);
      el.style.setProperty('--tilt-y', `${((x - 0.5) * 14 * k).toFixed(2)}deg`);
      el.style.setProperty('--shine-x', `${(x * 100).toFixed(1)}%`);
      el.style.setProperty('--shine-y', `${(y * 100).toFixed(1)}%`);
      el.style.setProperty('--shine-on', '1');
    },
    { passive: true },
  );
  document.documentElement.addEventListener('pointerleave', () => {
    if (tilted) untilt(tilted);
    tilted = null;
  });
}

/* ---- Bouncy edges -------------------------------------------------------------------- */

/*
 * Scrolling a page past its top or bottom pulls it a little further, against growing resistance, and
 * a spring brings it back. The page's content moves (not the scroller), so its scroll never changes.
 */
const PULL_MAX = 120; // px
export function installBounce() {
  let el: HTMLElement | null = null;
  let offset = 0;
  let velocity = 0;
  let last = 0;
  let running = false;

  const step = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    velocity += (-190 * offset - 13 * velocity) * dt;
    offset += velocity * dt;
    if (!el?.isConnected || (Math.abs(offset) < 0.3 && Math.abs(velocity) < 4)) {
      el?.style.removeProperty('translate');
      el = null;
      offset = velocity = 0;
      running = false;
      return;
    }
    el.style.translate = `0 ${offset.toFixed(2)}px`;
    requestAnimationFrame(step);
  };

  window.addEventListener(
    'wheel',
    (e) => {
      if (!e.deltaY || e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || prefersReducedMotion()) return;
      const target = e.target as Element | null;
      const main = target?.closest?.<HTMLElement>('main');
      // Sliders use the wheel themselves.
      if (!main || target!.closest('[role="slider"]')) return;
      const atTop = e.deltaY < 0 && main.scrollTop <= 0;
      const atEnd = e.deltaY > 0 && main.scrollTop + main.clientHeight >= main.scrollHeight - 1;
      if (!atTop && !atEnd) return;
      // A list inside the page that scrolls by itself isn't the page's edge.
      for (let n = target; n && n !== main; n = n.parentElement)
        if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return;
      const page = main.querySelector<HTMLElement>('[data-page] > *');
      if (!page) return;
      if (el && el !== page) el.style.removeProperty('translate');
      el = page;
      const pixels = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      const room = Math.max(0, 1 - Math.abs(offset) / PULL_MAX);
      velocity += -Math.sign(pixels) * Math.min(Math.abs(pixels), 120) * 11 * room;
      if (!running) {
        running = true;
        last = performance.now();
        requestAnimationFrame(step);
      }
    },
    { passive: true },
  );
}

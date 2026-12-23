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

/*
 * Each piece of glass near the pointer has its own spring, stepped in small fixed slices of real time:
 * the same motion at 60 Hz or 240, and a new target bends the path it's on instead of restarting it.
 */
const STIFFNESS = 210;
const DAMPING = 17;
const SLICE = 1 / 240;
const REST_LIGHT = 30; // % along the glass, when no pointer is near

/** x, y (px), stretch x, stretch y, light (%). */
type Pose = [number, number, number, number, number];
interface Spring {
  at: Pose;
  speed: Pose;
  to: Pose;
}
const REST: Pose = [0, 0, 1, 1, REST_LIGHT];
const NEAR: Pose = [0.02, 0.02, 0.0003, 0.0003, 0.1]; // close enough to have settled
const springs = new Map<HTMLElement, Spring>();
let last = 0;
let aim = true; // the pointer moved, or was pressed: work the targets out again

/** Where an element should be for this pointer, or null out of its reach. */
function target(el: HTMLElement): Pose | null {
  const r = el.getBoundingClientRect();
  if (!r.width || el.matches(':disabled')) return null;
  const k = Number(el.dataset.elastic || 1); // per-element strength
  const pose: Pose = [...REST];
  let moved = false;
  if (pointer) {
    const dx = pointer.x - (r.left + r.width / 2);
    const dy = pointer.y - (r.top + r.height / 2);
    const edge = Math.hypot(Math.max(0, Math.abs(dx) - r.width / 2), Math.max(0, Math.abs(dy) - r.height / 2));
    if (edge < ZONE) {
      moved = true;
      const near = 1 - edge / ZONE;
      const fade = near * near * (3 - 2 * near); // eases in and out of reach
      const dist = Math.hypot(dx, dy) || 1;
      const nx = Math.abs(dx / dist);
      const ny = Math.abs(dy / dist);
      const stretch = Math.min(dist / 240, 1) * 0.18 * fade * k;
      // Lean toward the pointer, and stretch along the direction it is in.
      const size = Math.min(1, 60 / Math.max(r.width, r.height));
      pose[0] = dx * 0.06 * fade * k * size;
      pose[1] = dy * 0.06 * fade * k * size;
      pose[2] = 1 + nx * stretch * 0.3 - ny * stretch * 0.15;
      pose[3] = 1 + ny * stretch * 0.3 - nx * stretch * 0.15;
      const along = Math.min(85, Math.max(15, ((pointer.x - r.left) / r.width) * 100));
      pose[4] = REST_LIGHT + (along - REST_LIGHT) * fade;
    }
  }
  if (pressed && (el === pressed || el.contains(pressed))) {
    moved = true;
    // Liquid squish: wider and shorter under the finger.
    pose[2] *= 1 + 0.09 * k;
    pose[3] *= 1 - 0.12 * k;
  }
  return moved ? pose : null;
}

function update(now: number) {
  frame = 0;
  // All the measuring first, then all the writing, so the page is laid out at most once.
  if (aim) {
    aim = false;
    const reach = new Map<HTMLElement, Pose>();
    for (const el of document.querySelectorAll<HTMLElement>('.elastic')) {
      const pose = target(el);
      if (pose) reach.set(el, pose);
    }
    for (const [el, spring] of springs) if (!reach.has(el)) spring.to = REST;
    for (const [el, pose] of reach) {
      const spring = springs.get(el);
      if (spring) spring.to = pose;
      else springs.set(el, { at: [...REST], speed: [0, 0, 0, 0, 0], to: pose });
    }
  }
  const time = Math.min(Math.max(now - last, 0) / 1000, 0.05);
  last = now;
  let moving = false;
  for (const [el, { at, speed, to }] of springs) {
    let settled = true;
    for (let i = 0; i < 5; i++) {
      for (let t = time; t > 0; t -= SLICE) {
        const dt = Math.min(t, SLICE);
        speed[i]! += (STIFFNESS * (to[i]! - at[i]!) - DAMPING * speed[i]!) * dt;
        at[i]! += speed[i]! * dt;
      }
      if (Math.abs(to[i]! - at[i]!) > NEAR[i]! || Math.abs(speed[i]!) > NEAR[i]! * 20) settled = false;
    }
    if (settled && (to === REST || !el.isConnected)) {
      el.style.removeProperty('transform');
      el.style.removeProperty('--light-x');
      springs.delete(el);
      continue;
    }
    if (settled) continue;
    moving = true;
    el.style.transform = `translate(${at[0].toFixed(2)}px, ${at[1].toFixed(2)}px) scale(${at[2].toFixed(4)}, ${at[3].toFixed(4)})`;
    el.style.setProperty('--light-x', `${at[4].toFixed(1)}%`);
  }
  if (moving) frame = requestAnimationFrame(update);
}

const schedule = () => {
  aim = true;
  if (frame) return;
  last = performance.now();
  frame = requestAnimationFrame(update);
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

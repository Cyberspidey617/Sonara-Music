/*
 * Liquid Glass behaviours that CSS alone can't do.
 *
 * Lensing: "the primary way Liquid Glass visually defines itself", bending
 * light at the element's curved edges. Chromium accepts SVG filters in
 * backdrop-filter, so a displacement map shaped like the element's rounded
 * rectangle refracts whatever is behind it, strongest at the rim. Apple asks
 * for glass effects to be used sparingly; this one is kept to the floating
 * controls (the player capsule, the full-screen transport).
 *
 * Glow: "when you interact with Liquid Glass, the material illuminates from
 * within" — a light that follows the pointer inside elements with `.glow`.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { useLibrary } from '@/state/library';
import { usePowerSaving } from './power';

const supportsLens = typeof CSS !== 'undefined' && CSS.supports('backdrop-filter', 'url(#x)');
const reducedTransparency = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-transparency: reduce)') : null;

let defs: SVGDefsElement | null = null;
function svgDefs(): SVGDefsElement {
  if (defs) return defs;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

/**
 * How far light is pushed sideways at `t` (0 the edge, 1 where the glass turns flat), 0..1: Snell's law
 * through a rounded, squircle-shaped bevel of ordinary glass. Steep right at the edge, then easing out
 * with no visible seam.
 */
function bend(t: number): number {
  const u = 1 - t;
  const slope = u ** 3 / Math.max(1 - u ** 4, 1e-4) ** 0.75;
  const angle = Math.atan(slope);
  const inside = Math.asin(Math.sin(angle) / 1.5);
  const height = (1 - u ** 4) ** 0.25;
  return Math.min(1, Math.tan(angle - inside) * (height + 0.9));
}

/** Signed distance from a point to a rounded rectangle's edge (negative inside). */
function sdf(px: number, py: number, w: number, h: number, r: number): number {
  const qx = Math.abs(px - w / 2) - (w / 2 - r);
  const qy = Math.abs(py - h / 2) - (h / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * The displacement map: neutral grey inside, and within `band` px of the edge
 * a vector pointing back into the shape, so the rim gathers light from inside
 * like the curved edge of a lens. Blue holds where light from behind gathers.
 */
function lensMap(w: number, h: number, radius: number, band: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const r = Math.min(radius, w / 2, h / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = -sdf(x + 0.5, y + 0.5, w, h, r);
      let nx = 0;
      let ny = 0;
      let s = 0;
      if (d > 0 && d < band) {
        const gx = sdf(x + 1.5, y + 0.5, w, h, r) - sdf(x - 0.5, y + 0.5, w, h, r);
        const gy = sdf(x + 0.5, y + 1.5, w, h, r) - sdf(x + 0.5, y - 0.5, w, h, r);
        const len = Math.hypot(gx, gy) || 1;
        nx = gx / len;
        ny = gy / len;
        s = bend(d / band);
      }
      const i = (y * w + x) * 4;
      img.data[i] = 128 + nx * s * 127;
      img.data[i + 1] = 128 + ny * s * 127;
      // How much gathered light shows here: most just inside the edge (never on it, which
      // would draw an outline), none past twice the rim.
      img.data[i + 2] = d > 0 ? 255 * Math.min(1, d / 6) * Math.max(0, 1 - d / (band * 2)) ** 1.6 : 0;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * A rounded rectangle's lens for any width, in three pieces: its two ends never change, and every column
 * of its straight middle is the same. They're drawn once per height; as a control grows or shrinks, the
 * filter only moves the ends and stretches the middle, with no image to make or decode on the way.
 */
interface Lens {
  cap: number;
  left: string;
  middle: string;
  right: string;
}
const lenses = new Map<string, Lens>();
function lensFor(h: number, radius: number, band: number): Lens {
  const key = `${h}x${radius}x${band}`;
  const hit = lenses.get(key);
  if (hit) return hit;
  const cap = Math.ceil(Math.max(radius, band)) + 1;
  const full = lensMap(cap * 2 + 1, h, radius, band);
  const piece = (x: number, w: number) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(full, x, 0, w, h, 0, 0, w, h);
    return c.toDataURL();
  };
  const lens = { cap, left: piece(0, cap), middle: piece(cap, 1), right: piece(cap + 1, cap) };
  if (lenses.size > 24) lenses.clear();
  lenses.set(key, lens);
  return lens;
}

let lensCount = 0;

/**
 * Real refraction for a floating glass control. Returns the style to put on
 * the element (a backdrop-filter: the frosting, then the lens), or
 * nothing where the platform or the person's settings say otherwise. `text`: it
 * holds text to read (menus, dialogs), so it stays more frosted.
 */
export function useLiquidLens(ref: RefObject<HTMLElement | null>, options: { radius?: number; band?: number; strength?: number; blur?: number; text?: boolean; key?: unknown } = {}): CSSProperties | undefined {
  const { radius, key } = options;
  // Clear glass (Settings › Appearance › Glass) bends more, over a wider rim, and blurs less.
  const clear = useLibrary((s) => (s.settings.glassStyle ?? 'clear') === 'clear');
  const band = Math.round((options.band ?? 18) * (clear ? 1.5 : 1));
  const strength = (options.strength ?? 46) * (clear ? 1.75 : 1);
  const blur = (options.blur ?? 14) * (clear ? (options.text ? 0.7 : 0.3) : 1);
  // Settings › Appearance › Glass blur, as a factor of this control's own frosting (the CSS glass scales to match).
  const blurScale = useLibrary((s) => s.settings.glassBlur ?? 1);
  const [id] = useState(() => `lens-${++lensCount}`);
  const [ready, setReady] = useState(false);
  const [reduceSetting, setReduce] = useState(reducedTransparency?.matches ?? false);
  // Saving power: plain frosting (the CSS glass), not the refracting lens.
  const saving = usePowerSaving();
  const reduce = reduceSetting || saving;
  const filterRef = useRef<SVGFilterElement | null>(null);

  useEffect(() => {
    if (!reducedTransparency) return;
    const onChange = () => setReduce(reducedTransparency.matches);
    reducedTransparency.addEventListener('change', onChange);
    return () => reducedTransparency.removeEventListener('change', onChange);
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !supportsLens || reduce) return;
    const ns = 'http://www.w3.org/2000/svg';
    const filter = document.createElementNS(ns, 'filter');
    filter.setAttribute('id', id);
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    filter.setAttribute('width', '100%');
    filter.setAttribute('height', '100%');
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const piece = (name: string) => {
      const image = document.createElementNS(ns, 'feImage');
      image.setAttribute('result', name);
      image.setAttribute('preserveAspectRatio', 'none');
      image.setAttribute('x', '0');
      image.setAttribute('y', '0');
      return image;
    };
    // The middle runs the whole width beneath the ends, so no seam can open between them.
    const middle = piece('middle');
    const left = piece('left');
    const right = piece('right');
    const map = document.createElementNS(ns, 'feMerge');
    map.setAttribute('result', 'map');
    for (const name of ['middle', 'left', 'right']) {
      const node = document.createElementNS(ns, 'feMergeNode');
      node.setAttribute('in', name);
      map.append(node);
    }
    // One displacement for all colours: the rim bends light without splitting it into a prism fringe.
    const displace = document.createElementNS(ns, 'feDisplacementMap');
    displace.setAttribute('in', 'SourceGraphic');
    displace.setAttribute('in2', 'map');
    displace.setAttribute('scale', String(strength));
    displace.setAttribute('xChannelSelector', 'R');
    displace.setAttribute('yChannelSelector', 'G');
    displace.setAttribute('result', 'bent');
    // Light from behind: the scene spread wide and brightened, gathered along the rim. So the glass
    // glows in the colours it's really over, and changes as they pass beneath it.
    const step = (name: string, attributes: Record<string, string>) => {
      const node = document.createElementNS(ns, name);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
      return node;
    };
    const light = [
      step('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '16', result: 'spread' }),
      step('feColorMatrix', { in: 'spread', type: 'matrix', values: '1.5 -0.1 0 0 0  -0.05 1.45 0 0 0  -0.05 -0.1 1.55 0 0  0 0 0 3 0', result: 'bright' }),
      step('feColorMatrix', { in: 'map', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0.5 0 0', result: 'where' }),
      step('feComposite', { in: 'bright', in2: 'where', operator: 'in', result: 'glow' }),
      step('feBlend', { in: 'glow', in2: 'bent', mode: 'screen' }),
    ];
    filter.append(middle, left, right, map, displace, ...light);
    svgDefs().appendChild(filter);
    filterRef.current = filter;

    let drawn = '';
    let shape = '';
    // Follows the element's size every frame it changes (growing from the pebble, say), so the lens
    // is always the exact one for that size.
    const place = () => {
      const w = Math.round(el.offsetWidth);
      const h = Math.round(el.offsetHeight);
      if (!w || !h || `${w}x${h}` === drawn) return;
      drawn = `${w}x${h}`;
      const r = Math.min(radius ?? (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0), w / 2, h / 2);
      // Too narrow for two whole ends: a thinner rim that fits.
      const lens = lensFor(h, r, Math.min(band, Math.max(1, Math.floor(w / 2) - 1)));
      const next = `${h}x${r}x${lens.cap}`;
      if (next !== shape) {
        shape = next;
        for (const [image, href] of [[middle, lens.middle], [left, lens.left], [right, lens.right]] as const) {
          image.setAttribute('href', href);
          image.setAttribute('height', String(h));
        }
        left.setAttribute('width', String(lens.cap));
        right.setAttribute('width', String(lens.cap));
      }
      middle.setAttribute('width', String(w));
      right.setAttribute('x', String(w - lens.cap));
      setReady(true);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => {
      observer.disconnect();
      filter.remove();
      setReady(false);
    };
  }, [ref, id, radius, band, strength, reduce, key]);

  if (!ready || reduce || !supportsLens) return undefined;
  // A floor, whatever the blur setting: text stays readable, and what's behind a control melts into
  // the glass rather than tangling with its icons.
  const frost = Math.max(options.text ? 14 : clear ? 2 : 0, blur * blurScale);
  // Frosted first, then bent: the rim curves a smooth image instead of tearing sharp letters.
  const value = `blur(${frost}px) url(#${id}) saturate(var(--glass-saturate)) brightness(var(--glass-light))`;
  return { backdropFilter: value, WebkitBackdropFilter: value } as CSSProperties;
}

/** The pointer light inside `.glow` elements. Installed once for the whole app. */
export function installGlassGlow() {
  let current: HTMLElement | null = null;
  window.addEventListener(
    'pointermove',
    (event) => {
      const el = (event.target as Element | null)?.closest?.('.glow') as HTMLElement | null;
      if (current && current !== el) current = null;
      if (!el) return;
      current = el;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--glow-x', `${event.clientX - r.left}px`);
      el.style.setProperty('--glow-y', `${event.clientY - r.top}px`);
    },
    { passive: true },
  );
}

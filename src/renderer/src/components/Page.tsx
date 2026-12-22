import { useEffect, useState, type ReactNode } from 'react';
import { rgb, tintFor, type Rgb } from '@/lib/palette';

/**
 * A page, optionally tinted by its artwork: the
 * artwork's colour washes the top of the page and fades into black.
 */
export function Page({ tintUrl, children }: { tintUrl?: string; children: ReactNode }) {
  const [tint, setTint] = useState<Rgb | null>(null);
  useEffect(() => {
    setTint(null);
    if (!tintUrl) return;
    let alive = true;
    tintFor(tintUrl).then(
      (c) => alive && setTint(c),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [tintUrl]);
  return (
    <div className="relative min-h-full">
      {/* The cover itself, blurred big behind the header, fading into the page. */}
      {tintUrl && (
        <div className="pointer-events-none absolute right-0 -left-(--content-left) -top-(--titlebar-height) h-[560px] overflow-hidden [mask-image:linear-gradient(to_bottom,#000_30%,transparent)]" aria-hidden="true">
          <img src={tintUrl} alt="" className="size-full scale-125 animate-fade-in object-cover opacity-45 blur-[70px] saturate-150" />
        </div>
      )}
      <div
        className="pointer-events-none absolute right-0 -left-(--content-left) -top-(--titlebar-height) h-[600px] transition-opacity duration-700"
        style={{ opacity: tint ? 'var(--glow-strength)' : 0, background: tint ? `linear-gradient(to bottom, ${rgb(tint, 0.6)}, ${rgb(tint, 0.25)} 55%, transparent)` : undefined }}
        aria-hidden="true"
      />
      <div className="relative">{children}</div>
    </div>
  );
}

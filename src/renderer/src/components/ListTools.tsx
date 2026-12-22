import { ArrowUpDown, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Artwork } from './Artwork';
import { PlayGlyph } from './icons';
import type { Track } from '@shared/types';
import { openMenuAt } from '@/state/menu';

type Sort = 'order' | 'reverse' | 'title' | 'artist' | 'album' | 'duration';
const SORTS: { id: Sort; label: string }[] = [
  { id: 'order', label: 'Playlist order' },
  { id: 'reverse', label: 'Reverse order' },
  { id: 'title', label: 'Title' },
  { id: 'artist', label: 'Artist' },
  { id: 'album', label: 'Album' },
  { id: 'duration', label: 'Length' },
];

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const artistOf = (t: Track) => t.artists.map((a) => a.name).join(', ');

/**
 * A list's search and sort: the songs to show, in their order, and each one's place in the full list
 * (to remove the right song from a filtered or sorted list). Played as shown.
 */
export function useListTools(tracks: Track[], orderLabel = 'Playlist order') {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('order');
  const { view, places } = useMemo(() => {
    let rows = tracks.map((track, place) => ({ track, place }));
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (words.length) rows = rows.filter(({ track }) => words.every((w) => fold(`${track.title} ${artistOf(track)} ${track.album?.name ?? ''}`).includes(w)));
    const by = (key: (t: Track) => string) => (a: { track: Track }, b: { track: Track }) => fold(key(a.track)).localeCompare(fold(key(b.track)));
    if (sort === 'reverse') rows.reverse();
    else if (sort === 'title') rows.sort(by((t) => t.title));
    else if (sort === 'artist') rows.sort(by(artistOf));
    else if (sort === 'album') rows.sort(by((t) => t.album?.name ?? '\uffff'));
    else if (sort === 'duration') rows.sort((a, b) => (a.track.duration ?? 0) - (b.track.duration ?? 0));
    return { view: rows.map((r) => r.track), places: rows.map((r) => r.place) };
  }, [tracks, query, sort]);

  const label = sort === 'order' ? orderLabel : SORTS.find((s) => s.id === sort)!.label;
  const tools =
    tracks.length > 1 ? (
      <>
        <label className="flex h-8 w-[clamp(150px,22cqw,240px)] items-center gap-2 rounded-pill bg-white/8 px-3 text-secondary focus-within:bg-white/12">
          <Search size={14} className="flex-none" />
          <input
            className="min-w-0 flex-1 bg-transparent type-callout text-primary outline-none placeholder:text-tertiary"
            placeholder="Find in this list"
            aria-label="Find in this list"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
          {query && (
            <button aria-label="Clear" className="flex-none hover:text-primary" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </label>
        <button
          className="flex h-8 flex-none items-center gap-1.5 rounded-pill bg-white/8 px-3 type-callout text-secondary hover:bg-white/12 hover:text-primary"
          aria-label={`Sort: ${label}`}
          title={`Sort: ${label}`}
          onClick={(e) =>
            openMenuAt(e.currentTarget, [
              { header: 'Sort by' },
              ...SORTS.map((s) => ({ label: s.id === 'order' ? orderLabel : s.label, hint: s.id === sort ? '✓' : undefined, onSelect: () => setSort(s.id) })),
            ])
          }
        >
          <ArrowUpDown size={14} /> <span className="@max-[760px]/page:hidden">{label}</span>
        </button>
      </>
    ) : null;
  const empty = !!query && !view.length ? <p className="py-10 text-center type-body-reduced text-tertiary">No songs here match “{query}”.</p> : null;
  return { view, place: (i: number) => places[i] ?? i, tools, empty };
}

/**
 * A slim bar that pins under the toolbar once the page's header has scrolled away: the list's
 * picture, name and Play, and its search and sort, so they're never a scroll back up.
 * Put it right after the header.
 */
export function PinnedBar({ title, thumbnail, art, onPlay, children }: { title: string; thumbnail?: string; art?: ReactNode; onPlay?: () => void; children?: ReactNode }) {
  const marker = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const el = marker.current;
    if (!el) return;
    const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--titlebar-height')) || 44;
    // Pinned while the header's bottom edge is above the toolbar.
    const watch = new IntersectionObserver(([e]) => setPinned(!!e && !e.isIntersecting && e.boundingClientRect.top < top + 1), { root: el.closest('main'), rootMargin: `-${top}px 0px 0px 0px` });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <>
      <div ref={marker} aria-hidden="true" className="h-px" />
      <div className="sticky top-(--titlebar-height) z-20 h-0">
        <div
          inert={!pinned}
          className={`glass-thick mx-(--body-gutter) mt-1.5 flex h-12 items-center gap-3 rounded-[16px] pr-2 pl-1.5 transition-[opacity,translate] duration-300 ease-(--ease-out-panel) ${pinned ? 'opacity-100' : 'pointer-events-none -translate-y-2 opacity-0'}`}
        >
          {art ?? <Artwork url={thumbnail} size={36} radius="sm" className="size-9 flex-none" />}
          <span className="min-w-0 flex-1 truncate type-title-3-emphasized">{title}</span>
          {children}
          {onPlay && (
            <button className="grid size-9 flex-none place-items-center rounded-full bg-key text-(--onKeyColor) transition-[scale] hover:scale-105 active:scale-95" aria-label={`Play ${title}`} onClick={onPlay}>
              <PlayGlyph size={15} />
            </button>
          )}
        </div>
      </div>
    </>
  );
}

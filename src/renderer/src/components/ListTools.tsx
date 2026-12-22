import { ArrowUpDown, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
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
      <div className="mb-3 flex items-center justify-end gap-2">
        <label className="flex h-8 w-[min(260px,45%)] items-center gap-2 rounded-pill bg-white/8 px-3 text-secondary focus-within:bg-white/12">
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
          className="flex h-8 items-center gap-1.5 rounded-pill bg-white/8 px-3 type-callout text-secondary hover:bg-white/12 hover:text-primary"
          aria-label={`Sort: ${label}`}
          onClick={(e) =>
            openMenuAt(e.currentTarget, [
              { header: 'Sort by' },
              ...SORTS.map((s) => ({ label: s.id === 'order' ? orderLabel : s.label, hint: s.id === sort ? '✓' : undefined, onSelect: () => setSort(s.id) })),
            ])
          }
        >
          <ArrowUpDown size={14} /> {label}
        </button>
      </div>
    ) : null;
  const empty = !!query && !view.length ? <p className="py-10 text-center type-body-reduced text-tertiary">No songs here match “{query}”.</p> : null;
  return { view, place: (i: number) => places[i] ?? i, tools, empty };
}

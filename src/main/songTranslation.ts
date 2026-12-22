/*
 * English lyric translations written by people, for songs a machine translates badly (Tamil, Telugu,
 * Hindi…), from lyricstranslatezone.com through its WordPress search. translationPage.ts reads its
 * pages; this asks the site and remembers the answers.
 */
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { HumanTranslation } from '../shared/types';
import { log } from './log';
import { linePairs, postIsSong, searchTerms, songName } from './translationPage';

const SITE = 'https://lyricstranslatezone.com';
const UA = () => `Sonara/${app.getVersion()} (https://github.com/Cyberspidey617/Sonara-Music)`;

/**
 * The answers, kept on disk too, so a song's lyrics translate at once the next time, even offline. A
 * translation is kept for two months; "the site has none" for a few days, since it adds songs.
 */
const KEEP_FOUND = 60 * 24 * 60 * 60_000;
const KEEP_NONE = 3 * 24 * 60 * 60_000;
const MAX = 600;
type Kept = { found: HumanTranslation | null; at: number };
let cache: Map<string, Kept> | null = null;
const file = () => path.join(app.getPath('userData'), 'translations.json');
function kept(): Map<string, Kept> {
  if (cache) return cache;
  cache = new Map();
  try {
    const saved = JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, Kept>;
    for (const [key, value] of Object.entries(saved)) if (value && typeof value.at === 'number') cache.set(key, value);
  } catch {
    // None saved yet, or unreadable: start afresh.
  }
  return cache;
}
let saving: NodeJS.Timeout | null = null;
function save() {
  if (saving) return;
  saving = setTimeout(() => {
    saving = null;
    const all = kept();
    // The newest first, up to the cap.
    const newest = [...all.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, MAX);
    try {
      fs.writeFileSync(file(), JSON.stringify(Object.fromEntries(newest)));
    } catch (e) {
      log.warn(`couldn't save lyric translations (${e instanceof Error ? e.message : e})`);
    }
  }, 2_000);
}

interface Post {
  id: number;
  link: string;
  title: { rendered: string };
  content: { rendered: string };
}

async function ask<T>(query: string): Promise<T | null> {
  const res = await fetch(`${SITE}/wp-json/wp/v2/posts${query}`, { headers: { 'User-Agent': UA(), Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  return res.ok ? ((await res.json()) as T) : null;
}

export async function humanTranslation(title: string, artists: string[], album?: string, language?: string): Promise<HumanTranslation | null> {
  const key = `${songName(title)}\n${artists.join(',')}\n${album ?? ''}\n${language ?? ''}`;
  const known = kept().get(key);
  if (known && Date.now() - known.at < (known.found ? KEEP_FOUND : KEEP_NONE)) return known.found;
  let found: HumanTranslation | null = null;
  try {
    // By the song's name first; a name the site spells another way (Ada Bomale, Ada Bommale) is
    // found through its artists or its film. Titles only, then the one post's page.
    const tried = new Set<number>();
    search: for (const term of searchTerms(title, artists, album)) {
      const posts = await ask<Pick<Post, 'id' | 'title'>[]>(`?search=${encodeURIComponent(term)}&per_page=20&_fields=id,title`);
      for (const post of Array.isArray(posts) ? posts : []) {
        if (tried.has(post.id) || !postIsSong(post.title.rendered, title, artists, album, language)) continue;
        tried.add(post.id);
        const page = await ask<Pick<Post, 'link' | 'content'>>(`/${post.id}?_fields=link,content`);
        const pairs = page ? linePairs(page.content.rendered) : [];
        if (page && pairs.length) {
          found = { pairs, url: page.link, source: 'lyricstranslatezone.com' };
          break search;
        }
      }
    }
  } catch (e) {
    log.warn(`lyric translation lookup failed: ${e instanceof Error ? e.message : e}`);
    // Not remembered: tried again next time. Offline, an older answer still serves.
    return known?.found ?? null;
  }
  kept().set(key, { found, at: Date.now() });
  save();
  return found;
}

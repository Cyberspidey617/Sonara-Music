/*
 * Whether a video is the same recording as a song: the title with its packaging taken off ("(From
 * …)", "Official Video", "Artist - "), the take it is (remix, live, cover…, which must agree both
 * ways), the song's artist credited on the video, and a length near the song's (a music video can run
 * longer for its story, never far shorter). Strict on purpose: no video is better than the wrong one.
 */

export interface MatchTarget {
  title: string;
  artists: string[];
  /** Seconds. */
  duration?: number;
  /** The release it's on, when known: tells same-titled releases apart. */
  album?: string;
  /** Explicit or clean edition, when known. */
  explicit?: boolean;
}

export interface MatchCandidate {
  title: string;
  artists: string[];
  duration?: number;
  album?: string;
  explicit?: boolean;
}

/** Hiragana and katakana to Hepburn romaji, so コイコガレ finds Koi Kogare (and the other way). */
const KANA: Record<string, string> = {};
(() => {
  const rows = 'a i u e o|ka ki ku ke ko|sa shi su se so|ta chi tsu te to|na ni nu ne no|ha hi fu he ho|ma mi mu me mo|ya  yu  yo|ra ri ru re ro|wa   wo|ga gi gu ge go|za ji zu ze zo|da ji zu de do|ba bi bu be bo|pa pi pu pe po'.split('|');
  const kana = 'あいうえお|かきくけこ|さしすせそ|たちつてと|なにぬねの|はひふへほ|まみむめも|や ゆ よ|らりるれろ|わ  を|がぎぐげご|ざじずぜぞ|だぢづでど|ばびぶべぼ|ぱぴぷぺぽ'.split('|');
  rows.forEach((r, i) => {
    const sounds = r.split(' ');
    [...kana[i]!].forEach((k, j) => k !== ' ' && sounds[j] && (KANA[k] = sounds[j]!));
  });
  Object.assign(KANA, { ん: 'n', ゔ: 'vu', ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o' });
})();
const SMALL_Y: Record<string, string> = { ゃ: 'ya', ゅ: 'yu', ょ: 'yo' };

/** The romaji reading of any kana in [text]; other characters are kept. */
export function romajiOf(text: string): string {
  // Katakana to hiragana first (same table).
  const hira = [...text].map((c) => (c >= 'ァ' && c <= 'ヶ' ? String.fromCharCode(c.charCodeAt(0) - 0x60) : c));
  let out = '';
  for (let i = 0; i < hira.length; i++) {
    const c = hira[i]!;
    const next = hira[i + 1] ?? '';
    if (c === 'っ') {
      // A doubled consonant: the next sound's first letter twice.
      const n = KANA[next];
      if (n) out += n[0] === 'c' ? 't' : n[0];
      continue;
    }
    if (c === 'ー') continue;
    const base = KANA[c];
    if (base && SMALL_Y[next]) {
      // きゃ → kya, しゃ → sha, ちゃ → cha, じゃ → ja.
      const stem = base.endsWith('i') ? base.slice(0, -1) : base;
      out += (/(sh|ch|j)$/.test(stem) ? stem + SMALL_Y[next]!.slice(1) : stem + SMALL_Y[next]);
      i++;
      continue;
    }
    out += base ?? c;
  }
  return out;
}

const CJK = /[぀-ヿ㐀-鿿가-힯]/;
const LATIN = /[a-z]/;

/** Words that make a listing a different recording, not a different listing of the same one. */
const VERSION_WORDS = new Set([
  'remix', 'remixes', 'rmx', 'refix', 'flip', 'bootleg', 'mashup', 'medley',
  'live', 'concert', 'unplugged', 'acoustic', 'instrumental', 'karaoke',
  'vocals', 'vocal', 'acapella', 'acappella', 'backing', 'stems', 'stem',
  'cover', 'demo', 'reprise', 'remake', 'rework', 'extended', 'edit',
  'version', 'mix', 'dub', 'vip', 'session', 'sessions',
  'sped', 'slowed', 'reverb', 'nightcore', 'lofi', 'orchestral', 'symphonic',
  'part', 'pt', 'chapter', 'reprised', 'unreleased', 'teaser', 'trailer', 'shorts', 'short',
]);
/** A different performance or a cut-down: never the song's video when the song's own title doesn't say so. */
const OTHER_TAKE = /\b(live|concert|unplugged|acoustic|instrumental|karaoke|cover|remix|reprise|slowed|sped|reverb|mashup|medley|teaser|trailer|promo|glimpse)\b/g;
/**
 * Whether a video's own title (as its uploader wrote it: YouTube Music can list "Song - Live" as
 * just "Song") names a take the song's title doesn't.
 */
export function otherTake(videoTitle: string, songTitle: string): boolean {
  const song = songTitle.toLowerCase();
  return [...videoTitle.toLowerCase().matchAll(OTHER_TAKE)].some(([w]) => !new RegExp(`\\b${w}\\b`).test(song));
}
/** Version words that count even bare at the end of a title ("Song Instrumental"). */
const TRAILING_TAKES = new Set(['instrumental', 'karaoke', 'acapella', 'acappella', 'remix', 'rmx', 'nightcore']);
/** Asides that read like a version but describe the ordinary release. */
const NEUTRAL_SEGMENTS = new Set([
  'albumversion', 'originalversion', 'originalmix', 'singleversion', 'radioversion', 'radioedit',
  'stereoversion', 'monoversion', 'studioversion', 'fullversion', 'standardversion', 'explicitversion',
  'deluxeversion', 'originaltrack', 'officialvideoversion', 'videoversion',
]);
/** Labels an upload hangs on the end of a title. */
const TRAILING_NOISE = new Set(['song', 'songs', 'video', 'audio', 'lyrics', 'lyric', 'lyrical', 'official', 'full', 'hd', 'hq', '4k', '8k', 'mp3', 'ost', 'soundtrack', 'mv']);
const NOISE_WORDS = new Set(['official', 'video', 'audio', 'lyrics', 'lyric', 'lyrical', 'visualizer', 'song', 'songs', 'full', 'music', 'the', 'and', 'from', 'feat', 'ft', 'featuring', 'with', 'new', 'latest', 'hd', 'hq', '4k', '8k', 'mv']);
const ARTIST_SEPARATORS = /\s*(?:[,&/;·|、，×]|\band\b|\bx\b|\bvs\.?|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b)\s*/;

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    // Recomposed, so kana keep their voicing marks (が stays が).
    .normalize('NFC')
    .replace(/[“”«»„]/g, '"')
    .replace(/[‘’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
const tokens = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export interface TitleParts {
  /** The title proper, compared exactly. */
  core: string;
  /** The takes it is (remix, live…), compared exactly both ways. */
  versions: Set<string>;
  /** Everything else that was in brackets: only a tie-break. */
  context: Set<string>;
  /** Each part of a "Film - Song | Cast" title, for when the song isn't the part the parse kept. */
  parts: string[];
}

function artistNames(credit: string): string[] {
  return normalize(credit)
    .replace(/\s*-\s*topic$/, '')
    .replace(/vevo$/, '')
    .split(ARTIST_SEPARATORS)
    .map((a) => tokens(a.replace(/^the\s+/, '')).join(' '))
    .filter((a) => a.length > 1);
}

/** The same name, however spaced or dotted ("A.R. Rahman", "AR Rahman"): a channel that merely contains it ("Kajal Arijit Singh") is someone else. */
const sameArtist = (a: string, b: string) => a.replace(/ /g, '') === b.replace(/ /g, '');

function isArtistName(text: string, artists: string[]): boolean {
  const t = tokens(normalize(text)).join(' ');
  if (!t) return false;
  const names = artists.flatMap(artistNames);
  return names.some((n) => sameArtist(n, t)) || t.split(/\s*(?:,|&| x | and | feat | ft )\s*/).every((part) => names.some((n) => sameArtist(n, part)));
}

function classify(segment: string, versions: Set<string>, context: Set<string>) {
  const words = tokens(segment);
  if (NEUTRAL_SEGMENTS.has(words.join(''))) return;
  // "feat. Someone" in brackets says who sings, not what take it is.
  if (/^(feat|ft|featuring|with|prod)\b/.test(words[0] ?? '')) return;
  // "From …" names the film or album ("From "OM Chapter 1""): context, never a take.
  if (words[0] === 'from') {
    for (const w of words.slice(1)) if (!NOISE_WORDS.has(w)) context.add(w);
    return;
  }
  for (const w of words) {
    if (VERSION_WORDS.has(w)) versions.add(w === 'remixes' ? 'remix' : w === 'rmx' ? 'remix' : w === 'pt' ? 'part' : w);
    else if (!NOISE_WORDS.has(w)) context.add(w);
  }
}

export function parseTitle(raw: string, artists: string[] = []): TitleParts {
  const versions = new Set<string>();
  const context = new Set<string>();
  let text = normalize(raw);
  const bracketed = /[([{【「]([^)\]}】」]*)[)\]}】」]/;
  for (let i = 0; i < 3 && bracketed.test(text); i++) {
    text = text.replace(new RegExp(bracketed, 'g'), (_, inner: string) => {
      classify(inner, versions, context);
      return ' ';
    });
  }
  // An unclosed bracket: the rest is an aside.
  const open = text.search(/[([{]/);
  if (open >= 0) {
    classify(text.slice(open), versions, context);
    text = text.slice(0, open);
  }
  // Every part between dashes and bars, as a title of its own ("Film - Song Video Song | Cast").
  const parts = text
    .split(/\s+[-–—|]\s+|\s*\|\s*/)
    .map((part) => {
      const words = tokens(part.replace(/\s(feat|ft|featuring)\.?\s.*$/, ' '));
      while (words.length > 1 && TRAILING_NOISE.has(words.at(-1)!)) words.pop();
      return words.filter((w) => w !== 'and').join(' ');
    })
    .filter(Boolean);
  // "Artist - Song", "Song - From Film", "Song | Artist | Label": keep the part that's the song.
  for (let i = 0; i < 3; i++) {
    const dash = text.match(/\s+[-–—|]\s+|\s*\|\s*/);
    if (!dash || dash.index === undefined) break;
    const head = text.slice(0, dash.index);
    const tail = text.slice(dash.index + dash[0].length);
    if (isArtistName(head, artists)) {
      classify(head, new Set(), context);
      text = tail;
    } else {
      classify(tail, versions, context);
      text = head;
    }
  }
  text = text.replace(/\s(feat|ft|featuring)\.?\s.*$/, ' ');
  const words = tokens(text);
  while (words.length > 1 && TRAILING_NOISE.has(words.at(-1)!)) words.pop();
  while (words.length > 1 && TRAILING_TAKES.has(words.at(-1)!)) versions.add(words.pop()!);
  return { core: words.filter((w) => w !== 'and').join(' '), versions, context, parts };
}

/**
 * Official channels of record labels, film studios and broadcasters, whose uploads of their own
 * songs count like the artist's own: they're credited to the channel, and a video with its intro
 * runs longer than the song.
 */
const TRUSTED_LABELS =
  /\b(vevo|t[ -]?series|saregama( (tamil|telugu|malayalam|music))?|sony music( (south|india|india vevo|entertainment))?|zee music( (company|south))?|tips (music|official|films)|yrf|yash raj films|eros now music|speed records|desi melodies|white hill music|think music( india)?|aditya music|lahari music|muzik ?247|satyam audios|manorama music|mango music|times music|junglee music|sun tv|sun music|sun pictures|sun nxt|divo music|think originals|lyca productions|wunderbar films|goldmines|shemaroo|universal music|warner music|atlantic records|columbia records|interscope|republic records|capitol records|def jam|island records|rca records|epic records|hybe labels|smtown|jyp entertainment|yg entertainment|1thek|stone music|coke studio|trend music|u1 records|vels film|madras talkies|lahari|anand audio|saregama south)\b/;

/** A channel named like a record label, film studio or broadcaster. */
const LABEL_CHANNEL = /\b(music|musics|records|recordings|tv|pictures|films|studios|entertainment|productions|vevo|series|official|label|audio)\b/;

const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/** What to search for: the title without its packaging, with the artist, then without. */
export function queriesFor(target: MatchTarget): string[] {
  const p = parseTitle(target.title, target.artists);
  const title = [p.core, ...p.versions].join(' ').trim();
  if (!title) return [];
  const artist = target.artists.flatMap(artistNames)[0] ?? '';
  const out = artist ? [`${title} ${artist}`, title] : [title];
  // The title in the other script, without the artist: a kana title never meets its romaji-filed
  // video otherwise (and the other way round).
  const latin = romajiOf(title).trim();
  if (CJK.test(title) && latin !== title && !CJK.test(latin)) out.push(latin);
  return [...new Set(out)];
}

/** A title and its translation: one core written as the other's bracketed aside, across scripts. */
function translationMatch(a: TitleParts, b: TitleParts): boolean {
  const crosses = (x: string, y: string) => (CJK.test(x) && !LATIN.test(x) && LATIN.test(y)) || (CJK.test(y) && !LATIN.test(y) && LATIN.test(x));
  if (!crosses(a.core, b.core)) return false;
  const words = (p: TitleParts) => [...p.context].join(' ');
  return words(b).includes(a.core) || words(a).includes(b.core);
}

const albumKey = (album?: string) => (album ? tokens(normalize(album)).filter((w) => !['album', 'deluxe', 'edition', 'expanded', 'remaster', 'remastered', 'version', 'explicit', 'clean', 'bonus', 'anniversary', 'from', 'the', 'original', 'motion', 'picture', 'soundtrack'].includes(w)).join(' ') : '');

/** How sure [candidate] is the same recording as [target], or null when it isn't. */
export function matchScore(candidate: MatchCandidate, target: MatchTarget): number | null {
  const want = parseTitle(target.title, target.artists);
  const got = parseTitle(candidate.title, candidate.artists);
  if (!want.core || !got.core) return null;
  // The song as any part of a "Film - Song | Cast" title, when the parse kept another part.
  const inParts = got.parts.some((part) => part === want.core || (want.core.length > 3 && part.startsWith(want.core + ' ')));
  const titleOk =
    want.core === got.core ||
    inParts ||
    // Same word in another script: katakana and romaji meet by their reading.
    romajiOf(want.core).replace(/ /g, '') === romajiOf(got.core).replace(/ /g, '') ||
    translationMatch(want, got) ||
    (Math.min(want.core.length, got.core.length) > 3 && (want.core.includes(got.core) || got.core.includes(want.core)));
  if (!titleOk) return null;
  if (!sameSet(want.versions, got.versions)) return null;
  // A take named in the middle of a title ("Song Live Pune 2023") counts too, unless the song's own title has it.
  const wantWords = new Set(want.core.split(' '));
  if (got.core.split(' ').some((w) => VERSION_WORDS.has(w) && !wantWords.has(w))) return null;
  // A number the song's title doesn't have is another song ("Mayavi 2.0" isn't "Mayavi"), unless it's
  // part of the film's or album's name ("Aashiqui 2: Tum Hi Ho").
  const releaseTokens = new Set([...want.context, ...albumKey(target.album).split(' '), ...tokens(normalize(target.album ?? ''))]);
  if (got.core.split(' ').some((w) => /^\d+$/.test(w) && !wantWords.has(w) && !releaseTokens.has(w))) return null;

  const wantNames = target.artists.flatMap(artistNames);
  const gotNames = candidate.artists.flatMap(artistNames);
  const titleWords = tokens(normalize(candidate.title)).join(' ');
  // The video must be credited to the song's artist: a name in a fan upload's title doesn't count.
  const exact = wantNames.some((w) => gotNames.includes(w));
  const titleSet = new Set(titleWords.split(' '));
  const namesArtist = wantNames.some((w) => titleWords.includes(w) || w.split(' ').some((part) => part.length > 4 && titleSet.has(part)));
  // A trusted label's own upload counts like the artist's, when its title names the film (the
  // song's "From …", or its album) or one of its artists: so it's that song, not another of the label's.
  const releaseWords = [...want.context, ...albumKey(target.album).split(' ')];
  const namesRelease = releaseWords.some((w) => w.length > 3 && titleSet.has(w));
  const byLabel = TRUSTED_LABELS.test(gotNames.join(' ')) && (namesArtist || namesRelease);
  const shared = exact || byLabel || wantNames.some((w) => gotNames.some((g) => sameArtist(w, g)));
  const drift = target.duration && candidate.duration ? Math.abs(target.duration - candidate.duration) : null;
  // Credited to someone else: only a label's or broadcaster's own upload (its channel named like one),
  // naming the song's artist in its title, and running the same length within a few seconds (the
  // same master, give or take a breath of silence at either end). A re-upload by anyone else is the
  // audio on a still picture, or a cover.
  if (!shared) {
    if (drift === null || drift > 3) return null;
    if (!LABEL_CHANNEL.test(gotNames.join(' '))) return null;
    // By name or by either part of it ("Anirudh" for Anirudh Ravichander).
    if (!namesArtist) return null;
  }
  let durationScore = 0;
  if (drift !== null) {
    // The video plays with its own sound, so a long story before or after the song is fine (a music
    // video can run twice the song); far longer than that isn't the same piece.
    if (drift > Math.max(180, (target.duration ?? 0) * 1.5)) return null;
    // A film's video is often a shorter cut of the song (6 minutes on the album, under 4 in the film),
    // but under half of it is a promo, not the song.
    if (candidate.duration! < target.duration! * 0.5) return null;
    // Small: of the videos that are the song, the most watched should win, not the one cut to its length.
    durationScore = drift <= 30 ? 5 : 0;
  }
  // The explicit and the clean edition aren't the same recording.
  if (target.explicit !== undefined && candidate.explicit !== undefined && target.explicit !== candidate.explicit) return null;
  const contextShared = [...want.context].some((w) => got.context.has(w) || titleWords.includes(w)) ? 20 : 0;
  // The same release breaks ties between same-titled ones.
  const albumShared = albumKey(target.album) && albumKey(target.album) === albumKey(candidate.album) ? 35 : 0;
  return 100 + (exact ? 25 : shared ? 10 : -30) + durationScore + (inParts && want.core !== got.core ? -5 : 0) + contextShared + albumShared + (want.core === got.core ? 10 : 0);
}

// What a search result is, before whether it is the song: rules youtube.ts applies to each candidate.

/**
 * What YouTube Music's own label on a video is worth. Its official music video (marked so by the
 * artist or label) wins a tie with an upload of the same song, but only a tie: labels' own famous
 * videos often come marked uploads, and a dub marked official mustn't beat the original with ten
 * times its views. The song's audio is no music video (null). A video marked a podcast episode can
 * be a label's own, so it's judged like an upload.
 */
export const OFFICIAL_VIDEO_BONUS = 10;
export function videoTypeScore(type: string | undefined): number | null {
  if (type === 'MUSIC_VIDEO_TYPE_OMV') return OFFICIAL_VIDEO_BONUS;
  if (type === 'MUSIC_VIDEO_TYPE_ATV') return null;
  return 0;
}

/** Not a music video: a lyric video, the audio on a still picture, a fan edit, a clip. */
export const NOT_A_VIDEO = /\b(lyrics?|lyrical|audio|visuali[sz]er|jukebox|bass boosted|lofi|tutorial|status|whatsapp|shorts?|teaser|trailer|promo|glimpse|eclipsa|8d|reaction|making of|subs?|subtitles?|subbed|translations?|traduction|tradução|traducida|letra|legendado)\b|แปล|中字|歌詞/;
/** Official, but not the music video: a lyric video or a visualizer (a new song's stopgap). */
export const LYRIC_LIKE = /\b(lyrics?|lyrical|visuali[sz]er)\b/;
/** Uploaded within about three months ("3 weeks ago", "8d ago", "2mo ago"): a new song. */
export const RECENT = /\b(\d+\s*(seconds?|minutes?|hours?|days?|weeks?|[smhdw])|[1-3]\s*(months?|mo))\s*ago\b/i;
/** Fewer views than this is a stray re-upload, not the official video (when the count is known). */
export const FEW_VIEWS = 1000;
export const fewViews = (views: number) => views > 0 && views < FEW_VIEWS;

/** Views from a label like "417M views" or "1,234,567 views"; 0 when it doesn't say. */
export function parseViews(text: string): number {
  const m = text.match(/([\d.,]+)\s*([KMB])?\s*views?\b/i);
  if (!m) return 0;
  const n = Number(m[1]!.replace(/,/g, ''));
  return Number.isFinite(n) ? n * ({ K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? '').toUpperCase() as 'K' | 'M' | 'B'] ?? 1) : 0;
}
/** Of the videos that are the song, the most watched is the official one: a few points per tenfold. */
export const popularity = (views: number) => (views > 0 ? Math.round(Math.log10(views) * 12) : 0);

/** Narrower than this (width / height) is a cover held still, not a picture worth showing. */
export const MIN_VIDEO_ASPECT = 1.2;
/**
 * Fewer average H.264 bits per pixel than this is a still picture over the song (those run near
 * 0.1; a real video, even a quiet one, several times that).
 */
export const MIN_MOTION_BITS = 0.2;

/** A video's stream, as far as judging its picture goes. */
export interface VideoFrame {
  width: number;
  height: number;
  mime_type?: string;
  average_bitrate?: number;
}

/**
 * Whether a video's picture isn't worth showing: a cover held still (narrower than a video frame), or
 * a picture that never moves. That compresses to almost nothing: judged on the H.264 stream (the same
 * codec at every video, so the numbers compare), by its average bits for each pixel. No frames: no
 * evidence either way, so it's shown.
 */
export function stillOrNarrow(frames: VideoFrame[]): boolean {
  if (!frames.length) return false;
  const biggest = frames.reduce((a, b) => (b.height > a.height ? b : a));
  if (biggest.width / biggest.height < MIN_VIDEO_ASPECT) return true;
  const avc = frames.filter((f) => /avc1/.test(String(f.mime_type)) && Number(f.average_bitrate) > 0);
  if (!avc.length) return false;
  const top = avc.reduce((a, b) => (b.height > a.height ? b : a));
  return Number(top.average_bitrate) / (top.width * top.height) < MIN_MOTION_BITS;
}

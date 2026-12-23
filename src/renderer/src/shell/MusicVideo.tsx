import { useEffect, useRef, useState } from 'react';
import type { VideoFit } from '@shared/types';
import { api } from '@/lib/api';
import { useLibrary } from '@/state/library';
import { getPlayhead, listeningVolume, playbackSpeed, setSongSilenced, setVideoClock, usePlayer, videoEnded } from '@/state/player';

/** The picture against its clock: drift the eye can't see. */
const SETTLED = 0.03;
/** The picture against its clock: past this, lips visibly don't match. */
const PICTURE_JUMP = 0.25;
/** A picture ahead by up to this holds still until its clock catches up (jumping back would reload it). */
const HOLD_MAX = 4;
/** A jump gets this long to load before the picture is moved again. */
const LOAD_TIMEOUT = 6000;

/**
 * A song's music video over the full-screen player.
 *
 * The song is the clock: play, pause and seek act on it, and it keeps playing (with lyrics and
 * progress). A video as long as the song is silent and follows the song, which is heard. Any other
 * video plays its own sound (as its own stream) and the song goes on silently.
 *
 * The picture follows its clock (the video's sound, or the song) as a video player would:
 *  - a small drift is closed within a second or two by playing a little faster or slower;
 *  - a real gap is jumped, aiming ahead by as long as the last jump took to load, and the picture is
 *    then left alone until it has loaded (jumping again before that is what made it stall);
 *  - a picture that arrives early holds still until the clock catches up, instead of jumping back.
 * The video's sound waits whenever the picture is loading (after a seek, or if it buffers), and the
 * two start again together, from the picture's moment.
 */
export function MusicVideo({
  active,
  url,
  audioUrl,
  fit,
  timeMap,
  pictureHidden = false,
  onSize,
  onError,
  onClose,
}: {
  /** On screen; hidden, it stays loaded but paused, so showing it again is instant. */
  active: boolean;
  url: string;
  /** The video's own sound, as a stream of its own; null to hear the song. */
  audioUrl: string | null;
  fit: VideoFit;
  /** YouTube Music's line-up of song and video (song-time → video-time stretches), when it gave one. */
  timeMap?: { from: number; to: number; length: number }[];
  /** The full-screen player is closed: the sound goes on, the picture rests (and catches up when it opens). */
  pictureHidden?: boolean;
  /** The picture's real height, once it's known and whenever it changes. */
  onSize?: (url: string, height: number) => void;
  onError?: () => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const startAt = useRef(0);
  const playing = usePlayer((s) => s.status === 'playing');
  const [ratio, setRatio] = useState(16 / 9);
  // Read by the loop, which outlives a render.
  const hiddenRef = useRef(pictureHidden);
  hiddenRef.current = pictureHidden;

  useEffect(() => {
    const v = video.current;
    const a = audioUrl ? audio.current : null;
    if (!v) return;
    if (!active) {
      v.pause();
      a?.pause();
      return;
    }
    const songPlaying = () => usePlayer.getState().status === 'playing';
    // The picture loading holds the sound back, except while it's unseen (the sound goes on alone).
    const loading = () => !hiddenRef.current && (v.seeking || v.readyState < 3);
    let jumpedAt = 0;
    // How far ahead a jump aims: the time the last one took to load (a guess at first).
    let lead = 0.5;
    let holding = false;

    // Where the song was when the video opened: the video starts there.
    startAt.current = getPlayhead();
    const onCanPlay = () => {
      if (!jumpedAt) return;
      lead = Math.min(3, Math.max(0.2, (performance.now() - jumpedAt) / 1000 + 0.15));
      jumpedAt = 0;
    };
    // A video with its own sound is the song from here on (see VideoClock): the song isn't heard while it
    // loads either, and when it ends, the next song plays.
    if (a && !a.error) setSongSilenced('video', true);
    const onEnded = () => {
      setSongSilenced('video', false);
      videoEnded();
    };
    v.addEventListener('canplay', onCanPlay);
    a?.addEventListener('ended', onEnded);

    const moveTo = (to: number) => {
      v.currentTime = Math.max(0, Math.min(to, (v.duration || Infinity) - 0.1));
      v.playbackRate = playbackSpeed();
      jumpedAt = performance.now();
    };
    /** Keeps the picture with a clock: by speed when close, holding still when ahead, jumping when far. */
    const follow = (clock: number, limit: number, want: boolean) => {
      const off = v.currentTime - clock;
      if (holding) {
        if (!want || off <= SETTLED) {
          holding = false;
          if (want) void v.play().catch(() => undefined);
        } else if (off > HOLD_MAX) {
          holding = false;
          moveTo(clock + lead);
        }
      } else if (off > limit && off <= HOLD_MAX && !loading()) {
        holding = true;
        v.playbackRate = playbackSpeed();
        v.pause();
      } else if (Math.abs(off) > limit) moveTo(clock + lead);
      else if (Math.abs(off) > SETTLED) v.playbackRate = playbackSpeed() * Math.min(1.15, Math.max(0.85, 1 - off * 0.6));
      else if (v.playbackRate !== playbackSpeed()) v.playbackRate = playbackSpeed();
    };

    // Where you seeked to, for a video with its own sound to go to.
    let target: number | null = null;
    if (a)
      setVideoClock({
        time: () => target ?? (a.readyState >= 1 ? a.currentTime : startAt.current),
        duration: () => a.duration || v.duration,
        seek: (seconds) => {
          target = seconds;
          a.pause();
        },
      });

    const mapped = (t: number): number | null => {
      if (!timeMap?.length) return t;
      const seg = timeMap.find((s) => t >= s.from && t < s.from + s.length);
      return seg ? seg.to + (t - seg.from) : null;
    };
    let timer = 0;
    const tick = () => {
      const now = performance.now();
      const song = getPlayhead();
      const want = songPlaying();
      const settling = jumpedAt !== 0 && loading() && now - jumpedAt < LOAD_TIMEOUT;

      if (a) {
        // A video with its own sound runs on its own time, as any video does: the song (silent) only
        // matters when you move it, and then the video goes to the same point.
        // Seeks reach a video with its own sound through its clock (seek → target), not as jumps in
        // the song, which is silent and no longer the clock.
        if (target !== null && !settling && v.readyState >= 1) {
          if (Math.abs(v.currentTime - target) > PICTURE_JUMP) moveTo(target + lead);
          if (a.readyState >= 1) a.currentTime = target; // so the clock reads the new place meanwhile
          target = null;
        }
        if (holding && a.paused) {
          // Nothing to wait for while the sound is stopped.
          holding = false;
          if (want) void v.play().catch(() => undefined);
        }
        if (!want || a.ended) {
          if (!a.paused) a.pause();
        } else if (!a.paused && loading() && !holding) {
          a.pause(); // the picture is loading: the sound waits for it
        } else if (a.paused && target === null && !settling && !loading()) {
          a.currentTime = v.currentTime; // start together, from the picture's moment
          void a.play().catch(() => undefined);
        }
        if (a.playbackRate !== playbackSpeed()) a.playbackRate = playbackSpeed();
        // The picture follows its own sound (resting, unseen, while the player is closed).
        if (hiddenRef.current) {
          if (!v.paused) v.pause();
        } else if (!a.paused && !a.seeking && a.readyState >= 2 && !settling) follow(a.currentTime, PICTURE_JUMP, want);
      } else if (!settling && Number.isFinite(song) && v.readyState >= 1) {
        // A video in time with the song follows the song, which is heard; through YouTube Music's map
        // when it gave one (an intro or a scene the song doesn't have is skipped, and the picture
        // holds still over song the video doesn't have).
        const at = mapped(song);
        if (hiddenRef.current) {
          if (!v.paused) v.pause();
        } else if (at === null) {
          if (!v.paused) v.pause();
        } else follow(at, 0.4, want);
      }
      timer = window.setTimeout(tick, 100);
    };
    tick();
    return () => {
      window.clearTimeout(timer);
      v.removeEventListener('canplay', onCanPlay);
      a?.removeEventListener('ended', onEnded);
      setSongSilenced('video', false);
      if (a) setVideoClock(null);
    };
  }, [url, audioUrl, active, timeMap]);

  // Plays and pauses with the song (the video's own sound is started by the loop above, with the picture).
  useEffect(() => {
    const v = video.current;
    if (v) {
      if (playing && active && !pictureHidden) void v.play().catch(() => undefined);
      else v.pause();
    }
    if (!playing || !active) audio.current?.pause();
  }, [playing, url, audioUrl, active, pictureHidden]);

  // The video's sound as loud as the song: your volume, and, with "Same loudness for every song" on,
  // turned down by YouTube's loudness figure for it, as the song is.
  useEffect(() => {
    let gain = 1;
    const apply = () => {
      const level = listeningVolume() * gain;
      if (audio.current) audio.current.volume = level;
    };
    apply();
    let alive = true;
    const soundId = audioUrl?.match(/track\/([\w-]{11})/)?.[1];
    if (soundId && useLibrary.getState().settings.normalize) {
      // Known once its stream is found, a moment after it starts loading.
      const ask = (tries: number) =>
        void api.streamInfo(soundId).then((info) => {
          if (!alive) return;
          if (typeof info?.loudnessDb === 'number') {
            gain = info.loudnessDb > 0 ? Math.pow(10, -info.loudnessDb / 20) : 1;
            apply();
          } else if (tries > 0) window.setTimeout(() => ask(tries - 1), 700);
        }, () => undefined);
      ask(8);
    }
    const stop = usePlayer.subscribe((s, before) => {
      if (s.volume !== before.volume || s.muted !== before.muted) apply();
    });
    return () => {
      alive = false;
      stop();
    };
  }, [audioUrl]);

  // Esc closes the video first, before the full-screen player itself (not while it's closed).
  useEffect(() => {
    if (!active || pictureHidden) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, active, pictureHidden]);

  // The picture keeps its own shape: a box of its ratio, as large as the size allows.
  const scale = fit === '75' ? 0.75 : fit === '50' ? 0.5 : 1;
  const box = fit === 'fill' ? { width: '100%', height: '100%' } : { width: `min(${scale * 100}vw, ${scale * 100}vh * ${ratio})`, aspectRatio: String(ratio) };

  return (
    // Above everything in the player (the lyrics panel's controls too), under its top strip.
    <div
      className={`absolute inset-0 z-20 grid place-items-center bg-black transition-opacity duration-300 ${active ? '' : 'pointer-events-none opacity-0'}`}
      aria-hidden={!active}
      onClick={() => usePlayer.getState().togglePlay()}
    >
      <video
        ref={video}
        src={url}
        muted
        playsInline
        preload="auto"
        className={`${fit === 'fill' ? 'object-cover' : 'object-contain'} ${scale < 1 ? 'rounded-[18px] shadow-[0_24px_80px_rgb(0_0_0/0.6)]' : ''} transition-[width] duration-300`}
        style={box}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (v.videoWidth && v.videoHeight) setRatio(v.videoWidth / v.videoHeight);
          v.currentTime = startAt.current + 0.35;
          if (v.videoHeight) onSize?.(url, v.videoHeight);
        }}
        onResize={(e) => {
          const v = e.currentTarget;
          if (!v.videoWidth || !v.videoHeight) return;
          setRatio(v.videoWidth / v.videoHeight);
          onSize?.(url, v.videoHeight);
        }}
        onError={onError}
      />
      {audioUrl && (
        <audio ref={audio} src={audioUrl} preload="auto" onError={() => setSongSilenced('video', false)} />
      )}
    </div>
  );
}

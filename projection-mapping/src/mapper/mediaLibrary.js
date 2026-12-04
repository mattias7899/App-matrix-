/**
 * mediaLibrary.js — the images and videos used by the 2D mapper, at run time.
 *
 *  - one <video>/<img> element per media file, shared by every surface that shows it (two
 *    surfaces with the same clip therefore always show the same frame);
 *  - videos loop, start muted (browsers only autoplay muted video) and are played / paused
 *    together: one global play state, plus "restart all" to bring them back in sync;
 *  - files come from an <input type=file> or, after a reload, from IndexedDB (mediaStore.js);
 *  - every entry has a status the UI and the renderer can show:
 *      loading · ready · missing (not in this browser) · error (cannot be decoded).
 */

import { putMedia, getMedia } from '../storage/mediaStore.js';

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'];
const VIDEO_EXT = ['mp4', 'm4v', 'webm', 'mov', 'ogv', 'ogg', 'mkv'];
const LOAD_TIMEOUT_MS = 20000;

/** 'image' | 'video' | null from MIME type or file extension. */
export function mediaKind(file) {
  const type = (file.type || '').toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  const ext = (file.name || '').toLowerCase().split('.').pop();
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (VIDEO_EXT.includes(ext)) return 'video';
  return null;
}

export const MEDIA_ACCEPT = [...IMAGE_EXT, ...VIDEO_EXT].map((e) => `.${e}`).join(',') + ',image/*,video/*';

function newMediaId() {
  return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function videoErrorText(video) {
  const code = video.error ? video.error.code : 0;
  if (code === 4 || code === 3) {
    return 'Dit videoformaat of deze codec wordt niet ondersteund door deze browser. Probeer MP4 (H.264) of WebM (VP8/VP9).';
  }
  return 'De video kon niet worden geladen.';
}

export class MediaLibrary {
  /**
   * @param {{onChange?:()=>void, onNotice?:(msg:string, kind?:string)=>void}} [o]
   */
  constructor({ onChange = () => {}, onNotice = () => {} } = {}) {
    this.entries = new Map(); // id → entry
    this.onChange = onChange;
    this.onNotice = onNotice;
    this.playing = true; // global play state of all videos
    this.active = false; // false while the 3D mode is shown: everything paused
    this.wanted = new Set(); // ids used by the current document
    this.muted = new Map(); // id → muted, as the document wants it
  }

  get(id) {
    return this.entries.get(id) || null;
  }

  /* ------------------------------------------------------------------ loading */

  /**
   * Adds a file chosen by the user: decodes it (throws a readable error when that fails) and
   * stores it in IndexedDB. @returns {Promise<object>} media entry for the document
   */
  async addFile(file) {
    const kind = mediaKind(file);
    if (!kind) throw new Error(`“${file.name}” is geen afbeelding of video. Gebruik bijvoorbeeld .png, .jpg, .mp4 of .webm.`);
    const id = newMediaId();
    const entry = await this.load(id, file, kind, file.name);
    if (entry.status === 'error') {
      this.release(id);
      throw new Error(entry.error);
    }
    const persistent = await putMedia(id, file, { name: file.name, type: file.type });
    if (!persistent) this.onNotice(`“${file.name}” is te groot om in de browser te bewaren — na herladen moet je het opnieuw kiezen.`, 'warn');
    return {
      id,
      name: file.name,
      kind,
      mime: file.type || '',
      size: file.size,
      width: entry.width,
      height: entry.height,
      duration: entry.duration,
      muted: true,
    };
  }

  /** Replaces the file behind an existing media id (re-linking missing media). */
  async relink(id, file, kind) {
    const k = mediaKind(file);
    if (k !== kind) throw new Error(`Kies een ${kind === 'video' ? 'video' : 'afbeelding'} om “${this.get(id)?.name || id}” te vervangen.`);
    this.release(id);
    const entry = await this.load(id, file, k, file.name);
    if (entry.status === 'error') throw new Error(entry.error);
    await putMedia(id, file, { name: file.name, type: file.type });
    return entry;
  }

  /**
   * Makes the library follow the document: loads media from IndexedDB when needed, applies the
   * mute flags and plays only what is used.
   * @param {object[]} media  doc.media
   */
  sync(media) {
    this.wanted = new Set(media.map((m) => m.id));
    for (const m of media) {
      this.muted.set(m.id, m.muted !== false);
      if (!this.entries.has(m.id)) this.restore(m);
    }
    this.applyPlayback();
  }

  async restore(m) {
    const entry = { id: m.id, kind: m.kind, name: m.name, status: 'loading', element: null, url: null, width: m.width || 0, height: m.height || 0, duration: m.duration || 0, error: '' };
    this.entries.set(m.id, entry);
    const rec = await getMedia(m.id);
    if (this.entries.get(m.id) !== entry) return; // replaced meanwhile
    if (!rec) {
      entry.status = 'missing';
      this.onChange();
      return;
    }
    await this.load(m.id, rec.blob, m.kind, m.name);
  }

  /** Creates the element for a blob and waits until it can be shown. Never throws. */
  async load(id, blob, kind, name) {
    const url = URL.createObjectURL(blob);
    const entry = { id, kind, name, status: 'loading', element: null, url, width: 0, height: 0, duration: 0, error: '', version: 0 };
    this.entries.set(id, entry);
    this.onChange();
    try {
      if (kind === 'video') {
        const video = document.createElement('video');
        video.muted = true;
        video.defaultMuted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.setAttribute('playsinline', '');
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('De video laadt niet (time-out).')), LOAD_TIMEOUT_MS);
          video.addEventListener('loadeddata', () => {
            clearTimeout(timer);
            resolve();
          }, { once: true });
          video.addEventListener('error', () => {
            clearTimeout(timer);
            reject(new Error(videoErrorText(video)));
          }, { once: true });
          video.src = url;
          video.load();
        });
        video.addEventListener('error', () => {
          entry.status = 'error';
          entry.error = videoErrorText(video);
          this.onChange();
        });
        // a new frame after seeking while paused must reach the texture as well
        video.addEventListener('seeked', () => {
          entry.version++;
          this.onChange();
        });
        // some files (e.g. WebM straight from a screen recorder) only reveal their length later
        video.addEventListener('durationchange', () => {
          if (Number.isFinite(video.duration) && video.duration > 0 && Math.abs(video.duration - entry.duration) > 0.01) {
            entry.duration = video.duration;
            this.onChange();
          }
        });
        entry.element = video;
        entry.width = video.videoWidth;
        entry.height = video.videoHeight;
        entry.duration = Number.isFinite(video.duration) ? video.duration : 0;
      } else {
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
        try {
          await img.decode();
        } catch {
          throw new Error(`“${name}” kan niet als afbeelding worden gelezen.`);
        }
        entry.element = img;
        entry.width = img.naturalWidth;
        entry.height = img.naturalHeight;
      }
      entry.status = 'ready';
    } catch (err) {
      entry.status = 'error';
      entry.error = err.message || String(err);
      URL.revokeObjectURL(url);
      entry.url = null;
    }
    if (this.entries.get(id) === entry) {
      this.applyPlayback();
      this.onChange();
    }
    return entry;
  }

  release(id) {
    const e = this.entries.get(id);
    if (!e) return;
    if (e.element && e.kind === 'video') {
      e.element.pause();
      e.element.removeAttribute('src');
      e.element.load();
    }
    if (e.url) URL.revokeObjectURL(e.url);
    this.entries.delete(id);
  }

  /* ------------------------------------------------------------------ playback */

  videos() {
    return [...this.entries.values()].filter((e) => e.kind === 'video' && e.status === 'ready' && e.element);
  }

  /** True when at least one video is in use. */
  hasVideo() {
    return this.videos().some((e) => this.wanted.has(e.id));
  }

  /** Mode switch: the 3D calibrator pauses all videos (and their sound). */
  setActive(active) {
    this.active = !!active;
    this.applyPlayback();
  }

  setPlaying(playing) {
    this.playing = !!playing;
    this.applyPlayback();
    this.onChange();
  }

  togglePlaying() {
    this.setPlaying(!this.playing);
  }

  /**
   * Sound on/off for one file. Call it directly from the click handler: browsers only allow
   * starting audible playback inside a user gesture.
   */
  setMuted(id, muted) {
    this.muted.set(id, !!muted);
    this.applyPlayback();
  }

  /** All videos back to the start at the same moment (keeps several clips in sync). */
  restartAll() {
    for (const e of this.videos()) {
      try {
        e.element.currentTime = 0;
      } catch {
        /* not seekable yet */
      }
    }
    this.applyPlayback();
    this.onChange();
  }

  /** Plays / pauses / mutes every element according to the global state and the document. */
  applyPlayback() {
    for (const e of this.videos()) {
      const v = e.element;
      const run = this.active && this.playing && this.wanted.has(e.id);
      const muted = this.muted.has(e.id) ? this.muted.get(e.id) : true;
      if (v.muted !== muted) v.muted = muted;
      if (run && v.paused) {
        v.play().catch((err) => {
          if (err && err.name === 'NotAllowedError' && !v.muted) {
            // autoplay with sound needs a click first: play muted and tell the user
            v.muted = true;
            v.play().catch(() => {});
            this.onNotice('De browser speelt geluid pas af na een klik: klik op “Geluid aan” of op ⏯.', 'warn');
          }
        });
      } else if (!run && !v.paused) {
        v.pause();
      }
    }
  }

  /** Current playback position of the first video (for the status line). */
  status() {
    const vids = this.videos().filter((e) => this.wanted.has(e.id));
    return { videos: vids.length, playing: this.playing && this.active, time: vids.length ? vids[0].element.currentTime : 0 };
  }
}

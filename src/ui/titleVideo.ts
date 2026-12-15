import mp4Url from '../assets/video/title-aerial.mp4';
import webmUrl from '../assets/video/title-aerial.webm';
import posterUrl from '../assets/video/title-aerial.jpg';

/**
 * A 10-second aerial shot of the game, looped behind the title menu
 * (src/assets/video/title-aerial.*, recorded by scripts/record-title.mjs and
 * cross-faded so the end runs into the start).
 *
 * While it is on screen the game draws nothing: the menu costs almost no GPU.
 * If the video cannot play (an old WebView, autoplay blocked) the still poster
 * stays in its place, so the 3D world is never needed behind the title.
 */
export class TitleVideo {
  readonly el: HTMLVideoElement;
  private wanted = false;

  constructor(parent: HTMLElement) {
    const v = document.createElement('video');
    v.id = 'title-video';
    // H.264 first (Safari, iOS, Android WebView), VP9 for Chromium builds without H.264
    for (const [src, type] of [
      [mp4Url, 'video/mp4; codecs="avc1.640028"'],
      [webmUrl, 'video/webm; codecs="vp9"'],
    ]) {
      const s = document.createElement('source');
      s.src = src;
      s.type = type;
      v.appendChild(s);
    }
    v.poster = posterUrl;
    v.muted = true; // muted video may autoplay everywhere
    v.loop = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.setAttribute('aria-hidden', 'true');
    v.disablePictureInPicture = true;
    Object.assign(v.style, {
      position: 'fixed',
      inset: '0',
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      // the poster under the video too: shows even when the video fails to load
      background: `#0b0d12 url("${posterUrl}") center / cover no-repeat`,
      zIndex: '5', // canvas < video < HUD (10) < menus (40)
      pointerEvents: 'none',
      display: 'none',
    });
    // paused by the browser (power saving, tab hidden): try again when visible
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.wanted && v.paused) v.play().catch(() => {});
    });
    parent.appendChild(v);
    this.el = v;
  }

  /** Show (and play) or hide (and pause) the video. */
  setVisible(on: boolean) {
    if (on === this.wanted) return;
    this.wanted = on;
    this.el.style.display = on ? 'block' : 'none';
    if (on) this.el.play().catch(() => {});
    else this.el.pause();
  }

  /** True while the video (or its poster) fills the screen: the 3D world need not be drawn. */
  get covering(): boolean {
    return this.wanted;
  }
}

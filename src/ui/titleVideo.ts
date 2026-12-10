import mp4Url from '../assets/video/lakeside-title.mp4';
import webmUrl from '../assets/video/lakeside-title.webm';
import posterUrl from '../assets/video/lakeside-title.jpg';

/**
 * The Pokhara Lakeside flyover behind the title menu, as a looping video
 * (src/assets/video/lakeside-title.*, cut to loop seamlessly). A video frees the GPU
 * on the menu and looks the same on every device.
 *
 * It sits above the game canvas and below the HUD and menus. While it is on screen and
 * actually playing, the game can skip rendering the 3D world (`covering`). If the video
 * cannot play (an old WebView, autoplay blocked), it stays hidden and the road scene shows
 * behind the menu as before.
 */
export class TitleVideo {
  readonly el: HTMLVideoElement;
  private playing = false;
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
      zIndex: '5', // canvas < video < HUD (10) < menus (40)
      pointerEvents: 'none',
      display: 'none',
    });
    v.addEventListener('playing', () => {
      this.playing = true;
      this.sync();
    });
    v.addEventListener('pause', () => {
      this.playing = false;
      this.sync(); // paused by the browser (power saving): fall back to the live scene
    });
    // with <source> children a failure is reported on the last source, not on the video
    const fail = () => {
      this.playing = false;
      v.style.display = 'none';
    };
    v.addEventListener('error', fail);
    v.lastElementChild?.addEventListener('error', fail);
    parent.appendChild(v);
    this.el = v;
  }

  /** Show (and play) or hide (and pause) the video. */
  setVisible(on: boolean) {
    if (on === this.wanted) return;
    this.wanted = on;
    if (on) this.el.play().catch(() => (this.playing = false));
    else this.el.pause();
    this.sync();
  }

  /** True while the video fills the screen, so the 3D world behind it need not be drawn. */
  get covering(): boolean {
    return this.wanted && this.playing;
  }

  private sync() {
    this.el.style.display = this.wanted && this.playing ? 'block' : 'none';
  }
}

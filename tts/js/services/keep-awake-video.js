const VERSION_QUERY = new URL(import.meta.url).search;
const { KEEP_AWAKE_WEBM, KEEP_AWAKE_MP4 } =
  await import('../config/keep-awake-video.js' + VERSION_QUERY);

// Browser mobile (Chrome Android, Safari iOS) menahan layar tetap menyala
// selama ada elemen <video> yang benar-benar diputar. Video mikro tanpa audio
// ini menjadi cadangan bila Screen Wake Lock API tidak tersedia, ditolak, atau
// diabaikan sistem — kasus yang membuat layar tidur sendiri di tengah bacaan.
//
// Chromium hanya mengaktifkan penahan layar video bila elemen video terlihat
// di viewport dan cukup besar (≥75% terlihat, ≥20% viewport). Karena itu video
// dipasang menutupi layar dengan opacity 0 + pointer-events:none: secara
// geometri dianggap terlihat oleh browser tanpa mengganggu tampilan.
export function createKeepAwakeVideo({ documentRef = typeof document === 'undefined' ? null : document } = {}) {
  let video = null;

  function ensureElement() {
    if (video) return video;
    if (typeof documentRef?.createElement !== 'function') return null;
    try {
      const element = documentRef.createElement('video');
      element.setAttribute('playsinline', '');
      element.setAttribute('webkit-playsinline', '');
      element.setAttribute('muted', '');
      element.setAttribute('aria-hidden', 'true');
      element.muted = true;
      element.defaultMuted = true;
      element.loop = true;
      element.autoplay = true;
      element.preload = 'auto';
      element.tabIndex = -1;
      if ('playsInline' in element) element.playsInline = true;
      try { element.disablePictureInPicture = true; } catch {}
      element.style.cssText = [
        'position:fixed', 'inset:0', 'width:100%', 'height:100%',
        'opacity:0', 'pointer-events:none', 'z-index:-1', 'object-fit:cover'
      ].join(';');
      const addSource = (type, dataUri) => {
        const source = documentRef.createElement('source');
        source.src = dataUri;
        source.type = type;
        element.appendChild(source);
      };
      addSource('video/webm', KEEP_AWAKE_WEBM);
      addSource('video/mp4', KEEP_AWAKE_MP4);
      element.addEventListener('loadedmetadata', () => {
        // Sumber MP4 tidak selalu mengulang mulus dengan atribut loop saja.
        if (Number.isFinite(element.duration) && element.duration > 1) {
          element.addEventListener('timeupdate', () => {
            if (element.currentTime > 0.5) element.currentTime = Math.random() * 0.4;
          });
        }
      });
      // Harus terpasang di DOM agar IntersectionObserver melihatnya di viewport.
      if (documentRef.body && typeof documentRef.body.appendChild === 'function') {
        documentRef.body.appendChild(element);
      }
      video = element;
    } catch {
      video = null;
    }
    return video;
  }

  function start() {
    const element = ensureElement();
    if (!element) return false;
    try {
      if (!element.paused && !element.ended) return true;
      const played = element.play();
      if (played && typeof played.catch === 'function') played.catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  function stop() {
    if (!video) return;
    try { video.pause(); } catch {}
  }

  function isPlaying() {
    return Boolean(video) && !video.paused && !video.ended;
  }

  return Object.freeze({ start, stop, isPlaying });
}

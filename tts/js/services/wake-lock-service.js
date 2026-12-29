const DEFAULT_MESSAGES = Object.freeze({
  insecure: () => 'Layar tidak dapat ditahan: halaman harus dibuka melalui HTTPS.',
  unsupported: () => 'Browser ini tidak menyediakan Screen Wake Lock.',
  held: () => 'Layar ditahan tetap menyala selama pembacaan.',
  released: () => 'Penahan layar dilepas oleh browser atau sistem.',
  denied: name => 'Screen Wake Lock ditolak oleh browser atau sistem' + (name ? ' (' + name + ')' : '') + '.'
});

// Sistem atau browser dapat melepas penahan layar kapan saja (hemat baterai,
// kebijakan perangkat, atau sisa layar mati). Penahan harus diperiksa berkala
// dan diambil ulang selama sesi membaca masih aktif; kalau tidak, layar HP
// mati dan terkunci sendiri di tengah bacaan yang panjang.
const WATCHDOG_INTERVAL_MS = 5000;
const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 60000;

const VERSION_QUERY = new URL(import.meta.url).search;
const { createKeepAwakeVideo } = await import('./keep-awake-video.js' + VERSION_QUERY);

export function createWakeLockService({
  navigatorRef = navigator,
  documentRef = document,
  windowRef = window,
  secureContext = window.isSecureContext,
  onStatus = () => {},
  messages = {},
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval,
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout
} = {}) {
  const msg = { ...DEFAULT_MESSAGES, ...messages };
  // Cadangan penahan layar berbasis video mikro; aktif selama bacaan berjalan.
  const keepAwakeVideo = createKeepAwakeVideo({ documentRef });
  let lock = null;
  let wanted = false;
  let request = null;
  let requestGeneration = 0;
  let audioContext = null;
  let oscillator = null;
  let disposed = false;
  let watchdogTimer = null;
  let retryTimer = null;
  let retryDelay = RETRY_MIN_MS;
  let deniedNotified = false;

  const isVisible = () => documentRef?.visibilityState === 'visible';
  const notify = (text, warning) => { try { onStatus(text, warning); } catch {} };

  function keepAudioAwake(on) {
    try {
      if (on) {
        if (!audioContext) {
          const AudioContext = windowRef.AudioContext || windowRef.webkitAudioContext;
          if (!AudioContext) return false;
          audioContext = new AudioContext();
          const gain = audioContext.createGain();
          gain.gain.value = 0.0005;
          oscillator = audioContext.createOscillator();
          oscillator.frequency.value = 30;
          oscillator.connect(gain);
          gain.connect(audioContext.destination);
          oscillator.start();
        }
        if (audioContext.state === 'suspended' || audioContext.state === 'interrupted') {
          audioContext.resume()?.catch?.(() => {});
        }
      } else if (audioContext?.state === 'running') {
        audioContext.suspend()?.catch?.(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  function clearRetry() {
    if (!retryTimer) return;
    clearTimeoutImpl(retryTimer);
    retryTimer = null;
  }

  function stopWatchdog() {
    if (!watchdogTimer) return;
    clearIntervalImpl(watchdogTimer);
    watchdogTimer = null;
  }

  function stopTimers() {
    clearRetry();
    stopWatchdog();
  }

  function ensureWatchdog() {
    if (watchdogTimer) return;
    watchdogTimer = setIntervalImpl(() => {
      if (!wanted || disposed) { stopWatchdog(); return; }
      if (!isVisible()) return;
      // Video mikro harus tetap diputar selama bacaan aktif; browser bisa
      // menghentikannya setelah layar sempat mati atau perubahan fokus.
      keepAwakeVideo.start();
      if (!secureContext || !navigatorRef.wakeLock) return;
      if (lock?.released === true) lock = null;
      if (lock || request || retryTimer) return;
      hold(true);
    }, WATCHDOG_INTERVAL_MS);
    // Timer Node dipakai di test: jangan menahan proses tetap hidup.
    watchdogTimer?.unref?.();
  }

  function scheduleRetry() {
    if (retryTimer || !wanted || disposed || lock || !isVisible()) return;
    const delay = retryDelay;
    retryDelay = Math.min(RETRY_MAX_MS, retryDelay * 2);
    retryTimer = setTimeoutImpl(() => {
      retryTimer = null;
      if (!wanted || disposed || lock || !isVisible()) return;
      hold(true);
    }, delay);
    retryTimer?.unref?.();
  }

  function acquire() {
    const generation = requestGeneration;
    const attempt = (async () => {
      try {
        const acquiredLock = await navigatorRef.wakeLock.request('screen');
        if (!wanted || disposed || generation !== requestGeneration || !isVisible()) {
          try { await acquiredLock.release(); } catch {}
          return false;
        }
        clearRetry();
        lock = acquiredLock;
        retryDelay = RETRY_MIN_MS;
        deniedNotified = false;
        notify(msg.held(), false);
        acquiredLock.addEventListener('release', () => {
          if (lock === acquiredLock) lock = null;
          if (!wanted || disposed || !isVisible()) return;
          // Dilepas sistem/browser saat halaman masih terlihat: ambil ulang
          // agar layar tidak mati sendiri di tengah pembacaan panjang.
          notify(msg.released(), true);
          scheduleRetry();
        }, { once:true });
        return true;
      } catch (error) {
        if (!deniedNotified) {
          deniedNotified = true;
          notify(msg.denied(error?.name || ''), true);
        }
        return false;
      }
    })();
    request = attempt;
    attempt.then(() => {
      if (request === attempt) request = null;
      if (wanted && !disposed && !lock && isVisible()) scheduleRetry();
    });
    return attempt;
  }

  async function hold(on) {
    if (disposed && on) disposed = false;
    wanted = on;
    if (!on) {
      requestGeneration++;
      retryDelay = RETRY_MIN_MS;
      deniedNotified = false;
      stopTimers();
      keepAwakeVideo.stop();
      const current = lock;
      lock = null;
      if (current) try { await current.release(); } catch {}
      notify('', false);
      return true;
    }
    // Cadangan video mulai lebih dulu, bahkan saat halaman bukan HTTPS atau
    // browser tanpa Screen Wake Lock API.
    if (isVisible()) keepAwakeVideo.start();
    ensureWatchdog();
    if (!secureContext) {
      notify(msg.insecure(), true);
      return false;
    }
    if (!navigatorRef.wakeLock) {
      notify(msg.unsupported(), true);
      return false;
    }
    if (lock?.released === true) lock = null;
    if (lock) return true;
    if (!isVisible()) return false;
    if (request) return request;
    clearRetry();
    return acquire();
  }

  async function handleVisibilityChange() {
    if (!isVisible()) {
      // Halaman tersembunyi: browser otomatis melepas penahan layar.
      // Referensi lama dibersihkan, tetapi `wanted` dipertahankan agar
      // penahan diambil ulang begitu halaman terlihat kembali.
      clearRetry();
      keepAwakeVideo.stop();
      const current = lock;
      lock = null;
      if (current) try { await current.release(); } catch {}
      return false;
    }
    if (!wanted || disposed) return false;
    return hold(true);
  }

  async function dispose() {
    disposed = true;
    wanted = false;
    requestGeneration++;
    stopTimers();
    keepAwakeVideo.stop();
    try { oscillator?.stop(); } catch {}
    try { oscillator?.disconnect(); } catch {}
    oscillator = null;
    if (audioContext) try { await audioContext.close(); } catch {}
    audioContext = null;
    const current = lock;
    lock = null;
    if (current) try { await current.release(); } catch {}
    notify('', false);
  }

  return Object.freeze({ hold, handleVisibilityChange, keepAudioAwake, dispose, isHeld:() => Boolean(lock) && lock.released !== true });
}

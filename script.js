// Versi cukup ditulis sekali pada URL script di tts/index.html. Query yang sama
// diteruskan ke seluruh dependency agar refresh mengambil satu set modul baru.
const VERSION_QUERY = new URL(import.meta.url).search;
const withVersion = path => path + VERSION_QUERY;
// Berbeda dari import(), fetch() menyelesaikan path relatif terhadap URL halaman.
// Karena halaman berada di /tts/, "./tts/..." sebelumnya menjadi /tts/tts/...
// dan menghasilkan 404. Paksa aset diselesaikan relatif terhadap modul ini.
const moduleAssetUrl = path => new URL(withVersion(path), import.meta.url);

const [
  { APP_VERSION },
  { createAppState },
  { createStorageService },
  { createTranslationService },
  { createSpeechService },
  acronymPronunciations,
  { createVoiceService, detectLanguageByText, normalizeLocale },
  { createWakeLockService },
  { chunkText, createReaderController },
  { createPlayerController },
  { createSettingsController },
  { createHistoryController },
  { estimateSeconds, describeTime, clampRemaining },
  { translate, DEFAULT_UI_LANGUAGE }
] = await Promise.all([
  import(withVersion('./tts/js/config/constants.js')),
  import(withVersion('./tts/js/core/app-state.js')),
  import(withVersion('./tts/js/services/storage-service.js')),
  import(withVersion('./tts/js/services/translation-service.js')),
  import(withVersion('./tts/js/services/speech-service.js')),
  Promise.all([
    fetch(moduleAssetUrl('./tts/js/config/acronyms-id.json')),
    fetch(moduleAssetUrl('./tts/js/config/acronyms-international.json'))
  ]).then(async responses => {
    if (responses.some(response => !response.ok)) {
      throw new Error('Kamus akronim gagal dimuat.');
    }
    const [indonesian, international] = await Promise.all(
      responses.map(response => response.json())
    );
    return Object.freeze({ ...international, ...indonesian });
  }),
  import(withVersion('./tts/js/services/voice-service.js')),
  import(withVersion('./tts/js/services/wake-lock-service.js')),
  import(withVersion('./tts/js/controllers/reader-controller.js')),
  import(withVersion('./tts/js/controllers/player-controller.js')),
  import(withVersion('./tts/js/controllers/settings-controller.js')),
  import(withVersion('./tts/js/controllers/history-controller.js')),
  import(withVersion('./tts/js/core/time-estimator.js')),
  import(withVersion('./tts/js/config/i18n.js'))
]);

function bootTtsApp() {
  const $ = id => document.getElementById(id);
  const updateButton = $('refresh-update');
  if (updateButton) {
    const currentVersion = new URL(import.meta.url).searchParams.get('v');
    let checkingUpdate = false;
    const checkForUpdate = async () => {
      if (checkingUpdate || document.hidden || !currentVersion || !updateButton.hidden) return;
      checkingUpdate = true;
      try {
        const checkUrl = new URL(window.location.href);
        checkUrl.searchParams.set('_check', String(Date.now()));
        const response = await fetch(checkUrl, { cache:'no-store' });
        if (!response.ok) return;
        const page = new DOMParser().parseFromString(await response.text(), 'text/html');
        const script = page.querySelector('script[type="module"][src*="script.js"]');
        if (!script) return;
        const latestVersion = new URL(script.getAttribute('src'), response.url).searchParams.get('v');
        if (latestVersion && latestVersion !== currentVersion) updateButton.hidden = false;
      } catch {
        // Kegagalan jaringan tidak mengganggu sesi membaca.
      } finally {
        checkingUpdate = false;
      }
    };
    updateButton.onclick = () => {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('_check');
      nextUrl.searchParams.set('_refresh', String(Date.now()));
      window.location.replace(nextUrl.href);
    };
    window.addEventListener('focus', checkForUpdate);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) checkForUpdate();
    });
    window.setInterval(checkForUpdate, 5 * 60 * 1000);
    checkForUpdate();
  }
  const el = {
    teks:$('teks'), hitung:$('hitung'), bahasa:$('bahasa'), suara:$('suara'),
    rate:$('rate'), pitch:$('pitch'), volume:$('volume'), textSize:$('text-size'),
    putar:$('putar'), berhenti:$('berhenti'), uji:$('uji'),
    player:$('player'), pLabel:$('p-label'), pTitle:$('p-title'), pCount:$('p-count'), pBar:$('p-bar'),
    mundur:$('mundur'), maju:$('maju'), pTime:$('p-time'),
    status:$('status'), notice:$('notice'), reader:$('reader'), riwayat:$('riwayat'),
    muat:$('muat'), berkas:$('berkas'), bersih:$('bersih'), tema:$('tema'),
    panel:$('panel'), atur:$('atur'), aturInfo:$('atur-info'), tutup:$('tutup'),
    modeBaca:$('mode-baca'), translateInfo:$('translate-info'),
    resumeActions:$('resume-actions'), resumeLast:$('resume-last'), restartReading:$('restart-reading'),
    androidWarning:$('android-warning'),
    translateProgress:$('translate-progress'), translateProgressText:$('translate-progress-text'),
    translateProgressValue:$('translate-progress-value'), translateProgressBar:$('translate-progress-bar'),
    dock:$('tts-footer'), previewPane:$('preview-pane'), perbesar:$('perbesar'),
    perbesarFooter:$('perbesarFooter'), tutupPratinjau:$('tutup-pratinjau'),
    readerFullTitle:$('reader-full-title'), followBtn:$('ikuti-bacaan'),
    teksKecil:$('teks-kecil'), teksBesar:$('teks-besar'),
    kunci:$('kunci'), lockOverlay:$('kunci-overlay'), lockText:$('kunci-teks'),
    lockStatus:$('kunci-status'), lockBar:$('kunci-bar'), kunciWaktu:$('kunci-waktu'),
    bukaKunci:$('buka-kunci'), lockNote:$('catatan-kunci'), closeLockNote:$('tutup-catatan-kunci'),
    uiLang:$('ui-lang'), uiLangLabel:$('ui-lang-label'), metaDescription:$('meta-description')
  };

  /* ---------- bahasa tampilan (ID/EN) ---------- */
  const storage = createStorageService();
  let uiLang = storage.getUiLanguage()
    || (/^en/i.test(navigator.language || '') ? 'en' : DEFAULT_UI_LANGUAGE);
  const t = (key, vars) => translate(uiLang, key, vars);

  /* ---------- dropdown modern ---------- */
  function createModernSelect(select, { searchable = false, voice = false } = {}){
    const shell = document.createElement('div');
    shell.className = 'modern-select';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'modern-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.innerHTML = '<span class="modern-select-value"></span><span class="modern-select-chevron" aria-hidden="true"></span>';
    const panel = document.createElement('div');
    panel.className = 'modern-select-panel';
    panel.hidden = true;
    let search = null;
    if (searchable) {
      const searchWrap = document.createElement('div');
      searchWrap.className = 'modern-select-search';
      searchWrap.innerHTML = '<span aria-hidden="true">⌕</span>';
      search = document.createElement('input');
      search.type = 'search';
      search.placeholder = voice ? t('select.searchVoice') : t('select.searchLanguage');
      search.setAttribute('aria-label', search.placeholder);
      searchWrap.appendChild(search);
      panel.appendChild(searchWrap);
    }
    const list = document.createElement('div');
    list.className = 'modern-select-list';
    list.setAttribute('role', 'listbox');
    panel.appendChild(list);
    select.insertAdjacentElement('afterend', shell);
    shell.append(trigger, panel);
    select.classList.add('native-select-hidden');

    const close = () => {
      shell.classList.remove('open');
      panel.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
    };
    const render = (query = '') => {
      const term = query.trim().toLocaleLowerCase();
      list.innerHTML = '';
      [...select.options].filter(option => !term || option.textContent.toLocaleLowerCase().includes(term)).forEach(option => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'modern-select-option';
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(option.value === select.value));
        const online = /\(online\)/i.test(option.textContent);
        const cleanLabel = option.textContent.replace(/\s*\(online\)\s*/i, '');
        item.innerHTML = '<span class="option-main"><strong></strong><small></small></span><span class="option-check" aria-hidden="true">✓</span>';
        item.querySelector('strong').textContent = cleanLabel;
        item.querySelector('small').textContent = voice ? (online ? t('select.onlineHigh') : t('select.onDevice')) : option.value;
        if (online) item.querySelector('small').classList.add('online');
        item.onclick = () => {
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles:true }));
          refresh();
          close();
          trigger.focus();
        };
        list.appendChild(item);
      });
      if (!list.children.length) list.innerHTML = '<div class="modern-select-empty">' + t('select.empty') + '</div>';
    };
    const refresh = () => {
      const selected = select.selectedOptions[0];
      const valueNode = trigger.querySelector('.modern-select-value');
      const online = selected && /\(online\)/i.test(selected.textContent);
      const label = selected ? selected.textContent.replace(/\s*\(online\)\s*/i, '') : t('select.loading');
      valueNode.innerHTML = '<strong></strong><small></small>';
      valueNode.querySelector('strong').textContent = label;
      valueNode.querySelector('small').textContent = voice ? (online ? t('select.onlineRecommended') : t('select.deviceVoice')) : t('select.languageSubtitle');
      trigger.disabled = select.disabled;
      render(search?.value || '');
    };
    trigger.onclick = () => {
      const willOpen = panel.hidden;
      document.querySelectorAll('.modern-select.open').forEach(node => {
        if (node !== shell) node.querySelector('.modern-select-trigger')?.click();
      });
      shell.classList.toggle('open', willOpen);
      panel.hidden = !willOpen;
      trigger.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        render(search?.value || '');
        requestAnimationFrame(() => (search || list.querySelector('[aria-selected="true"]'))?.focus());
      }
    };
    search?.addEventListener('input', () => render(search.value));
    select.addEventListener('change', refresh);
    new MutationObserver(refresh).observe(select, { childList:true, subtree:true, attributes:true });
    document.addEventListener('pointerdown', event => { if (!shell.contains(event.target)) close(); });
    shell.addEventListener('keydown', event => { if (event.key === 'Escape') { close(); trigger.focus(); } });
    refresh();
    return { refresh, close };
  }
  const modernSelects = {
    bahasa:createModernSelect(el.bahasa, { searchable:true }),
    suara:createModernSelect(el.suara, { searchable:true, voice:true })
  };

  function setTranslationProgress(state, percent = 0){
    const value = Math.max(0, Math.min(100, Math.round(percent)));
    el.translateProgress.hidden = state === 'hidden';
    el.translateProgress.dataset.state = state;
    el.translateProgressText.textContent = state === 'done' ? t('translate.done') : state === 'error' ? t('translate.error') : t('translate.loading');
    el.translateProgressValue.textContent = state === 'error' ? '!' : value + '%';
    el.translateProgressBar.style.width = value + '%';
  }

  /* ---------- panel pengaturan (buka/tutup) ---------- */
  function togglePanel(open){
    if (open === undefined) open = el.panel.hidden;
    el.panel.hidden = !open;
    el.atur.setAttribute('aria-expanded', open);
  }
  el.atur.onclick = e => { e.stopPropagation(); togglePanel(); };
  el.tutup.onclick = () => togglePanel(false);
  document.addEventListener('pointerdown', e => {
    if (!el.panel.hidden && !el.panel.contains(e.target) && !el.atur.contains(e.target)) togglePanel(false);
  });

  // Jangan tarik layar ke kalimat aktif saat pengguna sedang menggulir pratinjau
  // sendiri. Hanya gulir di dalam kotak pratinjau yang dihitung: menggulir
  // halaman untuk menekan tombol riwayat tidak boleh memblokir auto-scroll.
  let userScrollAt = 0;
  ['wheel', 'touchmove'].forEach(ev => window.addEventListener(ev, event => {
    const target = event.target;
    if (el.reader && target && (target === el.reader || el.reader.contains(target))) {
      userScrollAt = Date.now();
    }
  }, { passive:true }));

  if (!('speechSynthesis' in window)) {
    el.notice.hidden = false;
    el.notice.dataset.key = 'notice.noSpeechApi';
    el.notice.textContent = t('notice.noSpeechApi');
    el.putar.disabled = true; el.uji.disabled = true;
    // Terjemahkan teks statis agar pesan error juga mengikuti bahasa pilihan.
    document.documentElement.lang = uiLang;
    document.title = t('meta.title');
    document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); });
    document.querySelectorAll('[data-i18n-aria]').forEach(node => { node.setAttribute('aria-label', t(node.dataset.i18nAria)); });
    document.querySelectorAll('[data-i18n-title]').forEach(node => { node.title = t(node.dataset.i18nTitle); });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(node => { node.setAttribute('placeholder', t(node.dataset.i18nPlaceholder)); });
    document.querySelectorAll('[data-i18n-data-tip]').forEach(node => { node.setAttribute('data-tip', t(node.dataset.i18nDataTip)); });
    return;
  }
  const synth = window.speechSynthesis;

  /* ---------- penyimpanan dan state aplikasi ---------- */
  const appState = createAppState({
    settings: {
      rate: storage.getSetting('rate'),
      pitch: storage.getSetting('pitch'),
      volume: storage.getSetting('volume')
    }
  });
  const translationService = createTranslationService();
  const store = {
    get(key, fallback) {
      const readers = {
        'tts:ui_language': () => storage.getUiLanguage(),
        'tts:tema': () => storage.getTheme(),
        'tts:app_version': () => storage.getAppVersion(),
        'tts:bahasa': () => storage.getLanguage(),
        'tts:bahasa_preference': () => storage.getLanguagePreference(),
        'tts:suara': () => storage.getVoice(),
        'tts:google_default_applied': () => storage.getGoogleDefaultApplied() ? '1' : null,
        'tts:kecepatan': () => storage.getSetting('rate'),
        'tts:nada': () => storage.getSetting('pitch'),
        'tts:volume': () => storage.getSetting('volume'),
        'tts:ukuran-teks': () => storage.getSetting('textSize'),
        'tts:riwayat': () => storage.getHistory(),
        'tts:pratinjau_penuh': () => storage.getFullPreview(),
        'tts:kunci_layar': () => storage.getLockScreen(),
        'tts:catatan_kunci': () => storage.getLockHintDismissed()
      };
      const value = readers[key]?.();
      return value === null || value === undefined ? fallback : value;
    },
    set(key, value) {
      const writers = {
        'tts:ui_language': () => storage.setUiLanguage(value),
        'tts:tema': () => storage.setTheme(value),
        'tts:app_version': () => storage.setAppVersion(value),
        'tts:bahasa': () => storage.setLanguage(value),
        'tts:bahasa_preference': () => storage.setLanguagePreference(value),
        'tts:suara': () => storage.setVoice(value),
        'tts:google_default_applied': () => storage.setGoogleDefaultApplied(value === true || value === '1'),
        'tts:kecepatan': () => storage.setSetting('rate', value),
        'tts:nada': () => storage.setSetting('pitch', value),
        'tts:volume': () => storage.setSetting('volume', value),
        'tts:ukuran-teks': () => storage.setSetting('textSize', value),
        'tts:riwayat': () => storage.setHistory(value),
        'tts:pratinjau_penuh': () => storage.setFullPreview(value === true),
        'tts:kunci_layar': () => (value === true ? storage.setLockScreen(true) : storage.clearLockScreen()),
        'tts:catatan_kunci': () => storage.setLockHintDismissed(value === true)
      };
      return writers[key]?.() ?? false;
    }
  };

  /* ---------- tema ---------- */
  const savedTheme = store.get('tts:tema', null);
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  const darkQuery = matchMedia('(prefers-color-scheme: dark)');
  function currentTheme(){
    return document.documentElement.dataset.theme || (darkQuery.matches ? 'dark' : 'light');
  }
  function syncThemeButton(){
    const theme = currentTheme();
    const label = theme === 'dark' ? t('theme.toLight') : t('theme.toDark');
    el.tema.setAttribute('aria-label', label);
    el.tema.title = label;
  }
  el.tema.onclick = () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    store.set('tts:tema', next);
    syncThemeButton();
  };
  darkQuery.addEventListener?.('change', syncThemeButton);
  syncThemeButton();

  /* ---------- versi web / cache ---------- */
  function updateAppVersionBadge(){
    const versionNode = $('app-version');
    if (!versionNode) return;
    const previous = store.get('tts:app_version', null);
    versionNode.textContent = t('version.text', { version: APP_VERSION });
    if (previous && previous !== APP_VERSION) {
      versionNode.title = t('version.oldTitle', { previous });
    } else {
      versionNode.title = t('version.currentTitle');
    }
    store.set('tts:app_version', APP_VERSION);
  }

  /* ---------- suara ---------- */
  let voices = [];
  function loadVoices(available){
    voices = available;
    // Saat halaman baru dimuat, select berisi opsi sementara
    // "Memuat daftar suara…". Nilai sementara itu tidak boleh mengalahkan
    // pilihan yang tersimpan, karena hasilnya selalu jatuh ke bahasa Indonesia.
    const savedLang = store.get('tts:bahasa', null);
    const savedVoice = store.get('tts:suara', null);
    const currentLang = el.bahasa.disabled ? null : el.bahasa.value;
    const currentVoice = el.suara.disabled ? null : el.suara.value;
    const prevLang = savedLang || currentLang;
    // Migrasi satu kali: jadikan suara Google online sebagai default baru.
    // Setelah migrasi, pilihan manual pengguna tetap disimpan dan dipulihkan.
    const googleDefaultApplied = store.get('tts:google_default_applied', null) === '1';
    // Perangkat yang sudah memiliki pilihan suara berasal dari versi sebelum
    // marker migrasi tersedia. Perlakukan pilihan itu sebagai keputusan pengguna.
    const preserveExistingVoice = Boolean(savedVoice || currentVoice);
    const prevVoice = preserveExistingVoice ? (savedVoice || currentVoice) : null;
    el.bahasa.innerHTML = '';
    el.suara.innerHTML = '';
    if (!voices.length) {
      const option = document.createElement('option');
      option.textContent = t('notice.loadingVoicesOption');
      option.disabled = true;
      option.selected = true;
      el.bahasa.appendChild(option);
      el.suara.appendChild(option.cloneNode(true));
      el.bahasa.disabled = el.suara.disabled = true;
      el.notice.hidden = false;
      el.notice.dataset.key = 'notice.noVoices';
      el.notice.textContent = t('notice.noVoices');
      return;
    }
    el.bahasa.disabled = el.suara.disabled = false;

    const langList = uniqueLanguageOptions(preferredLangOrder([...new Set(voices.map(v => normalizeLocale(v.lang)))]));
    langList.forEach(lang => {
      const o = document.createElement('option');
      o.value = lang;
      o.textContent = labelForLanguage(lang);
      el.bahasa.appendChild(o);
    });

    const normalizedPrev = prevLang ? normalizeLocale(prevLang) : null;
    const defLang = langList.includes(normalizedPrev) ? normalizedPrev
      : (langList.find(l => normalizeLocale(l).startsWith('id')) ||
         langList.find(l => normalizeLocale(l).startsWith('en-us')) ||
         langList.find(l => normalizeLocale(l).startsWith('en')) ||
         langList[0]);
    el.bahasa.value = defLang;
    fillVoices(prevVoice);
    if (!googleDefaultApplied) {
      store.set('tts:google_default_applied', '1');
      if (!savedLang) store.set('tts:bahasa', normalizeLocale(el.bahasa.value));
      if (!savedVoice) store.set('tts:suara', el.suara.value);
    }

    const adaID = langList.some(l => normalizeLocale(l).startsWith('id'));
    el.notice.hidden = adaID;
    if (!adaID) {
      el.notice.dataset.key = 'notice.noIndonesian';
      el.notice.textContent = t('notice.noIndonesian');
    }
    updateAppVersionBadge();
  }

  const languageLabels = {
    'id-id': 'Indonesia',
    'id': 'Indonesia',
    'en-us': 'English (US)',
    'en-gb': 'English (UK)',
    'en-au': 'English (Australia)',
    'en-ca': 'English (Canada)',
    'en': 'English',
    'de-de': 'Deutsch',
    'de': 'Deutsch',
    'fr-fr': 'Français',
    'fr': 'Français',
    'es-es': 'Español',
    'es': 'Español',
    'ja-jp': '日本語 (Nihongo)',
    'ja': '日本語 (Nihongo)',
    'ko-kr': '한국어 (Hangul)',
    'ko': '한국어 (Hangul)',
    'zh-cn': '中文 (Zhōngwén, 简体)',
    'zh-tw': '中文 (Zhōngwén, 繁體)',
    'zh-hk': '中文 (Zhōngwén, 香港)',
    'zh': '中文 (Zhōngwén)',
    'pt-br': 'Português (Brasil)',
    'pt-pt': 'Português (Portugal)',
    'pt': 'Português',
    'it-it': 'Italiano',
    'it': 'Italiano',
    'ru-ru': 'Русский (Russkiy)',
    'ru': 'Русский (Russkiy)',
    'nl-nl': 'Nederlands',
    'nl': 'Nederlands',
    'hi-in': 'हिन्दी (Hindi)',
    'hi': 'हिन्दी (Hindi)',
    'pl-pl': 'Polski (Polish)',
    'pl': 'Polski (Polish)',
    'tr-tr': 'Türkçe (Turkish)',
    'tr': 'Türkçe (Turkish)',
    'as-in': 'অসমীয়া (Assamese)',
    'bn-in': 'বাংলা (Bangla)',
    'mr-in': 'मराठी (Marathi)',
    'ta-in': 'தமிழ் (Tamil)',
    'te-in': 'తెలుగు (Telugu)',
    'gu-in': 'ગુજરાતી (Gujarati)'
  };

  function labelForLanguage(lang){
    const key = normalizeLocale(lang);
    return languageLabels[key] || languageLabels[key.split('-')[0]] || (lang || '').replace(/_/g, '-');
  }

  function preferredLangOrder(langList){
    return [...langList].sort((a, b) => {
      const order = ['id-id', 'en-us', 'en-gb', 'en-au', 'en-ca', 'de-de', 'fr-fr', 'es-es', 'it-it', 'pt-br', 'ja-jp', 'ko-kr', 'zh-cn', 'zh-tw', 'zh-hk', 'ru-ru', 'hi-in', 'pl-pl', 'tr-tr', 'nl-nl'];
      const ai = order.indexOf(normalizeLocale(a));
      const bi = order.indexOf(normalizeLocale(b));
      if (ai === -1 && bi === -1) return normalizeLocale(a).localeCompare(normalizeLocale(b));
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
  }

  function uniqueLanguageOptions(langList){
    const seen = new Set();
    return langList.filter(lang => {
      const key = normalizeLocale(lang);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function fillVoices(prefer){
    const lang = normalizeLocale(el.bahasa.value);
    const list = voices.filter(v => normalizeLocale(v.lang) === lang);
    el.suara.innerHTML = '';
    list.forEach(v => {
      const o = document.createElement('option');
      o.value = v.name; o.textContent = v.name + (v.localService ? '' : ' (online)');
      el.suara.appendChild(o);
    });
    if (prefer && list.some(v => v.name === prefer)) {
      el.suara.value = prefer;
    } else {
      // Pertahankan perilaku awal: suara Google menjadi pilihan default bila
      // tersedia, termasuk ketika mode bacaan ID mengganti bahasa ke Indonesia.
      const googleOnline = list.find(v => /google/i.test(v.name) && !v.localService)
        || list.find(v => /google/i.test(v.name));
      if (googleOnline) el.suara.value = googleOnline.name;
      else if (list.length) el.suara.selectedIndex = 0;
    }
    modernSelects.suara.refresh();
  }

  function applyDetectedLanguage(){
    if (!voices.length) return;
    const detected = voiceService.detectLanguage(el.teks.value);
    if (!detected) return;
    const langList = uniqueLanguageOptions(preferredLangOrder([...new Set(voices.map(v => normalizeLocale(v.lang)))]));
    const target = langList.find(l => normalizeLocale(l).startsWith(detected)) ||
      langList.find(l => normalizeLocale(l).startsWith('id')) ||
      langList.find(l => normalizeLocale(l).startsWith('en'));
    if (!target || normalizeLocale(el.bahasa.value) === normalizeLocale(target)) return;
    el.bahasa.value = target;
    // Perubahan value secara programatis tidak memicu event change.
    // Segarkan combobox kustom agar label bahasa langsung mengikuti hasil deteksi.
    modernSelects.bahasa.refresh();
    fillVoices();
    store.set('tts:bahasa', normalizeLocale(el.bahasa.value));
    store.set('tts:suara', el.suara.value);
    store.set('tts:bahasa_preference', 'detected');
    return true;
  }

  const voiceService = createVoiceService({ synth, storage, onVoicesChanged:loadVoices });
  voiceService.start();
  el.bahasa.onchange = () => {
    cancelActiveSession(t('msg.languageChanged'));
    fillVoices();
    voiceService.selectLanguage(el.bahasa.value, 'manual');
    voiceService.selectVoice(el.suara.value);
  };
  el.suara.onchange = () => {
    const selected = voiceService.selectVoice(el.suara.value);
    // Sesi pemutaran menyimpan snapshot suara agar setiap kalimat konsisten.
    // Perbarui snapshot tersebut ketika pengguna mengganti pilihan. Jika sedang
    // berbicara, hentikan utterance lama lalu ulangi kalimat aktif dengan suara
    // baru; jika dijeda, suara baru akan dipakai ketika dilanjutkan.
    playbackVoice = selected.voice;
    playbackLang = selected.lang;
    if (state === 'playing') jumpTo(idx);
  };

  /* ---------- kontrol pengaturan suara dan tampilan ---------- */
  const ctl = {
    rate:     { def:1, fmt:v => (+v.toFixed(2)) + '×' },
    pitch:    { def:1, fmt:v => v < 0.95 ? t('pitch.low', { v:v.toFixed(1) }) : v > 1.05 ? t('pitch.high', { v:v.toFixed(1) }) : t('pitch.normal') },
    volume:   { def:1, fmt:v => Math.round(v * 100) + '%' },
    textSize: { def:1, fmt:v => Math.round(v * 100) + '%' }
  };
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const settingsController = createSettingsController({
    controls:el,
    storage,
    appState,
    formatters:Object.fromEntries(Object.entries(ctl).map(([name, config]) => [name, config.fmt]))
  });

  function render(k){
    const r = el[k], v = +r.value, min = +r.min, max = +r.max;
    const txt = ctl[k].fmt(v);
    $('o-' + k).textContent = txt;
    settingsController.render(k);
    r.style.setProperty('--pct', ((v - min) / (max - min) * 100) + '%');
    document.querySelectorAll('.step[data-target="' + k + '"]').forEach(b => {
      b.disabled = b.dataset.dir === '-1' ? v <= min : v >= max;
    });
    document.querySelectorAll('.chip[data-target="' + k + '"]').forEach(c => {
      const on = near(+c.dataset.value, v);
      c.classList.toggle('on', on);
      c.setAttribute('aria-pressed', on);
    });
    const reset = document.querySelector('.reset[data-target="' + k + '"]');
    if (reset) reset.hidden = near(v, ctl[k].def);
    if (k === 'textSize') el.reader.style.setProperty('--reader-scale', v);
    if (el.aturInfo) el.aturInfo.textContent =
      ctl.rate.fmt(+el.rate.value) + ' · ' + ctl.volume.fmt(+el.volume.value);
    // Di footer sempit teks nilai disembunyikan; aria-label tetap informatif.
    if (el.atur) el.atur.setAttribute('aria-label',
      t('settings.aria', { rate: ctl.rate.fmt(+el.rate.value), volume: ctl.volume.fmt(+el.volume.value) }));
  }

  function setVal(k, v){
    const r = el[k], step = +r.step;
    v = Math.min(+r.max, Math.max(+r.min, Math.round(v / step) * step));
    r.value = +v.toFixed(2);
    render(k);
  }

  Object.keys(ctl).forEach(k => {
    const storageKeys = {
      rate:'tts:kecepatan',
      pitch:'tts:nada',
      volume:'tts:volume',
      textSize:'tts:ukuran-teks'
    };
    const storageKey = storageKeys[k];
    const saved = store.get(storageKey, null);
    const control = el[k];
    if (saved !== null) control.value = saved;
    control.addEventListener('input', () => render(k));
    render(k);
  });

  // tombol −/+ : klik sekali naik/turun satu langkah, tahan untuk mengulang
  document.querySelectorAll('.step[data-target]').forEach(b => {
    const k = b.dataset.target, dir = +b.dataset.dir;
    const bump = () => setVal(k, +el[k].value + dir * +el[k].step);
    let t1, t2;
    const stop = () => { clearTimeout(t1); clearInterval(t2); };
    b.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      bump();
      t1 = setTimeout(() => { t2 = setInterval(() => { if (b.disabled) stop(); else bump(); }, 80); }, 400);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, stop));
    b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); bump(); } });
  });

  document.querySelectorAll('.chip[data-target]').forEach(c =>
    c.addEventListener('click', () => setVal(c.dataset.target, +c.dataset.value)));
  document.querySelectorAll('.reset[data-target]').forEach(b =>
    b.addEventListener('click', () => setVal(b.dataset.target, ctl[b.dataset.target].def)));

  /* ---------- bahasa tampilan ---------- */
  function renderCountText(){
    const text = el.teks.value;
    const w = text.trim() ? text.trim().split(/\s+/).length : 0;
    const locale = uiLang === 'en' ? 'en-US' : 'id-ID';
    el.hitung.textContent = t('source.count', {
      chars: text.length.toLocaleString(locale),
      words: w.toLocaleString(locale)
    });
  }

  function applyUiLanguage(){
    document.documentElement.lang = uiLang;
    document.title = t('meta.title');
    if (el.metaDescription) el.metaDescription.setAttribute('content', t('meta.description'));
    document.querySelectorAll('[data-i18n]').forEach(node => {
      node.textContent = t(node.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-aria]').forEach(node => {
      node.setAttribute('aria-label', t(node.dataset.i18nAria));
    });
    document.querySelectorAll('[data-i18n-title]').forEach(node => {
      node.title = t(node.dataset.i18nTitle);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(node => {
      node.setAttribute('placeholder', t(node.dataset.i18nPlaceholder));
    });
    document.querySelectorAll('[data-i18n-data-tip]').forEach(node => {
      node.setAttribute('data-tip', t(node.dataset.i18nDataTip));
    });
    if (el.uiLang) {
      const nextLabel = uiLang === 'id' ? 'English' : 'Indonesia';
      if (el.uiLangLabel) el.uiLangLabel.textContent = uiLang.toUpperCase();
      const label = t('uiLang.switchTo', { lang: nextLabel });
      el.uiLang.setAttribute('aria-label', label);
      el.uiLang.title = label;
    }
    syncThemeButton();
    Object.keys(ctl).forEach(k => render(k));
    renderCountText();
    modernSelects.bahasa.refresh();
    modernSelects.suara.refresh();
    updateAppVersionBadge();
    if (el.notice && !el.notice.hidden && el.notice.dataset.key) {
      el.notice.textContent = t(el.notice.dataset.key);
    }
    if (el.translateProgress && !el.translateProgress.hidden) {
      const stateName = el.translateProgress.dataset.state;
      el.translateProgressText.textContent = stateName === 'done'
        ? t('translate.done')
        : stateName === 'error' ? t('translate.error') : t('translate.loading');
    }
    if (state === 'playing') el.pLabel.textContent = t('status.playing');
    else if (state === 'paused') el.pLabel.textContent = t('status.paused');
    else if (state === 'preparing') el.pLabel.textContent = t('status.preparing');
    else el.pLabel.textContent = completedSession ? t('status.finished') : t('status.ready');
    const lbl = state === 'playing' ? t('player.pause') : state === 'paused' ? t('player.resume') : state === 'preparing' ? t('player.preparing') : t('player.play');
    el.putar.setAttribute('aria-label', lbl);
    el.putar.title = lbl + (state === 'playing' ? '' : ' (Ctrl+Enter)');
    setResumeLabels(pendingResumeIndex > 0 || currentCharOffset > 0);
    showTime();
    historyController?.render();
    syncLockOverlay();
  }

  if (el.uiLang) {
    el.uiLang.onclick = () => {
      uiLang = uiLang === 'id' ? 'en' : 'id';
      store.set('tts:ui_language', uiLang);
      applyUiLanguage();
    };
  }

  /* ---------- hitung karakter ---------- */
  function updateCount(){
    renderCountText();
    // Pilihan manual dipertahankan saat mengetik. Paste menandai teks sebagai
    // dokumen baru sehingga bahasa sumber dideteksi ulang sebelum diterjemahkan.
    if (store.get('tts:bahasa_preference', 'detected') !== 'manual') applyDetectedLanguage();
  }
  el.teks.addEventListener('paste', () => {
    store.set('tts:bahasa_preference', 'detected');
  });
  el.teks.addEventListener('input', () => {
    cancelActiveSession(t('msg.textChanged'));
    el.resumeActions.hidden = true;
    // Teks yang diedit bukan lagi riwayat aktif yang sedang dibacakan.
    if (activeHistoryText && el.teks.value.trim() !== activeHistoryText) setActiveHistory(null);
    updateCount();
  });
  el.teks.value = '';
  window.addEventListener('pageshow', event => {
    if (event.persisted) restoreStoredSession();
  });
  updateCount();

  /* ---------- terjemahan ---------- */
  const readMode = () => el.modeBaca.querySelector('input[name="mode-baca"]:checked')?.value || 'original';
  const defaultModeInput = el.modeBaca.querySelector('input[value="original"]');
  let originalLanguage = null;
  let originalVoice = null;
  if (defaultModeInput) defaultModeInput.checked = true;
  function updateTranslateMode(){
    const mode = readMode();
    el.translateInfo.hidden = mode !== 'id';
    el.modeBaca.dataset.mode = mode;
    if (mode === 'id') {
      if (!originalLanguage) {
        originalLanguage = el.bahasa.value;
        originalVoice = el.suara.value;
      }
      const indonesianLanguage = [...el.bahasa.options]
        .map(option => option.value)
        .find(language => normalizeLocale(language).startsWith('id'));
      if (indonesianLanguage) {
        el.bahasa.value = indonesianLanguage;
        fillVoices();
        modernSelects.bahasa.refresh();
        store.set('tts:bahasa', normalizeLocale(indonesianLanguage));
        store.set('tts:suara', el.suara.value);
      }
    } else if (originalLanguage) {
      const restoredLanguage = [...el.bahasa.options]
        .map(option => option.value)
        .find(language => normalizeLocale(language) === normalizeLocale(originalLanguage));
      if (restoredLanguage) {
        el.bahasa.value = restoredLanguage;
        fillVoices(originalVoice);
        modernSelects.bahasa.refresh();
        store.set('tts:bahasa', normalizeLocale(restoredLanguage));
        store.set('tts:suara', el.suara.value);
      }
      originalLanguage = null;
      originalVoice = null;
    }
  }
  el.modeBaca.addEventListener('change', () => {
    const wasActive = state !== 'idle';
    cancelActiveSession(t('msg.modeChanged'));
    updateTranslateMode();
    if (wasActive) start();
  });
  updateTranslateMode();

  async function translateToIndonesian(text, onProgress){
    // Gunakan hasil deteksi langsung sebagai bahasa sumber. Untuk teks pendek
    // yang belum cukup kuat dideteksi dan select masih Indonesia, serahkan
    // deteksi kepada penyedia terjemahan (`auto`) agar teks Inggris tidak
    // dianggap sudah berbahasa Indonesia lalu dikembalikan tanpa terjemahan.
    const detectedSource = detectLanguageByText(text);
    const selectedSource = normalizeLocale(el.bahasa.value || '');
    const sourceLanguage = detectedSource || (selectedSource.startsWith('id') ? 'auto' : selectedSource) || 'auto';
    const result = await translationService.translate(text, sourceLanguage, (percent, sessionId) => {
      appState.transitionTranslation('loading', { progress:percent, sessionId });
      onProgress?.(percent);
    });
    return result.text;
  }

  /* ---------- pecah teks menjadi kalimat ---------- */
  // Mengembalikan potongan beserta posisi aslinya agar tampilan pembaca identik dengan teks yang ditempel
  // Koma TIDAK memecah potongan: mesin suara memberi jeda koma yang singkat,
  // jauh lebih cepat daripada jeda antar-ucapan (titik). Kalimat panjang
  // hanya dipotong bila > max, dan sebisa mungkin di koma.
  /* ---------- pemutaran ---------- */
  let queue = [], idx = 0, state = 'idle', token = 0, source = '', speechCancelled = false, chunkTimer = null, stalledRetries = 0;
  let currentCharOffset = 0, pendingResumeIndex = 0, activeHistoryText = null, saveTimer = null;
  let historyController;
  function historyTitleOf(text){
    const line = (text || '').split(/\r?\n/).find(entry => entry.trim());
    return line ? line.trim() : '';
  }
  function updatePlayerTitle(){
    if (!el.pTitle) return;
    const title = activeHistoryText ? historyTitleOf(activeHistoryText) : '';
    el.pTitle.textContent = title;
    el.pTitle.title = title;
    el.pTitle.hidden = !title;
  }
  // Menandai riwayat yang sedang aktif dibacakan agar daftar riwayat dapat
  // menyorot entri tersebut tanpa menunggu perubahan penyimpanan.
  function setActiveHistory(text){
    const next = text ? text.trim() : null;
    if (next === activeHistoryText) return;
    activeHistoryText = next;
    updatePlayerTitle();
    historyController?.render();
  }
  // undefined = belum ada sesi, sehingga Uji Suara mengikuti select.
  // null = sesi sengaja tidak menemukan voice khusus dan hanya memakai lang.
  let playbackVoice, playbackLang = null;

  function cancelSpeech(){
    clearTimeout(chunkTimer);
    chunkTimer = null;
    speechService.cancel();
    speechCancelled = true;
  }
  let wakeLockMessage = '';

  function setWakeLockMessage(message, warning = false){
    const previous = wakeLockMessage;
    wakeLockMessage = message;
    el.player.dataset.wakeLock = warning ? 'warning' : message ? 'active' : 'off';
    el.player.title = message;
    // Setelah penahan diambil ulang, hapus pesan peringatan lama agar status
    // tidak terlihat seolah bacaan gagal.
    if (state === 'playing' && previous && !warning && message && el.status.textContent === previous) {
      el.status.textContent = '';
    }
  }

  const wakeLockService = createWakeLockService({
    onStatus:setWakeLockMessage,
    messages:{
      insecure:() => t('wake.insecure'),
      unsupported:() => t('wake.unsupported'),
      held:() => t('wake.held'),
      released:() => t('wake.released'),
      denied:name => t('wake.denied', { code: name ? t('wake.code', { name }) : '' })
    }
  });

  function readingSessionSnapshot(status = state) {
    const text = el.teks.value.replace(/\r/g, '');
    if (!text.trim()) return null;
    const voice = playbackVoice || voices.find(item => item.name === el.suara.value);
    return {
      text,
      historyCreatedAt:null,
      chunkIndex:Math.max(0, idx),
      charOffset:Math.max(0, currentCharOffset),
      status:status === 'playing' ? 'playing' : 'paused',
      language:playbackLang || el.bahasa.value,
      voiceURI:voice?.voiceURI || null,
      voiceName:voice?.name || el.suara.value || null,
      rate:+el.rate.value,
      pitch:+el.pitch.value,
      volume:+el.volume.value,
      textSize:+el.textSize.value,
      timestamp:new Date().toISOString()
    };
  }

  function saveReadingSession(immediate = false) {
    const write = () => {
      saveTimer = null;
      const session = readingSessionSnapshot();
      if (!session) return;
      storage.setReadingSession(session);
      historyController?.updateProgress(activeHistoryText || session.text, session);
    };
    if (immediate) {
      clearTimeout(saveTimer);
      write();
      return;
    }
    if (!saveTimer) saveTimer = setTimeout(write, 700);
  }

  // Tombol Resume hanya bermakna jika memang ada posisi tersimpan; tanpa
  // progres, tombol Restart menjadi Start dari awal saja.
  function setResumeLabels(canResume) {
    if (el.resumeLast) el.resumeLast.hidden = !canResume;
    const resumeLabel = el.resumeLast?.querySelector('.resume-btn__text');
    if (resumeLabel) resumeLabel.textContent = t('resume.resume');
    const restartLabel = el.restartReading?.querySelector('.resume-btn__text');
    if (restartLabel) restartLabel.textContent = canResume ? t('resume.restart') : t('resume.start');
  }

  function showResumeChoice(session, message = t('msg.sessionRestored')) {
    if (!session?.text) return false;
    el.teks.value = session.text;
    setActiveHistory(session.text);
    updateCount();
    queue = chunkText(session.text);
    source = session.text;
    pendingResumeIndex = Math.min(Math.max(0, session.chunkIndex || 0), Math.max(0, queue.length - 1));
    idx = pendingResumeIndex;
    currentCharOffset = Math.max(0, session.charOffset || 0);
    setResumeLabels(pendingResumeIndex > 0 || currentCharOffset > 0);
    readerController.render(source, queue);
    readerController.mark(idx);
    // Setelah memilih riwayat, pratinjau harus langsung menampilkan posisi
    // terakhir bacaan tanpa menunggu pemutaran atau gulir pengguna selesai.
    userScrollAt = 0;
    followPaused = false;
    if (el.followBtn) el.followBtn.hidden = true;
    readerController.center(idx);
    readerController.markWord(idx, currentCharOffset);
    setProgress(idx);
    recalcTime();
    el.resumeActions.hidden = false;
    el.status.textContent = message;
    syncFooterState();
    if (el.readerFullTitle && fullPreviewOpen) el.readerFullTitle.textContent = previewTitle();
    return true;
  }

  // Di mobile tata letak tandan vertikal: teks sumber di atas, pratinjau di
  // bawah. Setelah memilih riwayat, bawa pengguna langsung ke pratinjau agar
  // tombol Lanjutkan/Mulai di awal terlihat dan tidak terklik Putar biasa.
  function focusPreviewOnMobile() {
    if (!el.previewPane || !matchMedia('(max-width: 900px)').matches) return;
    requestAnimationFrame(() => {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.previewPane.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    });
  }

  function restoreStoredSession() {
    const session = storage.getReadingSession();
    if (!session) return false;
    setVal('rate', session.rate);
    setVal('pitch', session.pitch);
    setVal('volume', session.volume);
    setVal('textSize', session.textSize);
    return showResumeChoice(session);
  }

  const isMobileAudioKeepAwake = () => matchMedia('(max-width: 600px)').matches;

  // Layar bisa sempat mati/terkunci (tombol daya, kebijakan perangkat, atau
  // penahan layar yang dilepas sistem). Saat halaman kembali terlihat, penahan
  // layar, audio keep-awake, dan ucapan harus dipulihkan — termasuk ketika
  // fitur kunci layar TTS sedang aktif.
  function resumePlaybackAfterVisible() {
    if (state !== 'playing' || document.visibilityState !== 'visible') return;
    if (isMobileAudioKeepAwake()) wakeLockService.keepAudioAwake(true);
    wakeLockService.hold(true);
    // Jangan memulai ulang bila ucapan masih berjalan atau sedang dijadwalkan.
    if (chunkTimer || synth.speaking || synth.pending) return;
    const restored = storage.getReadingSession();
    if (restored?.status !== 'playing') return;
    try { jumpTo(Math.min(restored.chunkIndex, queue.length - 1)); }
    catch { showResumeChoice(restored, t('msg.bgStopped')); }
  }

  document.addEventListener('visibilitychange', async () => {
    try {
      if (document.visibilityState === 'hidden') {
        saveReadingSession(true);
        await wakeLockService.handleVisibilityChange();
        return;
      }
      await wakeLockService.handleVisibilityChange();
      resumePlaybackAfterVisible();
      if (locked){
        // Overlay kunci tetap dipertahankan; segarkan status dan sisa waktu.
        syncLockOverlay();
      }
    } catch {
      const restored = storage.getReadingSession();
      if (restored) showResumeChoice(restored, t('msg.bgStopped'));
    }
  });

  // Page Lifecycle (Chrome Android): halaman yang di-freeze di latar juga
  // dipulihkan lewat event `resume` walau visibilitychange tidak berpasangan.
  document.addEventListener('resume', resumePlaybackAfterVisible);
  window.addEventListener('focus', () => {
    if (document.visibilityState === 'visible') resumePlaybackAfterVisible();
  });

  // Beberapa browser Chromium turunan hanya mengizinkan permintaan Wake Lock
  // dan resume AudioContext langsung dari interaksi pengguna. Coba lagi pada
  // sentuhan saat membaca.
  document.addEventListener('pointerdown', () => {
    if (state !== 'playing') return;
    if (isMobileAudioKeepAwake()) wakeLockService.keepAudioAwake(true);
    // hold(true) idempoten: mengambil ulang wake lock bila hilang sekaligus
    // memastikan video keep-awake kembali diputar setelah gestur pengguna.
    wakeLockService.hold(true)?.catch?.(() => {});
  }, { passive:true });

  function setState(s){
    state = s;
    // Oscillator keep-awake membantu perangkat mobile, tetapi pada audio
    // desktop tertentu justru berebut kanal dengan speech synthesis dan
    // membuat suara patah-patah.
    if (s === 'playing') {
      if (isMobileAudioKeepAwake()) wakeLockService.keepAudioAwake(true);
      wakeLockService.hold(true);
    } else if (s === 'preparing') {
      // Sesi baru (termasuk terjemahan) tetap menahan layar agar tidak mati
      // sebelum pemutaran dimulai. AudioContext dibuat di sini karena
      // preparing masih berjalan di dalam gestur klik pengguna.
      if (isMobileAudioKeepAwake()) wakeLockService.keepAudioAwake(true);
      wakeLockService.hold(true);
    } else {
      // Jeda/berhenti: lepas penahan layar dan suspend audio keep-awake.
      // AudioContext tidak ditutup agar bisa di-resume tanpa gestur baru.
      wakeLockService.keepAudioAwake(false);
      wakeLockService.hold(false);
    }
    el.player.dataset.state = s;
    const lbl = s === 'playing' ? t('player.pause') : s === 'paused' ? t('player.resume') : s === 'preparing' ? t('player.preparing') : t('player.play');
    el.putar.setAttribute('aria-label', lbl);
    el.putar.title = lbl + (s === 'playing' ? '' : ' (Ctrl+Enter)');
    el.putar.disabled = s === 'preparing';
    el.berhenti.disabled = s === 'idle';
    el.uji.disabled = s !== 'idle';
    el.mundur.disabled = el.maju.disabled = s === 'idle';
    if (s === 'paused') el.pLabel.textContent = t('status.paused');
    if (s === 'playing') startClock(); else stopClock();
    if (s === 'playing' && wakeLockMessage) el.status.textContent = wakeLockMessage;
    syncLockOverlay();
  }
  const playerController = createPlayerController({ appState, onStateChange:setState });
  const speechService = createSpeechService({ synth, Utterance:SpeechSynthesisUtterance, matchMedia, acronymPronunciations });
  const readerController = createReaderController({
    reader:el.reader,
    empty:$('reader-empty'),
    player:el.player,
    panel:el.panel,
    // Saat pengguna menggulir sendiri di pratinjau penuh, auto-scroll berhenti
    // sampai tombol "Kembali ke bacaan" ditekan (userScrollAt dibuat segar).
    getLastUserScroll:() => (followPaused ? Date.now() : userScrollAt),
    chunkTitle:() => t('reader.chunkTitle'),
    onSelect:index => jumpTo(index)
  });

  /* ---------- waktu: sisa / total (satu rumus estimasi) ---------- */
  const CPS = 14; // perkiraan karakter/detik pada 1x; juga dipakai karaoke
  let remaining = 0, totalSeconds = 0, clock = null, timeActive = false;

  function showTime(){
    const label = describeTime(remaining, totalSeconds, timeActive, t('time.aria'));
    el.pTime.textContent = label.text;
    el.pTime.setAttribute('aria-label', label.ariaLabel);
    if (el.kunciWaktu) el.kunciWaktu.textContent = label.text;
  }
  // Total = estimasi seluruh teks, sisa = estimasi mulai chunk aktif.
  // Keduanya memakai estimateSeconds() yang sama (tidak ada dua rumus).
  // Sebelum diputar, antrean belum ada; teks mentah dipakai sebagai satu chunk
  // agar total sudah terlihat tanpa membuat rumus kedua.
  function timeQueue(){
    if (queue.length) return { chunks:queue, start:idx };
    const text = el.teks.value.replace(/\r/g, '');
    return text.trim() ? { chunks:[{ text }], start:0 } : { chunks:[], start:0 };
  }
  function recalcTime(){
    const { chunks, start } = timeQueue();
    timeActive = chunks.length > 0;
    if (!timeActive){
      totalSeconds = 0;
      remaining = 0;
    } else {
      const rate = +el.rate.value || 1;
      totalSeconds = estimateSeconds(chunks, 0, rate, CPS);
      remaining = estimateSeconds(chunks, start, rate, CPS);
    }
    showTime();
  }

  function startClock(){
    stopClock();
    clock = setInterval(() => {
      remaining = clampRemaining(remaining - 1, totalSeconds);
      showTime();
      syncLockOverlay();
    }, 1000);
  }
  function stopClock(){ clearInterval(clock); clock = null; }
  el.rate.addEventListener('input', () => recalcTime());

  /* ---------- Fitur A: footer pemutar melayang ---------- */
  const docEl = document.documentElement;
  function measureFooter(){
    if (!el.dock) return;
    const height = el.dock.getBoundingClientRect().height;
    docEl.style.setProperty('--footer-h', Math.max(0, Math.round(height)) + 'px');
  }
  if (el.dock){
    measureFooter();
    if (typeof ResizeObserver === 'function'){
      try { new ResizeObserver(measureFooter).observe(el.dock); } catch {}
    }
    window.addEventListener('resize', measureFooter);
    window.addEventListener('orientationchange', () => setTimeout(measureFooter, 120));
  }

  function focusSafely(node){
    if (!node) return;
    try { node.focus({ preventScroll:true }); } catch { try { node.focus(); } catch {} }
  }

  function syncFooterState(){
    const filled = el.teks.value.trim().length > 0;
    if (el.kunci) el.kunci.disabled = !filled;
    if (el.perbesarFooter) el.perbesarFooter.disabled = !filled;
    if (el.perbesar) el.perbesar.disabled = !filled;
    if (el.dock) el.dock.dataset.empty = filled ? 'false' : 'true';
    syncLockNote();
    measureFooter();
  }

  // Keyboard layar: sembunyikan footer saat mengetik agar area ketik tidak tertutup.
  const isTextField = node => Boolean(node && node.matches &&
    node.matches('textarea, input[type="search"], input[type="text"], input:not([type]), [contenteditable="true"]'));
  // Hanya perangkat dengan keyboard virtual (pointer kasar) yang menyembunyikan
  // footer saat mengetik; desktop cukup mengandalkan pemantauan visualViewport.
  const canHaveSoftKeyboard = () => Boolean(window.visualViewport) && matchMedia('(pointer: coarse)').matches;
  function setDockHidden(hidden){
    if (!el.dock) return;
    if (hidden) el.dock.dataset.hidden = 'true';
    else el.dock.removeAttribute('data-hidden');
  }
  document.addEventListener('focusin', event => {
    if (canHaveSoftKeyboard() && isTextField(event.target)) setDockHidden(true);
  });
  document.addEventListener('focusout', event => {
    if (!isTextField(event.target)) return;
    setTimeout(() => {
      if (!isTextField(document.activeElement)) setDockHidden(false);
    }, 140);
  });
  if (window.visualViewport){
    const viewport = window.visualViewport;
    const syncViewport = () => {
      const focused = isTextField(document.activeElement);
      setDockHidden(focused && viewport.height < window.innerHeight * 0.82);
      measureFooter();
    };
    viewport.addEventListener('resize', syncViewport);
    viewport.addEventListener('scroll', syncViewport);
  }

  /* ---------- Fitur B: pratinjau penuh ---------- */
  let fullPreviewOpen = false, followPaused = false, fullHistoryPushed = false, lastPreviewOpener = null;

  function previewTitle(){
    const text = (source || el.teks.value || '').replace(/\s+/g, ' ').trim();
    if (!text) return t('preview.empty');
    return text.length > 90 ? text.slice(0, 90).trimEnd() + '…' : text;
  }

  function setFullPreview(open, options = {}){
    const pane = el.previewPane;
    if (!pane || open === fullPreviewOpen) return;
    fullPreviewOpen = open;
    pane.classList.toggle('is-full', open);
    docEl.classList.toggle('is-full-preview', open);
    [el.perbesar, el.perbesarFooter].forEach(button => {
      if (button) button.setAttribute('aria-expanded', String(open));
    });
    followPaused = false;
    if (el.followBtn) el.followBtn.hidden = true;
    if (open){
      // Dialog non-modal: footer tetap di atasnya dan tetap berfungsi.
      pane.setAttribute('role', 'dialog');
      pane.setAttribute('aria-modal', 'false');
      pane.setAttribute('aria-label', t('preview.fullDialog'));
      if (el.readerFullTitle) el.readerFullTitle.textContent = previewTitle();
      measureFooter();
      focusSafely(el.tutupPratinjau);
    } else {
      pane.removeAttribute('role');
      pane.removeAttribute('aria-modal');
      pane.removeAttribute('aria-label');
      const opener = lastPreviewOpener && document.contains(lastPreviewOpener) ? lastPreviewOpener : el.perbesar;
      focusSafely(opener);
      measureFooter();
    }
    store.set('tts:pratinjau_penuh', open);
    if (options.updateHistory === false) return;
    // Satu entri riwayat saja: gestur Back menutup mode penuh, bukan
    // meninggalkan halaman. X/Esc memanggil history.back() sekali.
    if (open && !fullHistoryPushed){
      try { history.pushState({ ttsFullPreview:true }, ''); fullHistoryPushed = true; } catch {}
    } else if (!open && fullHistoryPushed){
      fullHistoryPushed = false;
      try { history.back(); } catch {}
    }
  }

  window.addEventListener('popstate', () => {
    if (!fullPreviewOpen) return;
    fullHistoryPushed = false;
    setFullPreview(false, { updateHistory:false });
  });

  [el.perbesar, el.perbesarFooter].forEach(button => {
    if (!button) return;
    button.onclick = () => {
      lastPreviewOpener = button;
      setFullPreview(!fullPreviewOpen);
    };
  });
  if (el.tutupPratinjau) el.tutupPratinjau.onclick = () => setFullPreview(false);
  if (el.teksKecil) el.teksKecil.onclick = () => setVal('textSize', +el.textSize.value - +el.textSize.step);
  if (el.teksBesar) el.teksBesar.onclick = () => setVal('textSize', +el.textSize.value + +el.textSize.step);

  // Auto-scroll "ikuti bacaan": berhenti saat pengguna menggulir sendiri.
  if (el.reader){
    ['wheel', 'touchmove'].forEach(type =>
      el.reader.addEventListener(type, () => {
        if (!fullPreviewOpen) return;
        followPaused = true;
        if (el.followBtn) el.followBtn.hidden = false;
      }, { passive:true }));
  }
  if (el.followBtn){
    el.followBtn.onclick = () => {
      followPaused = false;
      el.followBtn.hidden = true;
      userScrollAt = 0;
      readerController.center(idx);
      readerController.markWord(idx, currentCharOffset);
    };
  }

  /* ---------- Fitur D: kunci layar ---------- */
  const HOLD_TO_UNLOCK_MS = 1500;
  let locked = false, holdActive = false, holdStartedAt = 0, holdFrame = null, completedSession = false;

  function syncLockNote(){
    if (!el.lockNote) return;
    el.lockNote.hidden = storage.getLockHintDismissed() || locked || !el.teks.value.trim();
  }

  function lockStatusLabel(){
    if (completedSession) return t('lock.statusFinished');
    if (state === 'playing') return t('lock.statusPlaying');
    if (state === 'paused') return t('lock.statusPaused');
    if (state === 'preparing') return t('lock.statusPreparing');
    return queue.length ? t('lock.statusReady') : t('lock.statusWaiting');
  }

  function syncLockOverlay(){
    if (!locked || !el.lockOverlay) return;
    if (el.lockText) el.lockText.textContent = previewTitle();
    if (el.lockStatus) el.lockStatus.textContent = lockStatusLabel();
    if (el.lockBar){
      // Memakai angka sisa/total yang sama (bukan rumus baru) supaya bar
      // bergerak halus walau antrean hanya berisi satu chunk.
      const done = totalSeconds > 0
        ? 1 - clampRemaining(remaining, totalSeconds) / totalSeconds
        : (queue.length ? Math.min(idx, queue.length) / queue.length : 0);
      el.lockBar.style.width = Math.round(Math.min(1, Math.max(0, done)) * 100) + '%';
    }
    if (el.kunciWaktu) el.kunciWaktu.textContent = el.pTime.textContent;
  }

  function requestFullscreenBestEffort(enter){
    try {
      if (enter){
        const target = docEl;
        if (!document.fullscreenElement && target && typeof target.requestFullscreen === 'function'){
          const result = target.requestFullscreen();
          if (result && typeof result.catch === 'function') result.catch(() => {});
        }
      } else if (document.fullscreenElement && typeof document.exitFullscreen === 'function'){
        const result = document.exitFullscreen();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      }
    } catch {}
  }

  function updateHoldProgress(value){
    if (!el.bukaKunci) return;
    const clamped = Math.min(1, Math.max(0, Number(value) || 0));
    el.bukaKunci.style.setProperty('--hold', String(clamped));
  }
  function endHold(){
    holdActive = false;
    holdStartedAt = 0;
    if (holdFrame) cancelAnimationFrame(holdFrame);
    holdFrame = null;
    updateHoldProgress(0);
  }
  function beginHold(){
    if (!locked || holdActive) return;
    holdActive = true;
    holdStartedAt = Date.now();
    updateHoldProgress(0);
    const step = () => {
      if (!holdActive || !locked) return;
      const ratio = (Date.now() - holdStartedAt) / HOLD_TO_UNLOCK_MS;
      if (ratio >= 1){ endHold(); setLocked(false); return; }
      updateHoldProgress(ratio);
      holdFrame = requestAnimationFrame(step);
    };
    holdFrame = requestAnimationFrame(step);
  }

  function setLocked(on, options = {}){
    const persist = options.persist !== false;
    // Saat memulihkan kunci setelah reload tidak ada gestur pengguna, jadi
    // fullscreen tidak diminta (menghindari peringatan browser).
    const gesture = options.gesture !== false;
    if (on && !el.teks.value.trim()) return false;
    if (on === locked) return true;
    locked = on;
    docEl.classList.toggle('tts-locked', on);
    if (el.lockOverlay) el.lockOverlay.hidden = !on;
    if (el.kunci) el.kunci.setAttribute('aria-pressed', String(on));
    endHold();
    if (on){
      syncLockOverlay();
      if (persist) store.set('tts:kunci_layar', true);
      // Pemutaran tidak diubah sama sekali; penahan layar dan audio keep-awake
      // dipertahankan selama fitur kunci layar TTS aktif.
      if (state === 'playing') {
        if (isMobileAudioKeepAwake()) wakeLockService.keepAudioAwake(true);
        wakeLockService.hold(true)?.catch?.(() => {});
      }
      if (gesture) requestFullscreenBestEffort(true);
      focusSafely(el.bukaKunci);
    } else {
      // Membuka kunci menghapus penanda agar tidak pernah pulih terkunci.
      if (persist) store.set('tts:kunci_layar', false);
      if (gesture) requestFullscreenBestEffort(false);
      focusSafely(el.kunci);
    }
    syncLockNote();
    return true;
  }

  if (el.bukaKunci){
    el.bukaKunci.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      beginHold();
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(type =>
      el.bukaKunci.addEventListener(type, endHold));
    el.bukaKunci.addEventListener('contextmenu', event => event.preventDefault());
    // Desktop: menahan Spasi/Enter 1,5 detik, bukan satu ketukan.
    el.bukaKunci.addEventListener('keydown', event => {
      if (event.key !== ' ' && event.key !== 'Enter' && event.key !== 'Spacebar') return;
      event.preventDefault();
      if (event.repeat) return;
      beginHold();
    });
    el.bukaKunci.addEventListener('keyup', event => {
      if (event.key !== ' ' && event.key !== 'Enter' && event.key !== 'Spacebar') return;
      event.preventDefault();
      endHold();
    });
    el.bukaKunci.addEventListener('blur', endHold);
  }
  if (el.lockOverlay){
    el.lockOverlay.addEventListener('keydown', event => {
      if (event.key === 'Tab'){ event.preventDefault(); focusSafely(el.bukaKunci); }
    });
  }
  if (el.kunci) el.kunci.onclick = () => setLocked(!locked);
  if (el.closeLockNote){
    el.closeLockNote.onclick = () => {
      storage.setLockHintDismissed(true);
      syncLockNote();
    };
  }

  // Saat terkunci, telan semua sentuhan di luar tombol buka kunci.
  const swallowWhileLocked = event => {
    if (!locked) return;
    if (el.bukaKunci && el.bukaKunci.contains(event.target)) return;
    if (event.cancelable) event.preventDefault();
  };
  ['touchstart', 'touchmove'].forEach(type =>
    document.addEventListener(type, swallowWhileLocked, { passive:false }));
  document.addEventListener('wheel', swallowWhileLocked, { passive:false });

  // Antrean chunk lama harus dibuang bila teks diubah saat tidak memutar,
  // supaya total/sisa waktu tidak dihitung dari teks sebelumnya.
  function dropStaleQueue(){
    if (state !== 'idle' || !queue.length) return;
    if (el.teks.value.replace(/\r/g, '') === source) return;
    queue = [];
    idx = 0;
    el.pCount.textContent = '';
    el.pBar.style.width = '0%';
  }

  el.teks.addEventListener('input', () => {
    dropStaleQueue();
    if (state === 'idle') recalcTime();
    syncFooterState();
    if (fullPreviewOpen && el.readerFullTitle) el.readerFullTitle.textContent = previewTitle();
  });

  /* ---------- skip mundur / maju (per kalimat) ---------- */
  function skip(dir){
    if (state === 'idle' || !queue.length) return;
    playerController.skip({ index:idx, queueLength:queue.length });
    jumpTo(Math.min(queue.length - 1, Math.max(0, idx + dir)));
  }
  el.mundur.onclick = () => skip(-1);
  el.maju.onclick = () => skip(1);

  function setProgress(done){
    const n = queue.length || 1;
    el.pBar.style.width = (done / n * 100) + '%';
    el.pCount.textContent = queue.length ? Math.min(idx + 1, queue.length) + ' / ' + queue.length : '';
    syncLockOverlay();
  }

  function speechSnapshot(voice = playbackVoice, lang = playbackLang){
    return Object.freeze({
      voice,
      lang:lang || voice?.lang || el.bahasa.value || 'en-US',
      rate:+el.rate.value,
      pitch:+el.pitch.value,
      volume:+el.volume.value
    });
  }

  function say(text, onend, onerror, onboundary, snapshot = speechSnapshot()){
    speechCancelled = false;
    return speechService.speak(text, snapshot, onend, onerror, onboundary);
  }

  function jumpTo(i){
    token++; cancelSpeech();
    idx = i;
    currentCharOffset = 0;
    saveReadingSession();
    playerController.skip({ index:idx, queueLength:queue.length });
    // Android Chrome sering membuang speak() yang dipanggil tepat setelah
    // cancel(); beri jeda singkat agar suara benar-benar keluar.
    const myToken = token;
    chunkTimer = setTimeout(() => { chunkTimer = null; next(myToken); }, 120);
  }

  function next(myToken){
    if (myToken !== token) return;
    if (idx >= queue.length){ finish(t('msg.finished'), true); return; }
    currentCharOffset = 0;
    saveReadingSession();
    readerController.mark(idx);
    readerController.center(idx);
    el.pLabel.textContent = t('status.playing');
    setProgress(idx);
    recalcTime();
    el.status.textContent = '';
    if (myToken !== token) return;
    let karaokeChar = 0;
    let karaokeAt = performance.now();
    let hasKaraokeBoundary = false;
    const fallbackCps = CPS * (+el.rate.value || 1);
    readerController.markWord(idx, 0);
    const karaokeTimer = setInterval(() => {
      if (myToken !== token || state !== 'playing') {
        clearInterval(karaokeTimer);
        return;
      }
      // Setelah voice memberikan posisi kata yang sebenarnya, jangan lagi
      // menebak maju. Estimasi waktu hanya dipakai untuk voice/browser yang
      // sama sekali tidak menyediakan event boundary.
      if (hasKaraokeBoundary) return;
      const elapsed = (performance.now() - karaokeAt) / 1000;
      const estimatedChar = karaokeChar + elapsed * fallbackCps;
      readerController.markWord(idx, Math.floor(estimatedChar));
    }, 90);
    say(queue[idx].text, () => {
      clearInterval(karaokeTimer);
      if (myToken !== token) return;
      stalledRetries = 0;
      const advance = () => {
        chunkTimer = null;
        if (myToken !== token) return;
        if (state === 'paused') {
          chunkTimer = setTimeout(advance, 100);
          return;
        }
        idx++; next(myToken);
      };
      advance();
    }, e => {
      clearInterval(karaokeTimer);
      if (myToken !== token) return;
      if (e.error === 'stalled' && playbackVoice && !playbackVoice.localService) {
        const localFallback = voices.find(voice =>
          voice.localService && normalizeLocale(voice.lang) === normalizeLocale(playbackLang || playbackVoice.lang)
        );
        if (localFallback) {
          playbackVoice = localFallback;
          playbackLang = localFallback.lang;
          stalledRetries = 0;
          el.status.textContent = t('msg.onlineLost', { name: localFallback.name });
          jumpTo(idx);
          return;
        }
      }
      if (e.error === 'stalled' && stalledRetries < 3) {
        stalledRetries++;
        el.status.textContent = playbackVoice?.localService
          ? t('msg.deviceStalled')
          : t('msg.onlineStalled');
        jumpTo(idx);
        return;
      }
      finish(e.error === 'stalled'
        ? t('msg.stalledFinal')
        : t('msg.voiceError', { error: e.error }));
    }, event => {
      if (myToken !== token || state !== 'playing') return;
      const boundaryChar = event.charIndex || 0;
      const boundaryAt = performance.now();
      hasKaraokeBoundary = true;
      karaokeChar = boundaryChar;
      currentCharOffset = boundaryChar;
      karaokeAt = boundaryAt;
      readerController.markWord(idx, karaokeChar);
      saveReadingSession();
    });
  }

  function finish(msg, completed){
    if (!completed) saveReadingSession(true);
    token++; cancelSpeech();
    translationService.cancel();
    appState.transitionTranslation('idle', { progress:0 });
    if (completed){ readerController.complete(); el.pBar.style.width = '100%'; }
    else { readerController.clear(); el.pBar.style.width = '0%'; }
    idx = 0;
    el.pCount.textContent = '';
    completedSession = Boolean(completed);
    if (completed){ remaining = 0; showTime(); } else { recalcTime(); }
    el.pLabel.textContent = completed ? t('status.finished') : t('status.ready');
    el.status.textContent = msg;
    setActiveHistory(null);
    playerController.stop(msg);
    wakeLockService.dispose();
    if (completed) storage.clearReadingSession();
    syncLockOverlay();
    syncFooterState();
  }

  function cancelActiveSession(message = ''){
    const translationStatus = appState.getSnapshot().translation.status;
    if (state === 'idle' && translationStatus !== 'loading') return false;
    token++;
    cancelSpeech();
    translationService.cancel();
    appState.transitionTranslation('cancelled', { progress:0, sessionId:token });
    setTranslationProgress('hidden');
    queue = [];
    idx = 0;
    completedSession = false;
    recalcTime();
    el.pCount.textContent = '';
    el.pBar.style.width = '0%';
    el.pLabel.textContent = t('status.ready');
    setActiveHistory(null);
    playerController.stop(message);
    if (message) el.status.textContent = message;
    syncLockOverlay();
    syncFooterState();
    return true;
  }

  async function start(resumeIndex = 0){
    const original = el.teks.value.replace(/\r/g, '');
    if (!original.trim()){ el.status.textContent = t('msg.emptyText'); el.teks.focus(); return; }
    if (state !== 'idle') return;
    // Deteksi bahasa sumber hanya boleh mengubah kontrol ketika mode ASLI.
    // Pada mode ID, updateTranslateMode() sudah memilih bahasa dan suara
    // Indonesia. Pemanggilan deteksi tanpa syarat sebelumnya mengembalikan
    // dropdown ke English tepat saat tombol Putar ditekan, walaupun teks hasil
    // terjemahan tetap dibacakan dengan playbackVoice Indonesia.
    if (readMode() === 'original') applyDetectedLanguage();
    // PlayerController memiliki lifecycle sesi UI. Token lokal hanya menjaga
    // callback utterance/timer lama agar tidak dapat memajukan antrean baru.
    const startToken = ++token;
    const playerSession = playerController.prepare();
    completedSession = false;
    source = original;
    playbackVoice = voices.find(x => x.name === el.suara.value) || null;
    playbackLang = el.bahasa.value || playbackVoice?.lang || 'en-US';
    if (readMode() === 'id') {
      el.status.textContent = '';
      setTranslationProgress('loading', 0);
      appState.transitionTranslation('loading', { progress:0 });
      try {
        const translated = await translateToIndonesian(original, percent => {
          if (startToken !== token) return;
          setTranslationProgress('loading', percent);
        });
        if (startToken !== token || !playerController.isCurrent(playerSession)) return;
        source = translated;
        playbackVoice = voices.find(v => normalizeLocale(v.lang).startsWith('id') && /google/i.test(v.name))
          || voices.find(v => normalizeLocale(v.lang).startsWith('id'))
          || null;
        playbackLang = playbackVoice?.lang || 'id-ID';
        const outputVoice = playbackVoice?.name || t('msg.defaultVoice');
        setTranslationProgress('done', 100);
        appState.transitionTranslation('done', { progress:100 });
        el.status.textContent = t('msg.indonesianVoice', { voice: outputVoice });
      } catch (error) {
        if (error.code === 'ABORTED' || startToken !== token || !playerController.isCurrent(playerSession)) return;
        setTranslationProgress('error', 0);
        appState.transitionTranslation('error', { progress:0 });
        const reason = ({ TIMEOUT:t('err.timeout'), NETWORK:t('err.network'), PROVIDER_FAILED:t('err.provider'), EMPTY_RESULT:t('err.empty') })[error.code] || error.message || t('err.generic');
        el.status.textContent = t('msg.translateFailed', { reason });
        playerController.stop(t('msg.translateStopped'));
        return;
      }
    } else {
      setTranslationProgress('hidden');
    }
    if (startToken !== token || !playerController.isCurrent(playerSession)) return;
    if (!speechCancelled && (synth.speaking || synth.pending)) cancelSpeech();
    queue = chunkText(source); idx = Math.min(Math.max(0, resumeIndex), Math.max(0, queue.length - 1)); stalledRetries = 0;
    currentCharOffset = 0;
    // Mulai memutar adalah tindakan pengguna: auto-scroll langsung aktif
    // kembali tanpa menunggu jeda gulir sebelumnya habis.
    userScrollAt = 0;
    followPaused = false;
    readerController.render(source, queue);
    playerController.play({ index:idx, queueLength:queue.length });
    historyController.add(original.trim());
    setActiveHistory(original.trim());
    el.resumeActions.hidden = true;
    updateMediaSession();
    saveReadingSession(true);
    next(startToken);
  }

  // Catatan: synth.pause()/resume() tidak andal di mobile (Android Chrome sering
  // diam setelah resume dan onend tidak pernah terpanggil). Karena itu jeda =
  // hentikan ucapan, lanjut = ucapkan ulang kalimat yang sedang aktif.
  function pause(){
    saveReadingSession(true);
    token++; cancelSpeech();
    playerController.pause({ index:idx, queueLength:queue.length });
    setProgress(idx);
    recalcTime();
  }
  function resume(){
    el.pLabel.textContent = t('status.playing');
    playerController.resume({ index:idx, queueLength:queue.length });
    jumpTo(idx);
  }

  el.putar.onclick = () => {
    if (state === 'playing'){ pause(); return; }
    if (state === 'paused'){ resume(); return; }
    start();
  };

  el.resumeLast.onclick = () => start(pendingResumeIndex);
  el.restartReading.onclick = () => {
    pendingResumeIndex = 0;
    currentCharOffset = 0;
    el.resumeActions.hidden = true;
    start(0);
  };

  el.berhenti.onclick = () => {
    if (state === 'preparing') cancelActiveSession(t('msg.stopped'));
    else finish(t('msg.stopped'));
  };

  document.addEventListener('keydown', e => {
    // Saat terkunci, abaikan seluruh pintasan aplikasi. Hanya tombol buka
    // kunci (ditahan 1,5 detik) yang menangani Spasi/Enter.
    if (locked) return;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter'){ e.preventDefault(); el.putar.click(); }
    else if (e.key === 'Escape' && !el.panel.hidden) togglePanel(false);
    else if (e.key === 'Escape' && fullPreviewOpen){ e.preventDefault(); setFullPreview(false); }
    else if (e.key === 'Escape' && state !== 'idle') finish(t('msg.stopped'));
    else if (e.altKey && e.key === 'ArrowLeft'){ e.preventDefault(); skip(-1); }
    else if (e.altKey && e.key === 'ArrowRight'){ e.preventDefault(); skip(1); }
  });

  el.uji.onclick = () => {
    cancelSpeech();
    el.status.textContent = t('msg.testing');
    const selected = voiceService.snapshot(el.suara.value, el.bahasa.value);
    const snapshot = speechSnapshot(selected.voice, selected.lang);
    say(t('test.sample'), () => { el.status.textContent = ''; }, () => { el.status.textContent = t('msg.testFailed'); }, null, snapshot);
  };

  window.addEventListener('beforeunload', () => {
    saveReadingSession(true);
    cancelSpeech();
  });
  window.addEventListener('pagehide', () => {
    saveReadingSession(true);
    wakeLockService.dispose();
  });

  /* ---------- file & bersihkan ---------- */
  el.muat.onclick = () => el.berkas.click();
  el.berkas.onchange = async () => {
    const f = el.berkas.files[0]; if (!f) return;
    el.teks.value = await f.text(); updateCount();
    setActiveHistory(null);
    dropStaleQueue();
    syncFooterState();
    el.status.textContent = t('msg.fileLoaded', { name: f.name });
    el.berkas.value = '';
  };
  el.bersih.onclick = () => {
    el.teks.value = '';
    setActiveHistory(null);
    updateCount();
    dropStaleQueue();
    recalcTime();
    syncFooterState();
    el.teks.focus();
  };

  /* ---------- riwayat ---------- */
  function formatHistoryDate(createdAt){
    if (!createdAt) return t('history.oldDate');
    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime())) return t('history.invalidDate');
    return new Intl.DateTimeFormat(uiLang === 'en' ? 'en-US' : 'id-ID', {
      dateStyle:'medium',
      timeStyle:'short'
    }).format(date);
  }

  const deleteDialog = $('history-delete-dialog');
  const deletePreview = $('history-delete-preview');
  const deleteCancel = $('history-delete-cancel');
  const deleteConfirm = $('history-delete-confirm');
  let pendingDelete = null;
  deleteCancel.onclick = () => deleteDialog.close();
  deleteDialog.addEventListener('close', () => { pendingDelete = null; });
  deleteDialog.addEventListener('click', event => {
    if (event.target === deleteDialog) deleteDialog.close();
  });
  deleteConfirm.onclick = () => {
    if (!pendingDelete) return;
    const index = historyController.getItems().findIndex(item =>
      item.text === pendingDelete.text && item.createdAt === pendingDelete.createdAt
    );
    if (index !== -1) historyController.remove(index);
    if (pendingDelete.text === activeHistoryText) setActiveHistory(null);
    deleteDialog.close();
  };
  function confirmHistoryDeletion(item){
    pendingDelete = { text:item.text, createdAt:item.createdAt };
    deletePreview.textContent = item.text.split(/\r?\n/).find(line => line.trim())?.trim() || item.text;
    deleteDialog.showModal();
    deleteCancel.focus();
  }

  function renderHistory(history){
    el.riwayat.innerHTML = '';
    if (!history.length){
      const li = document.createElement('li');
      li.className = 'empty'; li.textContent = t('history.empty');
      el.riwayat.appendChild(li); return;
    }
    const pinnedCount = history.filter(item => item.pinned).length;
    history.forEach((item, i) => {
      const li = document.createElement('li');
      if (item.pinned) li.classList.add('is-pinned');
      const isActive = Boolean(activeHistoryText) && item.text === activeHistoryText;
      if (isActive) li.classList.add('is-active');
      const b = document.createElement('button');
      const firstLine = item.text.split(/\r?\n/).find(line => line.trim()) || item.text;
      const title = document.createElement('span');
      title.className = 'history-item__title';
      title.textContent = (item.pinned ? '📌 ' : '') + firstLine.trim();
      const dates = document.createElement('span');
      dates.className = 'history-item__dates';
      const date = document.createElement('time');
      date.className = 'history-item__datetime';
      date.textContent = t('history.first', { date: formatHistoryDate(item.createdAt) });
      date.dateTime = item.createdAt || '';
      dates.appendChild(date);
      if (item.lastReadAt) {
        const lastRead = document.createElement('time');
        lastRead.className = 'history-item__datetime';
        lastRead.textContent = t('history.last', { date: formatHistoryDate(item.lastReadAt) });
        lastRead.dateTime = item.lastReadAt;
        dates.appendChild(lastRead);
      }
      b.className = 'txt'; b.type = 'button'; b.title = item.text;
      if (isActive) b.setAttribute('aria-current', 'true');
      b.append(title, dates);
      b.onclick = () => {
        // Memuat riwayat lain saat masih memutar harus menghentikan sesi
        // lama lebih dulu; kalau tidak, antrean baru dan suara lama tercampur
        // dan tombol "Lanjutkan dari terakhir" tidak berfungsi karena state
        // masih dianggap sedang memutar.
        if (state !== 'idle' || appState.getSnapshot().translation.status === 'loading') {
          if (state !== 'idle') saveReadingSession(true);
          cancelActiveSession('');
        }
        historyController.touch(item.text);
        setActiveHistory(item.text);
        const session = {
          text:item.text,
          chunkIndex:item.progress?.chunkIndex || 0,
          charOffset:item.progress?.charOffset || 0
        };
        showResumeChoice(session, item.progress ? t('msg.historyLoadedProgress') : t('msg.historyLoadedStart'));
        focusPreviewOnMobile();
        // Sengaja tidak memfokuskan textarea: di ponsel fokus tersebut
        // memunculkan keyboard dan menutupi pratinjau bacaan.
      };
      const pin = document.createElement('button');
      pin.className = 'history-action history-pin';
      pin.type = 'button';
      pin.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m16 3 5 5-4 1-3 3-2 6-2-2-4 4-2-2 4-4-2-2 6-2 3-3z"/></svg>';
      pin.title = item.pinned ? t('history.unpin') : t('history.pin');
      pin.setAttribute('aria-label', pin.title);
      pin.setAttribute('aria-pressed', String(Boolean(item.pinned)));
      pin.disabled = !item.pinned && pinnedCount >= 3;
      if (pin.disabled) {
        pin.title = t('history.pinLimit');
        pin.setAttribute('aria-label', pin.title);
      }
      pin.onclick = () => historyController.togglePin(i);
      const d = document.createElement('button');
      d.className = 'history-action history-delete'; d.type = 'button';
      d.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6"/></svg>';
      d.title = t('history.delete');
      d.setAttribute('aria-label', t('history.delete'));
      d.onclick = () => confirmHistoryDeletion(item);
      li.append(b, pin, d); el.riwayat.appendChild(li);
    });
  }
  historyController = createHistoryController({ storage, onChange:renderHistory });
  historyController.render();
  setState('idle');
  el.androidWarning.hidden = !/Android/i.test(navigator.userAgent || '');

  function updateMediaSession(){
    if (!('mediaSession' in navigator)) return;
    try {
      const title = (source || el.teks.value).trim().replace(/\s+/g, ' ').slice(0, 80) || t('app.title');
      if ('MediaMetadata' in window) navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist:'Langsurya',
        album:t('media.album')
      });
      const actions = {
        play:() => state === 'paused' ? resume() : state === 'idle' ? start(pendingResumeIndex) : undefined,
        pause:() => state === 'playing' ? pause() : undefined,
        stop:() => finish(t('msg.stopped')),
        previoustrack:() => skip(-1),
        nexttrack:() => skip(1)
      };
      Object.entries(actions).forEach(([action, handler]) => {
        try { navigator.mediaSession.setActionHandler(action, handler); } catch {}
      });
    } catch {}
  }

  updateMediaSession();
  // Penanda riwayat dari sesi sebelumnya tidak boleh tertinggal setelah reload:
  // kalau tertinggal, menutup pratinjau bisa memundurkan halaman, bukan overlay.
  if (history.state && history.state.ttsFullPreview) {
    try { history.replaceState(null, ''); } catch {}
  }
  const restoredSession = restoreStoredSession();
  if (restoredSession){
    // Preferensi pratinjau penuh hanya dipulihkan bila ada sesi bacaan.
    if (store.get('tts:pratinjau_penuh', false) === true) setFullPreview(true);
    // Tanpa sesi bacaan jangan pernah mengunci (hindari terjebak terkunci).
    if (store.get('tts:kunci_layar', false) === true) setLocked(true, { persist:false, gesture:false });
  } else if (store.get('tts:kunci_layar', false) === true) {
    // Penanda kunci lama tanpa sesi tidak berguna; bersihkan agar konsisten.
    store.set('tts:kunci_layar', false);
  }
  applyUiLanguage();
  syncFooterState();
}

bootTtsApp();

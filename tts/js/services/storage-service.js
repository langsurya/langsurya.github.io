const VERSION_QUERY = new URL(import.meta.url).search;
const { MAX_HISTORY_ITEMS, SETTING_LIMITS, STORAGE_KEYS } =
  await import('../config/constants.js' + VERSION_QUERY);

const isString = value => typeof value === 'string';

function readJson(storage, key) {
  try {
    const value = storage.getItem(key);
    return value === null ? undefined : JSON.parse(value);
  } catch {
    return undefined;
  }
}

function writeJson(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function numberInRange(value, limits) {
  const number = Number(value);
  return Number.isFinite(number) && number >= limits.min && number <= limits.max
    ? number
    : limits.fallback;
}

function validHistory(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map(item => {
      if (isString(item)) return item.trim();
      if (!item || typeof item !== 'object' || !isString(item.text)) return null;

      const text = item.text.trim();
      if (!text) return null;
      const progress = item.progress && typeof item.progress === 'object' ? {
        chunkIndex:Math.max(0, Math.floor(Number(item.progress.chunkIndex) || 0)),
        charOffset:Math.max(0, Math.floor(Number(item.progress.charOffset) || 0)),
        updatedAt:isString(item.progress.updatedAt) ? item.progress.updatedAt : null
      } : null;
      return {
        text,
        createdAt:isString(item.createdAt) ? item.createdAt : null,
        lastReadAt:isString(item.lastReadAt) ? item.lastReadAt : null,
        pinned:item.pinned === true,
        progress
      };
    })
    .filter(item => item !== null && item !== '')
    .slice(0, MAX_HISTORY_ITEMS);
}

function validReadingSession(value) {
  if (!value || typeof value !== 'object' || !isString(value.text) || !value.text.trim()) return null;
  return {
    text:value.text,
    historyCreatedAt:isString(value.historyCreatedAt) ? value.historyCreatedAt : null,
    chunkIndex:Math.max(0, Math.floor(Number(value.chunkIndex) || 0)),
    charOffset:Math.max(0, Math.floor(Number(value.charOffset) || 0)),
    status:value.status === 'playing' ? 'playing' : 'paused',
    language:isString(value.language) ? value.language : null,
    voiceURI:isString(value.voiceURI) ? value.voiceURI : null,
    voiceName:isString(value.voiceName) ? value.voiceName : null,
    rate:numberInRange(value.rate, SETTING_LIMITS.rate),
    pitch:numberInRange(value.pitch, SETTING_LIMITS.pitch),
    volume:numberInRange(value.volume, SETTING_LIMITS.volume),
    textSize:numberInRange(value.textSize, SETTING_LIMITS.textSize),
    timestamp:isString(value.timestamp) ? value.timestamp : new Date(0).toISOString()
  };
}

export function createStorageService(storage = window.localStorage) {
  const getString = (key, fallback = null) => {
    const value = readJson(storage, key);
    return isString(value) ? value : fallback;
  };

  return Object.freeze({
    getUiLanguage() {
      const value = getString(STORAGE_KEYS.uiLanguage);
      return value === 'id' || value === 'en' ? value : null;
    },
    setUiLanguage(language) {
      return (language === 'id' || language === 'en') && writeJson(storage, STORAGE_KEYS.uiLanguage, language);
    },
    getTheme() {
      const theme = getString(STORAGE_KEYS.theme);
      return theme === 'light' || theme === 'dark' ? theme : null;
    },
    setTheme(theme) {
      return (theme === 'light' || theme === 'dark') && writeJson(storage, STORAGE_KEYS.theme, theme);
    },
    getAppVersion() {
      return getString(STORAGE_KEYS.appVersion);
    },
    setAppVersion(version) {
      return isString(version) && writeJson(storage, STORAGE_KEYS.appVersion, version);
    },
    getLanguage() {
      return getString(STORAGE_KEYS.language);
    },
    setLanguage(language) {
      return isString(language) && Boolean(language.trim()) && writeJson(storage, STORAGE_KEYS.language, language);
    },
    getLanguagePreference() {
      const preference = getString(STORAGE_KEYS.languagePreference);
      if (preference === 'manual' || preference === 'detected') return preference;
      return this.getLanguage() ? 'manual' : 'detected';
    },
    setLanguagePreference(preference) {
      return (preference === 'manual' || preference === 'detected') &&
        writeJson(storage, STORAGE_KEYS.languagePreference, preference);
    },
    getVoice() {
      return getString(STORAGE_KEYS.voice);
    },
    setVoice(voice) {
      return isString(voice) && writeJson(storage, STORAGE_KEYS.voice, voice);
    },
    getGoogleDefaultApplied() {
      const value = readJson(storage, STORAGE_KEYS.googleDefaultApplied);
      return value === true || value === '1' || value === 1;
    },
    setGoogleDefaultApplied(applied) {
      return writeJson(storage, STORAGE_KEYS.googleDefaultApplied, Boolean(applied));
    },
    getSetting(name) {
      const limits = SETTING_LIMITS[name];
      return limits ? numberInRange(readJson(storage, STORAGE_KEYS[name]), limits) : undefined;
    },
    setSetting(name, value) {
      const limits = SETTING_LIMITS[name];
      return Boolean(limits) && writeJson(storage, STORAGE_KEYS[name], numberInRange(value, limits));
    },
    getHistory() {
      return validHistory(readJson(storage, STORAGE_KEYS.history));
    },
    setHistory(history) {
      return writeJson(storage, STORAGE_KEYS.history, validHistory(history));
    },
    getReadingSession() {
      return validReadingSession(readJson(storage, STORAGE_KEYS.readingSession));
    },
    setReadingSession(session) {
      const valid = validReadingSession(session);
      return Boolean(valid) && writeJson(storage, STORAGE_KEYS.readingSession, valid);
    },
    clearReadingSession() {
      try {
        storage.removeItem(STORAGE_KEYS.readingSession);
        return true;
      } catch {
        return false;
      }
    },
    getFullPreview() {
      return readJson(storage, STORAGE_KEYS.fullPreview) === true;
    },
    setFullPreview(open) {
      return writeJson(storage, STORAGE_KEYS.fullPreview, Boolean(open));
    },
    getLockScreen() {
      return readJson(storage, STORAGE_KEYS.lockScreen) === true;
    },
    setLockScreen(locked) {
      return writeJson(storage, STORAGE_KEYS.lockScreen, Boolean(locked));
    },
    clearLockScreen() {
      try {
        storage.removeItem(STORAGE_KEYS.lockScreen);
        return true;
      } catch {
        return false;
      }
    },
    getLockHintDismissed() {
      return readJson(storage, STORAGE_KEYS.lockHint) === true;
    },
    setLockHintDismissed(dismissed) {
      return writeJson(storage, STORAGE_KEYS.lockHint, Boolean(dismissed));
    }
  });
}

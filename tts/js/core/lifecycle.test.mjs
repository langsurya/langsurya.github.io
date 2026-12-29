import assert from 'node:assert/strict';
import test from 'node:test';
import { createAppState } from './app-state.js';
import { createTranslationLifecycle } from '../app.js';
import { isUnchangedTranslation } from '../services/translation-service.js';
import { detectLanguageByText, shouldApplyDetectedLanguage, snapshotSelectedVoice } from '../services/voice-service.js';
import { createWakeLockService } from '../services/wake-lock-service.js';
import { normalizeTextForSpeech } from '../services/speech-service.js';
import { chunkText } from '../controllers/reader-controller.js';
import { clampRemaining, describeTime, estimateSeconds, formatClock } from './time-estimator.js';

const acronymPronunciations = {
  BPJS:'be pe je es',
  DPR:'de pe er',
  SIM:'sim',
  TNI:'te en i',
  UNICEF:'unisef'
};

test('known Indonesian initialisms use natural letter pronunciation', () => {
  assert.equal(
    normalizeTextForSpeech('TNI bekerja sama dengan DPR dan BPJS.', acronymPronunciations),
    'te en i bekerja sama dengan de pe er dan be pe je es.'
  );
});

test('known word acronyms are pronounced as words', () => {
  assert.equal(normalizeTextForSpeech('SIM dan UNICEF', acronymPronunciations), 'sim dan unisef');
});

test('unknown long uppercase words retain the natural lowercase fallback', () => {
  assert.equal(normalizeTextForSpeech('INDONESIA maju'), 'indonesia maju');
});

test('English voices do not receive Indonesian phonetic acronym spellings', () => {
  assert.equal(
    normalizeTextForSpeech('The TEM process detects UAS activity.', { TEM:'ti i em' }, 'en-US'),
    'The TEM process detects UAS activity.'
  );
});

test('Indonesian voices still use dictionary pronunciation', () => {
  assert.equal(
    normalizeTextForSpeech('Proses TEM dimulai.', { TEM:'ti i em' }, 'id-ID'),
    'Proses ti i em dimulai.'
  );
});

test('English examples, parentheses, and numbered lists become natural pauses', () => {
  assert.equal(
    normalizeTextForSpeech(
      'TEM relies on three steps:\n1. Anticipation (e.g., pre-flight checks).\n2. Recognition.',
      {},
      'en-US'
    ),
    'TEM relies on three steps: 1. Anticipation, for example, pre-flight checks. 2. Recognition.'
  );
});

test('chunking keeps dotted abbreviations together for speech normalization', () => {
  const source = 'Expecting threats (e.g., weather or pre-flight checks). Recognition follows.';
  const chunks = chunkText(source);
  assert.deepEqual(
    chunks.map(item => item.text),
    ['Expecting threats (e.g., weather or pre-flight checks). Recognition follows.']
  );
  assert.equal(
    normalizeTextForSpeech(chunks[0].text, {}, 'en-US'),
    'Expecting threats, for example, weather or pre-flight checks. Recognition follows.'
  );
});

test('chunking also preserves i.e. and similar initial abbreviations', () => {
  const source = 'Use the safer option (i.e., stop the operation). Continue afterward.';
  assert.deepEqual(
    chunkText(source).map(item => item.text),
    ['Use the safer option (i.e., stop the operation). Continue afterward.']
  );
});

test('adjacent sentences in one paragraph remain one continuous utterance', () => {
  assert.deepEqual(
    chunkText('First sentence. Second sentence. Third sentence.').map(item => item.text),
    ['First sentence. Second sentence. Third sentence.']
  );
});

test('blank lines keep paragraphs as separate utterances', () => {
  assert.deepEqual(
    chunkText('First sentence. Second sentence.\n\nThird sentence.').map(item => item.text),
    ['First sentence. Second sentence.', 'Third sentence.']
  );
});

test('decimal versions and titles are not treated as sentence endings', () => {
  const source = 'Dr. Smith reviewed version 22.23.4. The result was 9.2 points.';
  assert.deepEqual(
    chunkText(source).map(item => item.text),
    ['Dr. Smith reviewed version 22.23.4. The result was 9.2 points.']
  );
});

test('initial abbreviations remain intact while real sentences split', () => {
  const source = 'The U.S. team consulted A. B. Carter, Ph.D. They continued afterward.';
  assert.deepEqual(
    chunkText(source).map(item => item.text),
    ['The U.S. team consulted A. B. Carter, Ph.D. They continued afterward.']
  );
});

test('long speech remains split near the configured safe limit', () => {
  const source = `${'word '.repeat(45).trim()}. ${'next '.repeat(45).trim()}.`;
  const chunks = chunkText(source, 180);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(item => item.text.length <= 180));
});

test('manual language preference blocks detection', () => {
  assert.equal(shouldApplyDetectedLanguage('manual'), false);
  assert.equal(shouldApplyDetectedLanguage('detected'), true);
});

test('Indonesian prose is detected as Indonesian', () => {
  const text = 'Sebenarnya semua kegaduhan politik Indonesia hari ini tidak dimulai saat itu, karena masalah ini sudah ada lebih lama dan masih menjadi perhatian semua pihak.';
  assert.equal(detectLanguageByText(text), 'id');
});

test('English prose is detected as English before Indonesian translation', () => {
  const text = 'The government will provide more information about the program when the new policy is ready, and they will explain what people should do next.';
  assert.equal(detectLanguageByText(text), 'en');
});

test('short English text remains eligible for provider auto detection', () => {
  assert.equal(detectLanguageByText('Hello, how are you?'), null);
});

test('translation detects a provider response that leaves prose unchanged', () => {
  assert.equal(
    isUnchangedTranslation(
      'People usually get to know each other better.',
      'People usually get to know each other better.'
    ),
    true
  );
  assert.equal(
    isUnchangedTranslation(
      'People usually get to know each other better.',
      'Orang biasanya menjadi lebih mengenal satu sama lain.'
    ),
    false
  );
});

test('voice test snapshots the current selected voice', () => {
  const voices = [{ name:'A', lang:'en-US' }, { name:'B', lang:'id-ID' }];
  assert.deepEqual(snapshotSelectedVoice(voices, 'B', 'en-US'), { voice:voices[1], lang:'id-ID' });
});

test('changing a voice resolves the newly selected voice instead of the first voice', () => {
  const voices = [
    { name:'Microsoft Andika', lang:'id-ID' },
    { name:'Google Bahasa Indonesia', lang:'id-ID' }
  ];
  const selected = snapshotSelectedVoice(voices, 'Google Bahasa Indonesia', 'id-ID');
  assert.equal(selected.voice, voices[1]);
  assert.equal(selected.lang, 'id-ID');
});

test('stale translation cannot transition to done', async () => {
  const appState = createAppState();
  const resolvers = [];
  const translationService = {
    cancel() {},
    translate() { return new Promise(resolve => resolvers.push(resolve)); }
  };
  const lifecycle = createTranslationLifecycle({ appState, translationService });
  const first = lifecycle.run('first', 'en');
  const second = lifecycle.run('second', 'en');
  resolvers[0]({ text:'lama' });
  assert.equal(await first, null);
  resolvers[1]({ text:'baru' });
  assert.deepEqual(await second, { text:'baru' });
  assert.equal(appState.getSnapshot().translation.status, 'done');
});

test('cancel restores cancelled translation state', () => {
  const appState = createAppState();
  const lifecycle = createTranslationLifecycle({ appState, translationService:{ cancel() {}, translate() {} } });
  lifecycle.cancel();
  assert.equal(appState.getSnapshot().translation.status, 'cancelled');
});

function createWakeLockHarness(timerRef = {}) {
  const locks = [];
  let requests = 0;
  const documentRef = { visibilityState:'visible' };
  const navigatorRef = {
    wakeLock: {
      async request() {
        requests++;
        const listeners = new Map();
        const lock = {
          released:false,
          addEventListener(type, listener) { listeners.set(type, listener); },
          async release() {
            if (this.released) return;
            this.released = true;
            listeners.get('release')?.();
          }
        };
        locks.push(lock);
        return lock;
      }
    }
  };
  const service = createWakeLockService({
    navigatorRef,
    documentRef,
    windowRef:{},
    secureContext:true,
    ...timerRef
  });
  return { documentRef, locks, service, getRequests:() => requests };
}

test('wake lock deduplicates concurrent requests', async () => {
  const harness = createWakeLockHarness();
  const first = harness.service.hold(true);
  const second = harness.service.hold(true);
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.equal(harness.getRequests(), 1);
  assert.equal(harness.service.isHeld(), true);
});

test('wake lock releases while hidden and reacquires when visible', async () => {
  const harness = createWakeLockHarness();
  await harness.service.hold(true);
  harness.documentRef.visibilityState = 'hidden';
  await harness.service.handleVisibilityChange();
  assert.equal(harness.locks[0].released, true);
  assert.equal(harness.service.isHeld(), false);

  harness.documentRef.visibilityState = 'visible';
  await harness.service.handleVisibilityChange();
  assert.equal(harness.getRequests(), 2);
  assert.equal(harness.service.isHeld(), true);
});

test('wake lock remains optional when unsupported', async () => {
  const service = createWakeLockService({
    navigatorRef:{},
    documentRef:{ visibilityState:'visible' },
    windowRef:{},
    secureContext:true
  });
  assert.equal(await service.hold(true), false);
  assert.equal(service.isHeld(), false);
});

test('wake lock diambil ulang saat sistem melepasnya di halaman terlihat', async () => {
  const scheduled = [];
  const harness = createWakeLockHarness({
    setTimeoutImpl: (callback, delay) => scheduled.push({ callback, delay }),
    clearTimeoutImpl: () => {},
    setIntervalImpl: () => 1,
    clearIntervalImpl: () => {}
  });
  await harness.service.hold(true);
  assert.equal(harness.getRequests(), 1);
  // Sistem melepas penahan saat halaman masih terlihat (hemat baterai/dll.).
  await harness.locks[0].release();
  assert.equal(harness.service.isHeld(), false);
  assert.equal(scheduled.length, 1);
  assert.ok(scheduled[0].delay >= 1000);
  scheduled[0].callback();
  assert.equal(await harness.service.hold(true), true);
  assert.equal(harness.getRequests(), 2);
  assert.equal(harness.service.isHeld(), true);
});

test('wake lock tidak menjadwalkan ulang saat halaman tersembunyi', async () => {
  const scheduled = [];
  const harness = createWakeLockHarness({
    setTimeoutImpl: (callback, delay) => scheduled.push({ callback, delay }),
    clearTimeoutImpl: () => {},
    setIntervalImpl: () => 1,
    clearIntervalImpl: () => {}
  });
  await harness.service.hold(true);
  harness.documentRef.visibilityState = 'hidden';
  await harness.service.handleVisibilityChange();
  assert.equal(harness.service.isHeld(), false);
  assert.equal(scheduled.length, 0);
});

function createFakeDocument() {
  const created = [];
  const createElement = tag => {
    const listeners = new Map();
    const element = {
      tag,
      attributes:{},
      children:[],
      paused:true,
      ended:false,
      plays:0,
      style:{},
      duration:NaN,
      currentTime:0,
      setAttribute(name, value) { this.attributes[name] = value; },
      appendChild(child) { this.children.push(child); return child; },
      addEventListener(type, listener) { listeners.set(type, listener); },
      play() { this.paused = false; this.plays++; return Promise.resolve(); },
      pause() { this.paused = true; }
    };
    created.push(element);
    return element;
  };
  return { visibilityState:'visible', createElement, created };
}

test('video keep-awake cadangan berjalan saat hold(true) dan berhenti saat hold(false)', async () => {
  const fakeDocument = createFakeDocument();
  const service = createWakeLockService({
    navigatorRef:{},
    documentRef:fakeDocument,
    windowRef:{},
    secureContext:true,
    setIntervalImpl: () => 1,
    clearIntervalImpl: () => {}
  });
  await service.hold(true);
  const video = fakeDocument.created.find(element => element.tag === 'video');
  assert.ok(video, 'elemen video cadangan harus dibuat');
  assert.equal(video.muted, true);
  assert.equal(video.plays, 1);
  assert.equal(video.paused, false);
  await service.hold(false);
  assert.equal(video.paused, true);
});

/* ---------- waktu sisa / total ---------- */

test('format waktu memakai mm:ss dan h:mm:ss tanpa tanda minus', () => {
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(5.2), '00:06');
  assert.equal(formatClock(2013), '33:33');
  assert.equal(formatClock(2710), '45:10');
  assert.equal(formatClock(3661), '1:01:01');
  assert.equal(formatClock(-12), '00:00');
});

test('teks kosong menampilkan --:-- / --:--', () => {
  assert.equal(estimateSeconds([], 0, 1), 0);
  assert.deepEqual(describeTime(0, 0, false), {
    text:'--:-- / --:--',
    ariaLabel:'Sisa waktu / total waktu (perkiraan)'
  });
});

test('satu chunk: total sama dengan sisa dari awal', () => {
  const queue = [{ text:'a'.repeat(140) }];
  assert.equal(estimateSeconds(queue, 0, 1), 10);
  assert.equal(estimateSeconds(queue, 1, 1), 0);
  assert.equal(describeTime(10, 10, true).text, '00:10 / 00:10');
});

test('banyak chunk: sisa adalah total dikurangi bagian yang sudah dibaca', () => {
  const queue = [{ text:'a'.repeat(140) }, { text:'b'.repeat(70) }, { text:'c'.repeat(70) }];
  const total = estimateSeconds(queue, 0, 1);
  assert.equal(total, 20);
  assert.equal(estimateSeconds(queue, 1, 1), 10);
  assert.equal(estimateSeconds(queue, 2, 1), 5);
  assert.equal(describeTime(estimateSeconds(queue, 1, 1), total, true).text, '00:10 / 00:20');
});

test('mengganti kecepatan mengubah total dan sisa dengan rasio yang sama', () => {
  const queue = [{ text:'a'.repeat(140) }, { text:'b'.repeat(140) }];
  const total1x = estimateSeconds(queue, 0, 1);
  const total2x = estimateSeconds(queue, 0, 2);
  assert.equal(total1x, 20);
  assert.equal(total2x, 10);
  assert.equal(estimateSeconds(queue, 1, 2), 5);
  // rate tidak valid kembali ke 1x, bukan NaN/Infinity.
  assert.equal(estimateSeconds(queue, 0, 0), total1x);
});

test('sisa waktu di akhir bacaan adalah nol dan tidak melebihi total', () => {
  const queue = [{ text:'a'.repeat(140) }];
  const total = estimateSeconds(queue, 0, 1);
  assert.equal(estimateSeconds(queue, queue.length, 1), 0);
  assert.equal(clampRemaining(-5, total), 0);
  assert.equal(clampRemaining(total + 999, total), total);
  assert.equal(describeTime(0, total, true).text, '00:00 / 00:10');
});

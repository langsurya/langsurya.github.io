export function createHistoryController({ storage, limit = 8, pinLimit = 3, onChange = () => {} }) {
  // Riwayat versi lama disimpan sebagai string. Normalisasi agar tetap bisa
  // dibaca setelah format penyimpanan berubah menjadi objek bertanggal.
  let items = storage.getHistory().map(item =>
    typeof item === 'string'
      ? { text:item, createdAt:null, lastReadAt:null, pinned:false, progress:null }
      : { ...item, lastReadAt:item.lastReadAt || null, pinned:item.pinned === true }
  );
  const ordered = list => [
    ...list.filter(item => item.pinned),
    ...list.filter(item => !item.pinned)
  ];
  const persist = () => {
    storage.setHistory(items);
    emit();
  };
  const cloneItems = () => items.map(item => ({ ...item }));
  const emit = () => onChange(cloneItems());
  items = ordered(items);
  return Object.freeze({
    add(text) {
      const normalizedText = text.trim();
      if (!normalizedText) return;
      const now = new Date().toISOString();
      const existing = items.find(item => item.text === normalizedText);
      const entry = existing
        ? { ...existing, lastReadAt:now }
        : { text:normalizedText, createdAt:now, lastReadAt:null, pinned:false, progress:null };
      const remaining = items.filter(item => item.text !== normalizedText);
      items = ordered(entry.pinned
        ? [entry, ...remaining]
        : [...remaining.filter(item => item.pinned), entry, ...remaining.filter(item => !item.pinned)]
      ).slice(0, limit);
      persist();
    },
    remove(index) {
      if (index < 0 || index >= items.length) return;
      items.splice(index, 1);
      persist();
    },
    togglePin(index) {
      const item = items[index];
      if (!item) return false;
      if (!item.pinned && items.filter(entry => entry.pinned).length >= pinLimit) return false;
      item.pinned = !item.pinned;
      items = ordered(items);
      persist();
      return true;
    },
    updateProgress(text, progress) {
      const item = items.find(entry => entry.text === text.trim());
      if (!item) return false;
      item.progress = {
        chunkIndex:Math.max(0, Math.floor(Number(progress.chunkIndex) || 0)),
        charOffset:Math.max(0, Math.floor(Number(progress.charOffset) || 0)),
        updatedAt:new Date().toISOString()
      };
      storage.setHistory(items);
      return true;
    },
    getItems:cloneItems,
    render:emit
  });
}

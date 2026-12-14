export function createHistoryController({ storage, limit = 5, onChange = () => {} }) {
  // Riwayat versi lama disimpan sebagai string. Normalisasi agar tetap bisa
  // dibaca setelah format penyimpanan berubah menjadi objek bertanggal.
  let items = storage.getHistory().map(item =>
    typeof item === 'string'
      ? { text:item, createdAt:null, progress:null }
      : item
  );
  const cloneItems = () => items.map(item => ({ ...item }));
  const emit = () => onChange(cloneItems());
  return Object.freeze({
    add(text) {
      const normalizedText = text.trim();
      if (!normalizedText) return;

      items = [
        { text:normalizedText, createdAt:new Date().toISOString(), progress:null },
        ...items.filter(item => item.text !== normalizedText)
      ].slice(0, limit);
      storage.setHistory(items);
      emit();
    },
    remove(index) {
      if (index < 0 || index >= items.length) return;
      items.splice(index, 1);
      storage.setHistory(items);
      emit();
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

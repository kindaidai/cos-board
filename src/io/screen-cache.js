// blocked の同じ状態に限って、成功した画面を取得から5秒未満だけ再利用する。
export function createScreenCache() {
  const screens = new Map();
  const validSeq = seq => Number.isSafeInteger(seq) && seq >= 0;
  return {
    retain(agents) {
      const ids = new Set(agents.map(a => a.pane_id));
      for (const id of screens.keys()) if (!ids.has(id)) screens.delete(id);
    },
    get(id, seq, now) {
      const entry = screens.get(id);
      if (!validSeq(seq) || entry?.seq !== seq || !Number.isFinite(now) ||
          now < entry.at || now - entry.at >= 5000) {
        screens.delete(id);
        return null;
      }
      return entry.result;
    },
    set(id, seq, result, now) {
      if (validSeq(seq) && result.ok && Number.isFinite(now)) screens.set(id, {seq, result, at:now});
    },
  };
}

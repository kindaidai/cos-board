import { lstat } from 'node:fs/promises';
import { dirname, basename } from 'node:path';
import { readSafe } from './read-sources.js';
import { hashSyncSection } from '../parse/skill-section.js';
import { SYNC_SECTION_SHA256 } from '../contract.js';

const unreadable = reason => ({ok:false, kind:'unreadable', reason});

export function createSkillMonitor({path, expectedHash = SYNC_SECTION_SHA256}) {
  let cachedKey = null, cached = null, pending = null;
  /** @returns {Promise<import('../contract.js').SkillMonitorResult>} */
  return async function checkSkill() {
    try {
      const info = await lstat(path);
      if (!info.isFile() || info.isSymbolicLink()) return unreadable('通常のファイルでない');
      const key = [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');
      if (key === cachedKey) return cached;
      if (pending?.key === key) return pending.promise;
      const promise = (async () => {
        const source = await readSafe(dirname(path), [], basename(path));
        // 一時的な読み取り失敗は保存せず、次の取得で再試行する。
        if (source.kind !== 'text') return unreadable(source.kind === 'missing' ? 'ファイルが無い' : '読み取りエラー');
        const parsed = hashSyncSection(source.text);
        const result = parsed.errors.length ? unreadable('節が無い') : parsed.value === expectedHash
          ? {ok:true} : {ok:false, kind:'changed', section:'1. 同期する'};
        cachedKey = key; cached = result;
        return result;
      })();
      pending = {key, promise};
      try { return await promise; }
      finally { if (pending?.promise === promise) pending = null; }
    } catch (error) {
      return unreadable(error.code === 'ENOENT' ? 'ファイルが無い' : '読み取りエラー');
    }
  };
}

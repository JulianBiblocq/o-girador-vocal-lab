/**
 * projectBackupMockLibraryEnv.ts
 * Environnement simulé léger `localStorage` + `indexedDB` pour tester la non-collision multi-Toadas en Node.
 */
export function createMockLibraryEnv(initialRecords: Map<string, Record<string, unknown>>) {
  const lsMap = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (key: string) => lsMap.get(key) ?? null,
    setItem: (key: string, val: string) => { lsMap.set(key, val); },
    removeItem: (key: string) => { lsMap.delete(key); },
  };
  const makeReq = <T,>(run: () => T) => {
    const req: { result?: T; onsuccess?: () => void; onerror?: () => void } = {};
    queueMicrotask(() => {
      req.result = run();
      req.onsuccess?.();
    });
    return req;
  };
  const mockIndexedDB = {
    open: () => {
      const req: { result?: unknown; onsuccess?: () => void; onupgradeneeded?: () => void } = {};
      const db = {
        objectStoreNames: { contains: () => true },
        createObjectStore: () => ({}),
        close: () => {},
        transaction: () => {
          const tx: { oncomplete?: () => void; objectStore: () => unknown } = {
            objectStore: () => ({
              put: (val: Record<string, unknown>) =>
                makeReq(() => {
                  initialRecords.set(String(val.id), val);
                  tx.oncomplete?.();
                  return val.id;
                }),
              get: (id: string) =>
                makeReq(() => {
                  tx.oncomplete?.();
                  return initialRecords.get(id);
                }),
              delete: (id: string) =>
                makeReq(() => {
                  initialRecords.delete(id);
                  tx.oncomplete?.();
                  return undefined;
                }),
              openCursor: () => {
                const entries = Array.from(initialRecords.values());
                let idx = 0;
                const cursorReq: { result?: unknown; onsuccess?: () => void } = {};
                const emit = () => {
                  cursorReq.result =
                    idx < entries.length
                      ? { value: entries[idx], continue: () => { idx++; queueMicrotask(emit); } }
                      : null;
                  cursorReq.onsuccess?.();
                  if (idx >= entries.length) tx.oncomplete?.();
                };
                queueMicrotask(emit);
                return cursorReq;
              },
            }),
          };
          return tx;
        },
      };
      queueMicrotask(() => {
        req.result = db;
        req.onsuccess?.();
      });
      return req;
    },
  };
  return { mockLocalStorage, mockIndexedDB };
}

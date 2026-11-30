/**
 * vocalMelodyneWorker.ts
 * Étage 5.1 : Web Worker dédié haute-précision de Cantador (Vite { type: 'module' }) (< 50 lignes).
 * Exécute hors du thread principal : Blanchiment Spectral LPC d'ordre 12, suivi pYIN 5 ms FFT,
 * Verrouillage de phase vocalique, Alignement forcé DTW Semi-Markov, Viterbi Syllabe et synthèse TD-PSOLA/LPC.
 */
import { runVocalDspTask, collectResultTransferables } from './vocalDspTaskRunner';
import type { VocalDspWorkerRequest, VocalDspWorkerResponse } from './vocalDspProtocol.types';

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<VocalDspWorkerRequest>) => void) | null;
  postMessage: (message: VocalDspWorkerResponse, transfer?: Transferable[]) => void;
}

const workerScope = self as unknown as WorkerScopeLike;

workerScope.onmessage = (event: MessageEvent<VocalDspWorkerRequest>) => {
  const req = event.data;
  if (!req || !req.requestId || !req.taskType) return;

  try {
    const result = runVocalDspTask(req.taskType, req.payload);
    const transferables = collectResultTransferables(req.taskType, result);
    const response: VocalDspWorkerResponse = {
      requestId: req.requestId,
      taskType: req.taskType,
      ok: true,
      result,
    };
    workerScope.postMessage(response, transferables);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const errResponse: VocalDspWorkerResponse = {
      requestId: req.requestId,
      taskType: req.taskType,
      ok: false,
      error: message,
    };
    workerScope.postMessage(errResponse);
  }
};

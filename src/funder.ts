import { setTimeout as pause } from 'node:timers/promises';
import axios, { type AxiosInstance } from 'axios';
import { callSignal } from './call-scope.js';

function transient(error: unknown) {
  if (!axios.isAxiosError(error)) return false;
  if (error.response) {
    return !error.response.headers['retry-after'] &&
      [408, 500, 502, 503, 504].includes(error.response.status);
  }
  return ['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'EPIPE'].includes(error.code ?? '');
}

export async function getFunderPage(api: AxiosInstance, url: string) {
  // Bound connection setup, backoff and the retry inside the 45-second MCP call.
  const budget = AbortSignal.timeout(42_000);
  const signal = callSignal(budget) ?? budget;
  const first = AbortSignal.timeout(30_000);
  try {
    return await api.get(url, { signal: AbortSignal.any([signal, first]) });
  } catch (error) {
    signal.throwIfAborted();
    if (!(first.aborted && axios.isCancel(error)) && !transient(error)) throw error;
  }
  await pause(500, undefined, { signal });
  return api.get(url, { signal, httpsAgent: api.defaults.httpsAgent ?? false });
}

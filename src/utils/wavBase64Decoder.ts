/**
 * wavBase64Decoder.ts
 * Décodeur pur et tolérant d'un WAV PCM 16-bit (mono ou stéréo) encodé en Base64.
 * Accepte du base64 brut ou un data-URI `data:audio/...;base64,` sans jamais lever d'exception.
 */
export type WavDecodeFailureReason = 'empty' | 'invalid_base64' | 'invalid_header' | 'unsupported_format' | 'truncated_data';

export interface DecodedWavResult {
  pcm: Float32Array;
  sampleRate: number;
  durationSec: number;
  channels: number;
}

export interface WavDecodeOutcome {
  decoded: DecodedWavResult | null;
  reason?: WavDecodeFailureReason;
}

const DATA_URI_RE = /^data:[^;,]+(?:;[^;,]+)*;base64,/i;
const STRICT_BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

function readAsciiTag(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

function decodeBase64Bytes(cleanBase64: string): Uint8Array | null {
  try {
    const binary = atob(cleanBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export function decodeWavBase64Safe(rawInput: unknown): WavDecodeOutcome {
  if (typeof rawInput !== 'string') return { decoded: null, reason: 'empty' };
  const clean = rawInput.trim().replace(DATA_URI_RE, '').replace(/\s+/g, '');
  if (!clean) return { decoded: null, reason: 'empty' };
  if (clean.length < 16 || clean.length % 4 !== 0 || !STRICT_BASE64_RE.test(clean)) {
    return { decoded: null, reason: 'invalid_base64' };
  }
  const bytes = decodeBase64Bytes(clean);
  if (!bytes) return { decoded: null, reason: 'invalid_base64' };
  if (bytes.length < 44 || readAsciiTag(bytes, 0) !== 'RIFF' || readAsciiTag(bytes, 8) !== 'WAVE') {
    return { decoded: null, reason: 'invalid_header' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 > bytes.length) return { decoded: null, reason: 'truncated_data' };

  let fmtOk = false, channels = 0, sampleRate = 0, dataOff = -1, dataSize = 0;
  for (let off = 12; off + 8 <= bytes.length;) {
    const id = readAsciiTag(bytes, off);
    const size = view.getUint32(off + 4, true);
    const start = off + 8;
    if (id === 'fmt ' && size >= 16 && start + 16 <= bytes.length) {
      channels = view.getUint16(start + 2, true);
      sampleRate = view.getUint32(start + 4, true);
      const isPcm16 = view.getUint16(start, true) === 1 && view.getUint16(start + 14, true) === 16;
      fmtOk = isPcm16 && (channels === 1 || channels === 2) && sampleRate >= 8000 && sampleRate <= 192000;
    } else if (id === 'data') {
      dataOff = start;
      dataSize = size;
    }
    off = start + size + (size & 1);
  }
  if (!fmtOk) return { decoded: null, reason: 'unsupported_format' };
  const stride = channels * 2;
  if (dataOff < 0 || dataSize < stride || dataOff + dataSize > bytes.length) return { decoded: null, reason: 'truncated_data' };
  const frames = Math.floor(dataSize / stride);
  const pcm = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const pos = dataOff + i * stride;
    pcm[i] = channels === 1 ? view.getInt16(pos, true) / 32768 : (view.getInt16(pos, true) + view.getInt16(pos + 2, true)) / 65536;
  }
  return { decoded: { pcm, sampleRate, durationSec: frames / sampleRate, channels } };
}

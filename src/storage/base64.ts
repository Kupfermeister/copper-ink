import { corrupt } from './formatShared.ts';

export const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
// Chunk sizes keep String.fromCharCode.apply / atob within argument and string limits;
// both are multiples of a base64 quantum (3 bytes / 4 chars) so chunks concatenate cleanly.
export const B64_ENCODE_CHUNK = 3 * 8192;
export const B64_DECODE_CHUNK = 4 * 8192;

export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += B64_ENCODE_CHUNK) {
    const chunk = bytes.subarray(i, i + B64_ENCODE_CHUNK);
    parts.push(btoa(String.fromCharCode.apply(null, chunk as unknown as number[])));
  }
  return parts.join('');
}

export function base64ToBytes(text: string): Uint8Array {
  if (text.length % 4 !== 0 || !BASE64_RE.test(text)) corrupt('ink is not valid base64');
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((text.length / 4) * 3 - padding);
  let pos = 0;
  for (let i = 0; i < text.length; i += B64_DECODE_CHUNK) {
    const decoded = atob(text.slice(i, i + B64_DECODE_CHUNK));
    for (let j = 0; j < decoded.length; j++) out[pos++] = decoded.charCodeAt(j);
  }
  return out;
}

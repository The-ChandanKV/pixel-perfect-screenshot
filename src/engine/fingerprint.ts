// Non-cryptographic content identity for comparisons and duplicate candidates.
export function fingerprint(text: string) {
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b, 33) ^ c;
  }
  return [text.length, a >>> 0, b >>> 0].join("-");
}

// Stronger 128-bit synchronous content hash (4 independent 32-bit lanes) for incremental reanalysis.
export function contentHash(text: string) {
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  let h3 = 0x811c9dc5;
  let h4 = 5381;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
    h3 = Math.imul(h3 ^ ch, 16777619);
    h4 = Math.imul(h4, 33) ^ ch;
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  h3 = Math.imul(h3 ^ (h3 >>> 15), 2246822519);
  h4 = Math.imul(h4 ^ (h4 >>> 13), 3266489917);
  return [text.length.toString(36), h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0]
    .map((v, i) => (i === 0 ? v : (v as number).toString(16).padStart(8, "0")))
    .join("-");
}

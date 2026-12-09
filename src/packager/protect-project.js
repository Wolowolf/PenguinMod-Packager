// Desktop fork (section 399 / protect-encrypt): "Protect project". The project inside an exported game is
// encrypted with a key made for that export, so unzipping the download or opening its files gives no project the
// editor opens and no usable costume/sound bytes (every asset rides inside the one encrypted blob). The game
// decrypts it in memory just once, before loading it (never per frame). The key ships inside the game (it must, to
// run), so this stops casual and automated copying; a determined reverse-engineer who lifts the key can still
// decrypt. See PROJECT-PROTECTION-BRIEF.md.

// Cipher: ChaCha20 (RFC 8439), a real stream cipher. Unlike the old xorshift128 keystream, its keystream cannot be
// solved from known plaintext (a zip's header is predictable), so the bytes on disk give nothing without the key.
// The same function encrypts (packager) and decrypts (the game: its source is written into the game's page), so it
// must stay self-contained: no imports, nothing from outside its body. Decryption is one pass over the whole blob.
// bytes: Uint8Array, changed in place. key: 44 numbers (0-255) — 32 key bytes then a 12-byte nonce.
// Words are little-endian (every target of the packager is), matching ChaCha20's own serialisation.
export const cipherProject = function (bytes, key) {
  const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
  const le = (i) => (key[i] | (key[i + 1] << 8) | (key[i + 2] << 16) | (key[i + 3] << 24)) >>> 0;
  // state words 0-3 are the ChaCha constants "expand 32-byte k"; 4-11 the key; 12 the counter; 13-15 the nonce.
  const j0 = 0x61707865, j1 = 0x3320646e, j2 = 0x79622d32, j3 = 0x6b206574;
  const k0 = le(0), k1 = le(4), k2 = le(8), k3 = le(12), k4 = le(16), k5 = le(20), k6 = le(24), k7 = le(28);
  const n0 = le(32), n1 = le(36), n2 = le(40);
  const length = bytes.length;
  const words = (bytes.byteOffset & 3) === 0 ? new Uint32Array(bytes.buffer, bytes.byteOffset, length >> 2) : null;
  const ks = new Uint32Array(16);
  const ksb = new Uint8Array(ks.buffer);
  let counter = 0;
  for (let pos = 0; pos < length; pos += 64) {
    let x0 = j0, x1 = j1, x2 = j2, x3 = j3, x4 = k0, x5 = k1, x6 = k2, x7 = k3,
        x8 = k4, x9 = k5, x10 = k6, x11 = k7, x12 = counter, x13 = n0, x14 = n1, x15 = n2;
    for (let r = 0; r < 10; r++) {
      x0 = (x0 + x4) >>> 0; x12 = rotl(x12 ^ x0, 16); x8 = (x8 + x12) >>> 0; x4 = rotl(x4 ^ x8, 12); x0 = (x0 + x4) >>> 0; x12 = rotl(x12 ^ x0, 8); x8 = (x8 + x12) >>> 0; x4 = rotl(x4 ^ x8, 7);
      x1 = (x1 + x5) >>> 0; x13 = rotl(x13 ^ x1, 16); x9 = (x9 + x13) >>> 0; x5 = rotl(x5 ^ x9, 12); x1 = (x1 + x5) >>> 0; x13 = rotl(x13 ^ x1, 8); x9 = (x9 + x13) >>> 0; x5 = rotl(x5 ^ x9, 7);
      x2 = (x2 + x6) >>> 0; x14 = rotl(x14 ^ x2, 16); x10 = (x10 + x14) >>> 0; x6 = rotl(x6 ^ x10, 12); x2 = (x2 + x6) >>> 0; x14 = rotl(x14 ^ x2, 8); x10 = (x10 + x14) >>> 0; x6 = rotl(x6 ^ x10, 7);
      x3 = (x3 + x7) >>> 0; x15 = rotl(x15 ^ x3, 16); x11 = (x11 + x15) >>> 0; x7 = rotl(x7 ^ x11, 12); x3 = (x3 + x7) >>> 0; x15 = rotl(x15 ^ x3, 8); x11 = (x11 + x15) >>> 0; x7 = rotl(x7 ^ x11, 7);
      x0 = (x0 + x5) >>> 0; x15 = rotl(x15 ^ x0, 16); x10 = (x10 + x15) >>> 0; x5 = rotl(x5 ^ x10, 12); x0 = (x0 + x5) >>> 0; x15 = rotl(x15 ^ x0, 8); x10 = (x10 + x15) >>> 0; x5 = rotl(x5 ^ x10, 7);
      x1 = (x1 + x6) >>> 0; x12 = rotl(x12 ^ x1, 16); x11 = (x11 + x12) >>> 0; x6 = rotl(x6 ^ x11, 12); x1 = (x1 + x6) >>> 0; x12 = rotl(x12 ^ x1, 8); x11 = (x11 + x12) >>> 0; x6 = rotl(x6 ^ x11, 7);
      x2 = (x2 + x7) >>> 0; x13 = rotl(x13 ^ x2, 16); x8 = (x8 + x13) >>> 0; x7 = rotl(x7 ^ x8, 12); x2 = (x2 + x7) >>> 0; x13 = rotl(x13 ^ x2, 8); x8 = (x8 + x13) >>> 0; x7 = rotl(x7 ^ x8, 7);
      x3 = (x3 + x4) >>> 0; x14 = rotl(x14 ^ x3, 16); x9 = (x9 + x14) >>> 0; x4 = rotl(x4 ^ x9, 12); x3 = (x3 + x4) >>> 0; x14 = rotl(x14 ^ x3, 8); x9 = (x9 + x14) >>> 0; x4 = rotl(x4 ^ x9, 7);
    }
    ks[0] = (x0 + j0) >>> 0; ks[1] = (x1 + j1) >>> 0; ks[2] = (x2 + j2) >>> 0; ks[3] = (x3 + j3) >>> 0;
    ks[4] = (x4 + k0) >>> 0; ks[5] = (x5 + k1) >>> 0; ks[6] = (x6 + k2) >>> 0; ks[7] = (x7 + k3) >>> 0;
    ks[8] = (x8 + k4) >>> 0; ks[9] = (x9 + k5) >>> 0; ks[10] = (x10 + k6) >>> 0; ks[11] = (x11 + k7) >>> 0;
    ks[12] = (x12 + counter) >>> 0; ks[13] = (x13 + n0) >>> 0; ks[14] = (x14 + n1) >>> 0; ks[15] = (x15 + n2) >>> 0;
    counter = (counter + 1) >>> 0;
    const end = pos + 64 <= length ? pos + 64 : length;
    if (words && end - pos === 64) {
      const w = pos >> 2;
      words[w] ^= ks[0]; words[w + 1] ^= ks[1]; words[w + 2] ^= ks[2]; words[w + 3] ^= ks[3];
      words[w + 4] ^= ks[4]; words[w + 5] ^= ks[5]; words[w + 6] ^= ks[6]; words[w + 7] ^= ks[7];
      words[w + 8] ^= ks[8]; words[w + 9] ^= ks[9]; words[w + 10] ^= ks[10]; words[w + 11] ^= ks[11];
      words[w + 12] ^= ks[12]; words[w + 13] ^= ks[13]; words[w + 14] ^= ks[14]; words[w + 15] ^= ks[15];
    } else {
      for (let i = pos; i < end; i++) bytes[i] ^= ksb[i - pos];
    }
  }
  return bytes;
};

// A fresh 256-bit key and 96-bit nonce for one export (44 random bytes). Runs in the packager only.
export const makeProjectKey = () => {
  const key = new Uint8Array(44);
  crypto.getRandomValues(key);
  return Array.from(key);
};

// The game carries the key as bytes decoded from a string, not a plain number array, so a copier cannot lift it
// with a simple pattern and replay a reversal (the old scramble could be undone that way). atob needs no secure
// context, so it works on plain-http pages where WebCrypto does not.
export const projectKeyLiteral = (key) =>
  `Uint8Array.from(atob(${JSON.stringify(btoa(String.fromCharCode.apply(null, key)))}),c=>c.charCodeAt(0))`;

// The file a protected zip / desktop game keeps its project in (a neutral name: it is not a zip).
export const PROTECTED_PROJECT_FILE = 'data.bin';

// Packaged Electron games: quit when started with a debugging connection, through which the running game's
// project could be saved whole. Written into the game's main script, after \`app\` is defined.
export const electronDebugGuard = `for (const s of ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk', 'inspect-port']) {
  if (app.commandLine.hasSwitch(s)) process.exit(1);
}
`;

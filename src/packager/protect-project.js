// Desktop fork (section 399): "Protect project". The project inside an exported game is scrambled with a
// key made for that export, so unzipping the download or opening its files gives no project the editor opens.
// The game unscrambles it in memory just before loading it. The key ships inside the game (it must, to run),
// so this stops casual copying only; see docs/PROJECT-PROTECTION-BRIEF.md.

// The same function scrambles (packager) and unscrambles (the game: its source is written into the game's
// page), so it must stay self-contained: no imports, nothing from outside its body.
// bytes: Uint8Array, changed in place. key: 4 numbers (32 bits each, not all 0).
// Keystream: xorshift128, one 32-bit word per 4 bytes, little-endian (every target of the packager is).
export const scrambleProject = function (bytes, key) {
  let a = key[0] | 0, b = key[1] | 0, c = key[2] | 0, d = key[3] | 0, t = 0;
  const length = bytes.length;
  const wordCount = (bytes.byteOffset & 3) === 0 ? length >> 2 : 0;
  if (wordCount) {
    const words = new Uint32Array(bytes.buffer, bytes.byteOffset, wordCount);
    for (let i = 0; i < wordCount; i++) {
      t = a ^ (a << 11); a = b; b = c; c = d; d = d ^ (d >>> 19) ^ t ^ (t >>> 8);
      words[i] ^= d;
    }
  }
  for (let i = wordCount << 2; i < length; i++) {
    if ((i & 3) === 0) {
      t = a ^ (a << 11); a = b; b = c; c = d; d = d ^ (d >>> 19) ^ t ^ (t >>> 8);
    }
    bytes[i] ^= d >>> ((i & 3) << 3);
  }
  return bytes;
};

export const makeProjectKey = () => {
  const key = new Uint32Array(4);
  do crypto.getRandomValues(key); while (!(key[0] | key[1] | key[2] | key[3]));
  return Array.from(key);
};

// The file a protected zip / desktop game keeps its project in (a neutral name: it is not a zip).
export const PROTECTED_PROJECT_FILE = 'data.bin';

// Packaged Electron games: quit when started with a debugging connection, through which the running game's
// project could be saved whole. Written into the game's main script, after \`app\` is defined.
export const electronDebugGuard = `for (const s of ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk', 'inspect-port']) {
  if (app.commandLine.hasSwitch(s)) process.exit(1);
}
`;

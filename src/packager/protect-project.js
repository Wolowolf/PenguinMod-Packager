// Desktop fork (section 399 / protect-encrypt, 505): "Protect project". The project inside an exported game is
// encrypted with a key made for that export, so unzipping the download or opening its files gives no project the
// editor opens and no usable costume/sound bytes. The game decrypts it in memory while loading (never per frame). The
// key ships inside the game (it must, to run), so this stops casual and automated copying; a determined
// reverse-engineer who lifts the key can still decrypt. See PROJECT-PROTECTION-BRIEF.md.
//
// The protected file (section 505): encrypted parts one after the other, then the encrypted index. Files that hardly
// shrink (PNG, Opus, MP3 ...) are a part each, stored as they are; the others share parts of up to PART_SIZE, each a
// zip with the one entry "a", so the browser unpacks many small files at once. Index: [[length of the part, 1 if it is
// a zip, [name, size, name, size, ...]], ...]. Every part is AES-256-GCM (its 16-byte tag at the end), its nonce the
// export's 8 random bytes and the part's number (the index: 0xffffffff).
const PART_SIZE = 8 * 1024 * 1024;

const concat = (list) => {
  const result = new Uint8Array(list.reduce((size, data) => size + data.length, 0));
  let position = 0;
  for (const data of list) {
    result.set(data, position);
    position += data.length;
  }
  return result;
};

// bytes: the project (a zip, or any other project file). Returns {bytes, key}: the protected file, and 44 bytes for
// the game: the 32-byte key, the 8 nonce bytes and the length of the encrypted index. Runs in the packager only.
export const protectProject = async (bytes, JSZip) => {
  const parts = []; // [data, 1 if a zip, names and sizes]
  const addZip = async (files) => {
    const names = [];
    for (const {name, data} of files) names.push(name, data.length);
    const zip = new JSZip();
    zip.file('a', concat(files.map((file) => file.data)));
    parts.push([await zip.generateAsync({type: 'uint8array', compression: 'DEFLATE'}), 1, names]);
  };
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const zip = await JSZip.loadAsync(bytes);
    let shared = [];
    let sharedSize = 0;
    for (const entry of Object.values(zip.files)) {
      if (entry.dir) continue;
      const file = {name: entry.name.replace(/^.*\//, ''), data: await entry.async('uint8array')};
      const packedSize = entry._data.compressedSize;
      if (file.name === 'project.json') {
        // a part of its own: the game needs it before everything else
        await addZip([file]);
      } else if (packedSize > file.data.length * 0.95) {
        parts.push([file.data, 0, [file.name, file.data.length]]);
      } else {
        shared.push(file);
        sharedSize += file.data.length;
        if (sharedSize >= PART_SIZE) {
          await addZip(shared);
          shared = [];
          sharedSize = 0;
        }
      }
    }
    if (shared.length) await addZip(shared);
  } else {
    parts.push([bytes, 0, ['project.json', bytes.length]]);
  }

  const key = new Uint8Array(44);
  crypto.getRandomValues(key);
  const cryptoKey = await crypto.subtle.importKey('raw', key.slice(0, 32), 'AES-GCM', false, ['encrypt']);
  const encrypt = async (data, number) => {
    const iv = new Uint8Array(12);
    iv.set(key.subarray(32, 40));
    new DataView(iv.buffer).setUint32(8, number);
    return new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, cryptoKey, data));
  };
  const encrypted = [];
  for (let i = 0; i < parts.length; i++) encrypted.push(await encrypt(parts[i][0], i));
  const index = parts.map((part, i) => [encrypted[i].length, part[1], part[2]]);
  encrypted.push(await encrypt(new TextEncoder().encode(JSON.stringify(index)), 0xffffffff));
  new DataView(key.buffer).setUint32(40, encrypted[parts.length].length);

  return {bytes: concat(encrypted), key};
};

// Opens the protected file in the game: resolves to read(name), which decrypts a file when the engine asks for it and
// resolves to its bytes (null: there is no such file). Its source is written into the game's page, so it must stay
// self-contained: nothing from outside its body, and no syntax the build turns into calls of its helper functions
// (destructuring, spread, for-of, async, ?.).
// The browser's own AES (hardware, beside the main thread) needs a secure page (https, file, localhost); on plain http
// the JavaScript one below does the same, without checking the tags.
export const openProtectedProject = function (bytes, key, JSZip) {
  const tagSize = 16;
  const indexLength = new DataView(key.buffer, key.byteOffset).getUint32(40);
  const subtle = typeof crypto === 'object' && crypto.subtle;
  let decrypt;
  if (subtle) {
    const cryptoKey = subtle.importKey('raw', key.slice(0, 32), 'AES-GCM', false, ['decrypt']);
    decrypt = (data, iv) => cryptoKey
      .then((k) => subtle.decrypt({name: 'AES-GCM', iv: iv}, k, data))
      .then((buffer) => new Uint8Array(buffer));
  } else {
    // AES-256 in counter mode, words little-endian (every target of the packager is): S-box, round tables, round keys
    const S = new Uint8Array(256);
    const T0 = new Int32Array(256), T1 = new Int32Array(256), T2 = new Int32Array(256), T3 = new Int32Array(256);
    let p = 1, q = 1;
    do {
      p = (p ^ (p << 1) ^ (p & 0x80 ? 0x11b : 0)) & 255;
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255;
      if (q & 0x80) q ^= 9;
      const x = q * 0x101;
      S[p] = x ^ (x >> 7) ^ (x >> 6) ^ (x >> 5) ^ (x >> 4) ^ 0x63;
    } while (p !== 1);
    S[0] = 0x63;
    for (let i = 0; i < 256; i++) {
      const s = S[i], s2 = (s << 1) ^ (s & 0x80 ? 0x11b : 0);
      const t = s2 | (s << 8) | (s << 16) | ((s ^ s2) << 24);
      T0[i] = t; T1[i] = (t << 8) | (t >>> 24); T2[i] = (t << 16) | (t >>> 16); T3[i] = (t << 24) | (t >>> 8);
    }
    const sub = (w) => S[w & 255] | (S[(w >>> 8) & 255] << 8) | (S[(w >>> 16) & 255] << 16) | (S[w >>> 24] << 24);
    const k = new Int32Array(60);
    k.set(new Int32Array(key.slice(0, 32).buffer));
    for (let i = 8, rcon = 1; i < 60; i++) {
      let w = k[i - 1];
      if (i % 8 === 0) {
        w = sub((w >>> 8) | (w << 24)) ^ rcon;
        rcon <<= 1;
      } else if (i % 8 === 4) w = sub(w);
      k[i] = k[i - 8] ^ w;
    }
    decrypt = (data, iv) => {
      const result = data.slice(0, data.length - tagSize);
      const length = result.length;
      const words = new Int32Array(result.buffer, 0, length >> 2);
      const n = new Int32Array(iv.buffer);
      const out = new Int32Array(4), outBytes = new Uint8Array(out.buffer);
      // GCM encrypts from counter 2 on (1 makes the tag); the counter is big-endian
      for (let pos = 0, count = 2; pos < length; pos += 16, count++) {
        let a = n[0] ^ k[0], b = n[1] ^ k[1], c = n[2] ^ k[2];
        let d = ((count << 24) | ((count & 0xff00) << 8) | ((count >>> 8) & 0xff00) | (count >>> 24)) ^ k[3];
        for (let r = 4; r < 56; r += 4) {
          const a2 = T0[a & 255] ^ T1[(b >>> 8) & 255] ^ T2[(c >>> 16) & 255] ^ T3[d >>> 24] ^ k[r];
          const b2 = T0[b & 255] ^ T1[(c >>> 8) & 255] ^ T2[(d >>> 16) & 255] ^ T3[a >>> 24] ^ k[r + 1];
          const c2 = T0[c & 255] ^ T1[(d >>> 8) & 255] ^ T2[(a >>> 16) & 255] ^ T3[b >>> 24] ^ k[r + 2];
          d = T0[d & 255] ^ T1[(a >>> 8) & 255] ^ T2[(b >>> 16) & 255] ^ T3[c >>> 24] ^ k[r + 3];
          a = a2; b = b2; c = c2;
        }
        out[0] = (S[a & 255] | (S[(b >>> 8) & 255] << 8) | (S[(c >>> 16) & 255] << 16) | (S[d >>> 24] << 24)) ^ k[56];
        out[1] = (S[b & 255] | (S[(c >>> 8) & 255] << 8) | (S[(d >>> 16) & 255] << 16) | (S[a >>> 24] << 24)) ^ k[57];
        out[2] = (S[c & 255] | (S[(d >>> 8) & 255] << 8) | (S[(a >>> 16) & 255] << 16) | (S[b >>> 24] << 24)) ^ k[58];
        out[3] = (S[d & 255] | (S[(a >>> 8) & 255] << 8) | (S[(b >>> 16) & 255] << 16) | (S[c >>> 24] << 24)) ^ k[59];
        if (pos + 16 <= length) {
          const w = pos >> 2;
          words[w] ^= out[0]; words[w + 1] ^= out[1]; words[w + 2] ^= out[2]; words[w + 3] ^= out[3];
        } else {
          for (let i = pos; i < length; i++) result[i] ^= outBytes[i - pos];
        }
      }
      return Promise.resolve(result);
    };
  }

  const readPart = (start, length, number) => {
    const iv = new Uint8Array(12);
    iv.set(key.subarray(32, 40));
    new DataView(iv.buffer).setUint32(8, number);
    return decrypt(bytes.subarray(start, start + length), iv);
  };
  // the one entry of a part that is a zip; JSZip where the browser cannot unpack by itself
  const unzip = (data) => {
    let unpacker;
    try {
      unpacker = new DecompressionStream('deflate-raw');
    } catch (e) {
      return JSZip.loadAsync(data).then((zip) => zip.file('a').async('uint8array'));
    }
    const view = new DataView(data.buffer, data.byteOffset);
    const start = 30 + view.getUint16(26, true) + view.getUint16(28, true);
    const packed = data.subarray(start, start + view.getUint32(18, true));
    return new Response(new Blob([packed]).stream().pipeThrough(unpacker))
      .arrayBuffer()
      .then((buffer) => new Uint8Array(buffer));
  };

  return readPart(bytes.length - indexLength, indexLength, 0xffffffff).then((data) => {
    const index = JSON.parse(new TextDecoder().decode(data));
    const files = new Map(); // name -> its reader
    let position = 0;
    index.forEach((part, number) => {
      const start = position;
      position += part[0];
      const names = part[2];
      if (!part[1]) {
        files.set(names[0], () => readPart(start, part[0], number));
        return;
      }
      // unpacked once, for the first of its files that is asked for
      let content = null;
      let at = 0;
      for (let i = 0; i < names.length; i += 2) {
        const from = at;
        at += names[i + 1];
        const to = at;
        files.set(names[i], () => {
          if (!content) content = readPart(start, part[0], number).then(unzip);
          return content.then((all) => all.slice(from, to));
        });
      }
    });
    return (name) => {
      const read = files.get(name);
      return read ? read() : Promise.resolve(null);
    };
  });
};

// The game carries the key as bytes decoded from a string, not a plain number array, so a copier cannot lift it
// with a simple pattern and replay a reversal (the old scramble could be undone that way).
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

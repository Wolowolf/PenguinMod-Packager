// PenguinMod Desktop (section 504): "Compress sounds". Every sound of the game becomes an Ogg Opus file when that is
// smaller; the game's engine decodes it like any other sound file, to the same length. Works on the packager's copy of
// the project only.
import sha256 from './sha256';
import {canEncodeOpus, encodeOggOpus} from './ogg-opus';

const RATE = 48000;
// mono, stereo: rates at which Opus is taken to be indistinguishable from the original for music
const BITRATE = [96000, 128000];
const AT_ONCE = 4;
// a file that was already compressed with loss loses a little again, so only for a clear gain
const LOSSY_MAX_SHARE = 0.75;

// by file name (made from the content) and size: packaging again is quick while the window is open
const results = new Map();

const isLossless = (bytes) => {
  const start = String.fromCharCode(...bytes.subarray(0, 4));
  return start === 'RIFF' || start === 'fLaC';
};

// games are zipped, so a sound counts with its size in a zip
const zippedSize = async (bytes) => {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return Math.min(bytes.length, (await new Response(stream).arrayBuffer()).byteLength);
};

// {ogg, length}, or null when the sound stays as it is
const compress = async (bytes) => {
  let audio;
  try {
    audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.slice().buffer);
  } catch (e) {
    // broken, empty, or Scratch's own ADPCM format, which is small already
    return null;
  }
  if (audio.numberOfChannels > 2) return null;
  const ogg = await encodeOggOpus(audio, BITRATE[audio.numberOfChannels - 1]);
  const limit = await zippedSize(bytes) * (isLossless(bytes) ? 1 : LOSSY_MAX_SHARE);
  return ogg.length < limit ? {ogg, length: audio.length} : null;
};

/**
 * @param {JSZip} zip - the project, changed in place
 * @param {function({done: number, total: number})} onProgress - called after each sound
 * @param {function()} ensureNotAborted - throws once packaging was cancelled
 * @returns {Promise.<Array.<{name: string, before: number, after: number}>>} the sounds that were replaced
 */
export const compressSounds = async (zip, onProgress, ensureNotAborted) => {
  const projectFile = zip.file('project.json');
  if (!projectFile || !canEncodeOpus()) return [];
  const project = JSON.parse(await projectFile.async('string'));
  // sprites can share a sound file
  const users = new Map();
  for (const target of project.targets || []) {
    for (const sound of target.sounds || []) {
      const name = sound.md5ext || `${sound.assetId}.${sound.dataFormat}`;
      if (!zip.file(name)) continue;
      if (!users.has(name)) users.set(name, []);
      users.get(name).push(sound);
    }
  }
  const names = [...users.keys()];
  const total = names.length;
  const report = [];
  let done = 0;
  const work = async () => {
    while (names.length) {
      const name = names.shift();
      const bytes = await zip.file(name).async('uint8array');
      const key = `${name}:${bytes.length}`;
      if (!results.has(key)) {
        try {
          results.set(key, await compress(bytes));
        } catch (e) {
          console.warn('A sound could not be compressed and stays as it is:', name, e);
          results.set(key, null);
        }
      }
      ensureNotAborted();
      const result = results.get(key);
      if (result) {
        const assetId = (await sha256(result.ogg)).slice(0, 32);
        const md5ext = `${assetId}.ogg`;
        zip.remove(name);
        zip.file(md5ext, result.ogg);
        for (const sound of users.get(name)) {
          Object.assign(sound, {assetId, md5ext, dataFormat: 'ogg', format: '', rate: RATE, sampleCount: result.length});
        }
        report.push({name, before: bytes.length, after: result.ogg.length});
      }
      onProgress({done: ++done, total});
    }
  };
  await Promise.all(Array.from({length: AT_ONCE}, work));
  if (report.length) zip.file('project.json', JSON.stringify(project));
  return report;
};

// PenguinMod Desktop (section 355): "Compress large images for the graphics card". Large photo-like bitmap
// costumes and backdrops become KTX2 (Basis Universal) files when the result is measurably invisible on BC7 or
// ASTC 4x4 (quality-gate.js); devices without a format that passed load it as plain RGBA. Everything else stays
// as it is. The encoder and the metric tools run only in the packager window, in several workers at once, and
// results are kept (by the image's pixels) so packaging the same images again is quick. Games that end up with
// a KTX2 file get the Basis transcoder (transcoderScript), which scratch-render (pm-ktx2.js) uses while loading.
import request from '../../common/request';
import Database from '../../common/idb';
import pmIsPixelArt from 'scratch-render/src/pm-pixel-art.js';
import sha256 from '../sha256';
import {decodeImage} from '../bake-backdrops';
import CompressWorker from 'worker-loader?inline=true&fallback=false!./compress.worker.js';

const BASE = 'gpu-textures/';

// Smallest image worth compressing, in pixels; below it the saving in video memory is too small to matter
// and the file usually grows (measured, section 355).
export const MIN_PIXELS = 512 * 512;

const fetchText = name => request({url: BASE + name, type: 'text'});
const fetchBytes = async name => new Uint8Array(await request({url: BASE + name, type: 'arraybuffer'}));

// Results by pixels; raise when the encoder, its settings or the limits change.
const CACHE_VERSION = 1;
const cache = new Database('pm-gpu-textures', 1, 'results');
const cacheGet = async id => {
    try {
        const {transaction, store} = await cache.createTransaction('readonly');
        return await new Promise((resolve, reject) => {
            Database.setTransactionErrorHandler(transaction, reject);
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result || null);
        });
    } catch (e) {
        return null;
    }
};
const cacheSet = async value => {
    try {
        const {transaction, store} = await cache.createTransaction('readwrite');
        await new Promise((resolve, reject) => {
            Database.setTransactionErrorHandler(transaction, reject);
            store.put(value).onsuccess = () => resolve();
        });
    } catch (e) {
        // a result that isn't kept is only made again next time
    }
};

// One worker per logical processor, each working on one image.
const runInWorkers = async (jobs, work) => {
    const count = Math.max(1, Math.min(jobs.length, navigator.hardwareConcurrency || 2));
    let next = 0;
    const lane = async () => {
        let worker = null;
        try {
            while (next < jobs.length) {
                const job = jobs[next++];
                await work(job, () => {
                    if (!worker) worker = new CompressWorker();
                    return worker;
                });
            }
        } finally {
            if (worker) worker.terminate();
        }
    };
    await Promise.all(Array.from({length: count}, lane));
};

const askWorker = (worker, message, transfer) => new Promise((resolve, reject) => {
    worker.onmessage = ({data}) => (data.error ? reject(new Error(data.error)) : resolve(data.result));
    worker.onerror = e => reject(new Error(e.message));
    worker.postMessage(message, transfer);
});

// At most 256 colours: palette images, which block compression smears.
const fewColours = data => {
    const seen = new Set();
    for (let i = 0; i < data.length; i += 4) {
        seen.add(data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24));
        if (seen.size > 256) return false;
    }
    return true;
};

// Sharp line art and flat cartoon fills: most visible pixels equal both their right and lower neighbours
// exactly, and some neighbours differ sharply. Smooth gradients have the first but not the second; photos
// have neither. Hard edges are where block compression shows.
const LINE_ART_FLAT_SHARE = 0.5;
const HARD_STEP = 48;
const HARD_SHARE = 0.002;
const lineArt = (data, w, h) => {
    let flat = 0;
    let hard = 0;
    let visible = 0;
    for (let y = 0; y < h - 1; y++) {
        for (let x = 0; x < w - 1; x++) {
            const i = ((y * w) + x) * 4;
            if (!data[i + 3]) continue;
            visible++;
            const r = i + 4;
            const d = i + (w * 4);
            let same = true;
            for (let c = 0; c < 4; c++) {
                const dr = Math.abs(data[i + c] - data[r + c]);
                const dd = Math.abs(data[i + c] - data[d + c]);
                if (dr || dd) same = false;
                if (dr > HARD_STEP || dd > HARD_STEP) {
                    hard++;
                    break;
                }
            }
            if (same) flat++;
        }
    }
    return visible > 0 && flat / visible > LINE_ART_FLAT_SHARE && hard / visible > HARD_SHARE;
};

/**
 * Why an image is left as it is before trying to compress it, or null.
 * @param {ImageData} image - decoded image
 * @param {number} resolution - its bitmapResolution
 * @returns {?string} the reason
 */
export const skipReason = (image, resolution) => {
    const {data, width: w, height: h} = image;
    if (w * h < MIN_PIXELS) return 'small';
    if (pmIsPixelArt(data, w, h, resolution)) return 'pixel art';
    if (fewColours(data)) return '256 colours or fewer';
    if (lineArt(data, w, h)) return 'line art or flat fills';
    return null;
};

/**
 * Compresses what can be compressed invisibly, in place.
 * @param {JSZip} zip - the project
 * @param {function(object)} progress - called with {done, total, name}
 * @param {function()} ensureNotAborted - throws when packaging was cancelled
 * @returns {Promise<Array<object>>} one report per bitmap costume looked at
 */
export const compressTextures = async (zip, progress, ensureNotAborted) => {
    const projectFile = zip.file('project.json');
    if (!projectFile) return [];
    const project = JSON.parse(await projectFile.async('string'));
    const costumes = [];
    for (const target of project.targets || []) {
        for (const costume of target.costumes || []) {
            const format = (costume.dataFormat || '').toLowerCase();
            if (format === 'png' || format === 'jpg' || format === 'jpeg') costumes.push(costume);
        }
    }
    // one file can be several costumes
    const byFile = new Map();
    for (const costume of costumes) {
        const name = costume.md5ext || `${costume.assetId}.${costume.dataFormat}`;
        if (!byFile.has(name)) byFile.set(name, []);
        byFile.get(name).push(costume);
    }
    const reports = [];
    let done = 0;
    const stage = new Set(((project.targets || []).find(x => x.isStage) || {costumes: []}).costumes);
    const base = new URL(BASE, location.href).href;
    await runInWorkers([...byFile], async ([name, users], getWorker) => {
        ensureNotAborted();
        const file = zip.file(name);
        if (!file) return;
        const bytes = await file.async('uint8array');
        let image;
        try {
            image = await decodeImage(bytes);
        } catch (e) {
            return;
        }
        const report = {name, width: image.width, height: image.height, bytes: bytes.length};
        reports.push(report);
        const skip = skipReason(image, users[0].bitmapResolution || 1);
        if (skip) {
            report.result = `kept: ${skip}`;
        } else {
            const rgba = new Uint8Array(image.data.buffer);
            const mips = users.some(costume => stage.has(costume));
            const id = `${CACHE_VERSION}:${mips ? 1 : 0}:${image.width}x${image.height}:${await sha256(rgba)}`;
            let result = await cacheGet(id);
            report.cached = !!result;
            if (!result) {
                result = await askWorker(getWorker(), {
                    id: name, base, rgba, width: image.width, height: image.height, originalBytes: bytes.length, mips
                }, [rgba.buffer]);
                result = {id, ktx2: result.ktx2, attempt: result.attempt, formats: result.formats,
                    reason: result.reason, tries: result.tries.map(x => ({attempt: x.attempt, bytes: x.bytes,
                        targets: x.targets.map(y => `${y.target}: ${y.pass ? 'pass' : y.reason}`)}))};
                await cacheSet(result);
            }
            report.tries = result.tries;
            if (!result.ktx2) {
                report.result = `kept: ${result.reason}`;
            } else {
                const assetId = (await sha256(result.ktx2)).slice(0, 32);
                const md5ext = `${assetId}.ktx2`;
                zip.file(md5ext, result.ktx2);
                zip.remove(name);
                for (const costume of users) {
                    costume.assetId = assetId;
                    costume.md5ext = md5ext;
                    costume.dataFormat = 'ktx2';
                    // the formats a device may use; any other device loads it as plain RGBA
                    costume.pmGpuFormats = result.formats;
                }
                report.result = `${result.attempt} (${result.formats.join(', ')})`;
                report.ktx2Bytes = result.ktx2.length;
                report.backdrop = mips;
            }
        }
        progress({done: ++done, total: byFile.size, name});
    });
    progress({done, total: byFile.size, name: null});
    // eslint-disable-next-line no-console
    console.info('[gpu-textures]', JSON.stringify(reports));
    if (reports.some(r => r.ktx2Bytes)) zip.file('project.json', JSON.stringify(project));
    return reports;
};

const toBase64 = bytes => {
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(text);
};

/**
 * The Basis transcoder for a game, as script text: defines globalThis.PMBasisTranscoder.
 * Its WebAssembly is stored gzipped and unpacked with DecompressionStream.
 * @returns {Promise<string>} the script
 */
export const transcoderScript = async () => {
    const [js, wasm] = await Promise.all([fetchText('basis_transcoder.js'), fetchBytes('basis_transcoder.wasm')]);
    const gzipped = new Uint8Array(await new Response(
        new Blob([wasm]).stream().pipeThrough(new CompressionStream('gzip'))
    ).arrayBuffer());
    return `/* Basis Universal transcoder v2.50 - https://github.com/BinomialLLC/basis_universal
 * Copyright Binomial LLC - Apache License 2.0 - https://www.apache.org/licenses/LICENSE-2.0 */
globalThis.PMBasisTranscoder = function () {
${js}
var gz = Uint8Array.from(atob("${toBase64(gzipped)}"), function (c) { return c.charCodeAt(0); });
return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
  .then(function (wasm) { return BASIS({wasmBinary: new Uint8Array(wasm)}); });
};`;
};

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
import {decodeImage, bakeBackdrops} from '../bake-backdrops';
import {getJSZip} from '../packager';
import CompressWorker from 'worker-loader?inline=true&fallback=false!./compress.worker.js';

const BASE = 'gpu-textures/';

// Smallest image worth compressing, in pixels; below it the saving in video memory is too small to matter
// and the file usually grows (measured, section 355).
export const MIN_PIXELS = 512 * 512;

const fetchText = name => request({url: BASE + name, type: 'text'});
const fetchBytes = async name => new Uint8Array(await request({url: BASE + name, type: 'arraybuffer'}));

// Results by pixels; raise when the encoder, its settings or the limits change.
const CACHE_VERSION = 2;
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

// Width x height from a PNG or JPEG header without decoding it (0 when unknown): to start the biggest images first.
export const headerPixels = bytes => {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length >= 24) {
        const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return v.getUint32(16) * v.getUint32(20);
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
        for (let i = 2; i + 9 < bytes.length;) {
            if (bytes[i] !== 0xff) return 0;
            const marker = bytes[i + 1];
            if (marker === 0xff) {
                i++;
                continue;
            }
            const length = (bytes[i + 2] << 8) | bytes[i + 3];
            // SOF0-15 except DHT (c4), JPG (c8) and DAC (cc)
            if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                return ((bytes[i + 5] << 8) | bytes[i + 6]) * ((bytes[i + 7] << 8) | bytes[i + 8]);
            }
            i += 2 + length;
        }
    }
    return 0;
};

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

// One queue of images per packager page (section 359), shared by the warm-up that starts when the packager opens
// (warmTextures) and by packaging (compressTextures), so no image is worked on twice and the two together never
// use more than one image per logical processor. Each task is one image file; its result is also kept in the
// cache (by pixels), so a result from the warm-up is only ever used for exactly the same pixels: a sprite that
// was changed, replaced or deleted since simply doesn't match. A task nobody wants any more is dropped, or its
// worker stopped. Closing the window or the app stops the workers; results already kept stay valid (one
// transaction each), so nothing can be left half-written.
const cores = () => navigator.hardwareConcurrency || 2;
const tasks = new Map();
const queued = [];
let running = 0;
let warmPaused = false;
const idleWorkers = new Map();

const isLarge = task => !task.pixels || task.pixels >= MIN_PIXELS;
const wantedByPackaging = task => [...task.owners].some(owner => !owner.warm);

const takeWorker = threads => {
    const idle = idleWorkers.get(threads);
    return (idle && idle.pop()) || new CompressWorker();
};
const giveBackWorker = (threads, worker) => {
    if (!idleWorkers.has(threads)) idleWorkers.set(threads, []);
    idleWorkers.get(threads).push(worker);
};
const stopIdleWorkers = () => {
    for (const list of idleWorkers.values()) for (const worker of list) worker.terminate();
    idleWorkers.clear();
};

const askWorker = (worker, message, transfer) => new Promise((resolve, reject) => {
    worker.onmessage = ({data}) => (data.error ? reject(new Error(data.error)) : resolve(data.result));
    worker.onerror = e => reject(new Error(e.message));
    worker.postMessage(message, transfer);
});

// Decodes, checks and (when needed) encodes one image; the outcome is what a report needs.
const work = async (task, threads) => {
    let image;
    try {
        image = await decodeImage(task.bytes);
    } catch (e) {
        return {broken: true};
    }
    const outcome = {width: image.width, height: image.height};
    const skip = skipReason(image, task.resolution);
    if (skip) return {...outcome, skip};
    const rgba = new Uint8Array(image.data.buffer);
    const id = `${CACHE_VERSION}:${task.mips ? 1 : 0}:${image.width}x${image.height}:${await sha256(rgba)}`;
    const cached = await cacheGet(id);
    if (cached) return {...outcome, cached: true, result: cached};
    if (task.cancelled) throw new Error('cancelled');
    const worker = takeWorker(threads);
    task.worker = worker;
    let result;
    try {
        result = await askWorker(worker, {
            id, base: new URL(BASE, location.href).href, threads, rgba, width: image.width, height: image.height,
            originalBytes: task.bytes.length, mips: task.mips
        }, [rgba.buffer]);
    } catch (e) {
        worker.terminate();
        throw e;
    }
    task.worker = null;
    if (task.cancelled) worker.terminate();
    else giveBackWorker(threads, worker);
    result = {id, ktx2: result.ktx2, attempt: result.attempt, formats: result.formats, reason: result.reason,
        tries: result.tries.map(x => ({attempt: x.attempt, bytes: x.bytes, encodeMs: x.encodeMs, checkMs: x.checkMs,
            targets: x.targets.map(y => `${y.target}: ${y.pass ? 'pass' : y.reason}`)}))};
    await cacheSet(result);
    return {...outcome, cached: false, result};
};

// Starts queued tasks while processors are free: images packaging waits for first, the warm-up's only while the
// packager window has the focus (so editing in another window isn't slowed down by work nobody asked for yet).
const pump = () => {
    while (running < cores()) {
        let index = queued.findIndex(wantedByPackaging);
        if (index < 0 && !warmPaused) index = queued.length ? 0 : -1;
        if (index < 0) break;
        const task = queued.splice(index, 1)[0];
        // spare processors become encoder threads when fewer large images are left than processors (section 358)
        const large = queued.filter(isLarge).length + running + 1;
        const threads = Math.max(1, Math.floor(cores() / Math.min(large, cores())));
        running++;
        task.started = true;
        work(task, threads).then(task.resolve, task.reject).finally(() => {
            running--;
            // a cancelled task's key may already belong to a new task for the same image
            if (tasks.get(task.key) === task) tasks.delete(task.key);
            if (!running && !queued.length) stopIdleWorkers();
            pump();
        });
    }
};

const requestTask = (job, owner) => {
    let task = tasks.get(job.key);
    if (!task) {
        task = {...job, owners: new Set(), started: false, cancelled: false, worker: null};
        task.promise = new Promise((resolve, reject) => {
            task.resolve = resolve;
            task.reject = reject;
        });
        // nobody may be waiting any more when it's cancelled
        task.promise.catch(() => {});
        tasks.set(job.key, task);
        // biggest first, so no big image is left running alone at the end
        const at = queued.findIndex(other => other.pixels < task.pixels);
        queued.splice(at < 0 ? queued.length : at, 0, task);
    }
    task.owners.add(owner);
    pump();
    return task.promise;
};

const releaseOwner = owner => {
    for (const task of [...tasks.values()]) {
        if (!task.owners.delete(owner) || task.owners.size) continue;
        task.cancelled = true;
        tasks.delete(task.key);
        if (!task.started) {
            queued.splice(queued.indexOf(task), 1);
            task.reject(new Error('cancelled'));
        } else if (task.worker) {
            // the worker is stopped; its task ends with an error and frees its processor
            task.worker.terminate();
            task.worker.onerror({message: 'cancelled'});
        }
    }
    pump();
};

// The image files of a project, each with what its task needs; one file can be several costumes.
const projectJobs = async zip => {
    const projectFile = zip.file('project.json');
    if (!projectFile) return {project: null, jobs: []};
    const project = JSON.parse(await projectFile.async('string'));
    const stage = new Set(((project.targets || []).find(x => x.isStage) || {costumes: []}).costumes);
    const byFile = new Map();
    for (const target of project.targets || []) {
        for (const costume of target.costumes || []) {
            const format = (costume.dataFormat || '').toLowerCase();
            if (format !== 'png' && format !== 'jpg' && format !== 'jpeg') continue;
            const name = costume.md5ext || `${costume.assetId}.${costume.dataFormat}`;
            if (!byFile.has(name)) byFile.set(name, []);
            byFile.get(name).push(costume);
        }
    }
    const jobs = [];
    for (const [name, users] of byFile) {
        const file = zip.file(name);
        if (!file) continue;
        const bytes = await file.async('uint8array');
        const mips = users.some(costume => stage.has(costume));
        const resolution = users[0].bitmapResolution || 1;
        jobs.push({name, users, bytes, mips, resolution, pixels: headerPixels(bytes),
            key: `${mips ? 1 : 0}:${resolution}:${await sha256(bytes)}`});
    }
    return {project, jobs};
};

let currentWarm = null;
let warmGeneration = 0;

/**
 * Starts compressing a project's images in the background, so packaging finds them done (section 359).
 * Calling it again replaces the previous warm-up: images both want keep going, the others are dropped.
 * @param {ArrayBuffer|null} projectBytes - the project (sb3), or null to stop
 * @param {object} [options] - the packager options (stageWidth, stageHeight, backdropBake): backdrops are
 *   baked first, like packaging does, so the warm-up works on the same pixels
 * @returns {Promise<void>}
 */
export const warmTextures = async (projectBytes, options) => {
    const generation = ++warmGeneration;
    let owner = null;
    if (projectBytes) {
        try {
            const zip = await (await getJSZip()).loadAsync(projectBytes);
            await bakeBackdrops(zip, options.stageWidth, options.stageHeight, options.backdropBake);
            const {jobs} = await projectJobs(zip);
            // a newer call (another project, other options, or stop) has taken over
            if (generation !== warmGeneration) return;
            owner = {warm: true};
            for (const job of jobs) requestTask(job, owner);
        } catch (e) {
            if (generation !== warmGeneration) return;
            // the warm-up only saves time later; packaging reports real problems
            // eslint-disable-next-line no-console
            console.warn('[gpu-textures] warm-up failed', e);
        }
    } else if (generation !== warmGeneration) {
        return;
    }
    // after the new requests, so images both want are never stopped
    if (currentWarm) releaseOwner(currentWarm);
    currentWarm = owner;
};

/**
 * Pauses or resumes starting the warm-up's images (running ones finish); packaging is never paused.
 * @param {boolean} paused - true while the packager window doesn't have the focus
 */
export const pauseWarmTextures = paused => {
    warmPaused = paused;
    pump();
};

/**
 * Compresses what can be compressed invisibly, in place.
 * @param {JSZip} zip - the project
 * @param {function(object)} progress - called with {done, total, name}
 * @param {function()} ensureNotAborted - throws when packaging was cancelled
 * @returns {Promise<Array<object>>} one report per bitmap costume looked at
 */
export const compressTextures = async (zip, progress, ensureNotAborted) => {
    const {project, jobs} = await projectJobs(zip);
    if (!project) return [];
    const reports = [];
    let done = 0;
    const owner = {warm: false};
    let abortTimer = null;
    const aborted = new Promise((resolve, reject) => {
        abortTimer = setInterval(() => {
            try {
                ensureNotAborted();
            } catch (e) {
                reject(e);
            }
        }, 250);
    });
    const one = async job => {
        const outcome = await requestTask(job, owner);
        if (!outcome.broken) {
            const report = {name: job.name, width: outcome.width, height: outcome.height, bytes: job.bytes.length};
            reports.push(report);
            const result = outcome.result;
            if (outcome.skip) {
                report.result = `kept: ${outcome.skip}`;
            } else {
                report.cached = outcome.cached;
                report.tries = result.tries;
                if (!result.ktx2) {
                    report.result = `kept: ${result.reason}`;
                } else {
                    const assetId = (await sha256(result.ktx2)).slice(0, 32);
                    const md5ext = `${assetId}.ktx2`;
                    zip.file(md5ext, result.ktx2);
                    zip.remove(job.name);
                    for (const costume of job.users) {
                        costume.assetId = assetId;
                        costume.md5ext = md5ext;
                        costume.dataFormat = 'ktx2';
                        // the formats a device may use; any other device loads it as plain RGBA
                        costume.pmGpuFormats = result.formats;
                    }
                    report.result = `${result.attempt} (${result.formats.join(', ')})`;
                    report.ktx2Bytes = result.ktx2.length;
                    report.backdrop = job.mips;
                }
            }
        }
        progress({done: ++done, total: jobs.length, name: job.name});
    };
    try {
        await Promise.race([Promise.all(jobs.map(one)), aborted]);
    } finally {
        clearInterval(abortTimer);
        releaseOwner(owner);
    }
    progress({done, total: jobs.length, name: null});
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

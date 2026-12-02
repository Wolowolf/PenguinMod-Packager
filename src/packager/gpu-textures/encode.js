// Packager-only: turns one bitmap into a KTX2 (Basis Universal) file and finds, per kind of graphics card,
// whether the result is measurably invisible there.
import {decodeBlocks} from './block-decode.js';
import {premultiply, checkPair} from './quality-gate.js';

// What a game can turn the file into (scratch-render picks the best its device has, among those that passed;
// other devices load the image as plain RGBA). Checked in this order: ASTC passes most often, so a failing
// image usually stops early. ASTC is checked through the transcoder's RGBA output: UASTC is a subset of
// ASTC 4x4, so the device decodes exactly those pixels.
export const TARGETS = [
    {name: 'ASTC 4x4', tf: 'cTFRGBA32', decode: null},
    {name: 'BC7', tf: 'cTFBC7_RGBA', decode: 'bc7'}
];

// UASTC with zstd, no RDO (it never passed). Level 2 first; level 4 (slowest, best) only when a target fails.
export const UASTC_FIRST = {label: 'UASTC 2', level: 2};
export const UASTC_BEST = {label: 'UASTC 4', level: 4};
// Tried only when the UASTC file is bigger than the original PNG/JPEG; used when it passes at least the
// same targets.
export const ETC1S_ATTEMPT = {label: 'ETC1S', etc1s: true};

const encodeOnce = (basis, pm, w, h, attempt, mips) => {
    const enc = new basis.BasisEncoder();
    try {
        if (basis.pmThreads > 1) enc.controlThreading(true, basis.pmThreads - 1);
        enc.setCreateKTX2File(true);
        enc.setSliceSourceImage(0, pm, w, h, basis.ldr_image_type.cRGBA32.value);
        enc.setCheckForAlpha(true);
        enc.setPerceptual(true);
        // only backdrops can use mipmaps (sprites are drawn nearest)
        enc.setMipGen(mips);
        enc.setMipSRGB(true);
        enc.setKTX2AndBasisSRGBTransferFunc(false);
        if (attempt.etc1s) {
            enc.setUASTC(false);
            enc.setQualityLevel(255);
        } else {
            enc.setUASTC(true);
            enc.setPackUASTCFlags(attempt.level);
            enc.setKTX2UASTCSupercompression(true);
            enc.setRDOUASTC(false);
        }
        const out = new Uint8Array(Math.max(65536, (w * h * 8) + 65536));
        const size = enc.encode(out);
        if (!size) throw new Error('Basis encoder failed');
        return out.slice(0, size);
    } finally {
        enc.delete();
    }
};

/** Level 0 of a KTX2 file as one target would show it (premultiplied RGBA). */
export const decodeTarget = (basis, ktx2, w, h, target) => {
    const file = new basis.KTX2File(ktx2);
    try {
        if (!file.isValid() || !file.startTranscoding()) throw new Error('bad KTX2');
        const fmt = basis.transcoder_texture_format[target.tf].value;
        const dst = new Uint8Array(file.getImageTranscodedSizeInBytes(0, 0, 0, fmt));
        if (!file.transcodeImage(dst, 0, 0, 0, fmt, 0, -1, -1)) throw new Error(`transcode to ${target.name} failed`);
        return target.decode ? decodeBlocks(target.decode, dst, w, h) : dst;
    } finally {
        file.close();
        file.delete();
    }
};

/**
 * Judges every target separately: a device whose format failed loads that image as plain RGBA.
 * @param {object} basis initialised Basis encoder module
 * @param {object} tools metric tools for checkPair
 * @param {Uint8Array} rgba straight-alpha RGBA
 * @param {number} w width
 * @param {number} h height
 * @param {number} originalBytes size of the image's current file
 * @param {boolean} mips whether to put mipmaps in the file (backdrops)
 * @returns {Promise<{ktx2: Uint8Array|null, attempt: string|null, formats: string[], reason: string, tries: object[]}>}
 *   formats: the targets that passed (names as in TARGETS)
 */
export const compressImage = async (basis, tools, rgba, w, h, originalBytes, mips) => {
    const pm = premultiply(rgba);
    const tries = [];
    const attempt = async a => {
        const started = performance.now();
        const ktx2 = encodeOnce(basis, pm, w, h, a, mips);
        const encoded = performance.now();
        const t = {attempt: a.label, bytes: ktx2.length, targets: [], encodeMs: Math.round(encoded - started)};
        tries.push(t);
        for (const target of TARGETS) {
            const r = await checkPair(tools, pm, decodeTarget(basis, ktx2, w, h, target), w, h);
            t.targets.push({target: target.name, ...r});
        }
        t.checkMs = Math.round(performance.now() - encoded);
        return {ktx2, attempt: a.label, formats: t.targets.filter(x => x.pass).map(x => x.target)};
    };
    let best = await attempt(UASTC_FIRST);
    if (best.formats.length < TARGETS.length) {
        const slow = await attempt(UASTC_BEST);
        if (slow.formats.length > best.formats.length) best = slow;
    }
    if (!best.formats.length) {
        const last = tries[tries.length - 1].targets;
        return {ktx2: null, attempt: null, formats: [], reason: last.map(x => `${x.target}: ${x.reason}`).join('; '), tries};
    }
    if (best.ktx2.length > originalBytes) {
        const small = await attempt(ETC1S_ATTEMPT);
        if (small.ktx2.length < best.ktx2.length && best.formats.every(f => small.formats.includes(f))) best = small;
    }
    return {...best, reason: `invisible on ${best.formats.join(', ')}`, tries};
};

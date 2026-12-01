// Decides whether a compressed copy of an image is measurably invisible.
// Runs only in the packager window. Thresholds come from the user's rule (gpu-textures):
// "visibly the same unless compared side by side or zoomed in": PSNR >= 45 dB as a quick filter,
// Butteraugli max-norm <= 1.5, SSIMULACRA 2 >= 80, CIEDE2000 99th percentile <= 2.0 in smooth regions,
// each on the image composited over black, white and a mid-grey checker (which also judges soft alpha edges).

export const LIMITS = {
    psnr: 45,
    butteraugli: 1.5,
    ssimulacra2: 80,
    de2000p99: 2.0
};

const CHECKER = 8;
const BACKGROUNDS = [
    {name: 'black', at: () => 0},
    {name: 'white', at: () => 255},
    {name: 'checker', at: (x, y) => ((((x / CHECKER) | 0) + ((y / CHECKER) | 0)) & 1 ? 160 : 96)}
];

/** Straight RGBA -> premultiplied RGBA (what the stage draws with). */
export const premultiply = rgba => {
    const out = new Uint8Array(rgba.length);
    for (let i = 0; i < rgba.length; i += 4) {
        const a = rgba[i + 3];
        out[i] = Math.round(rgba[i] * a / 255);
        out[i + 1] = Math.round(rgba[i + 1] * a / 255);
        out[i + 2] = Math.round(rgba[i + 2] * a / 255);
        out[i + 3] = a;
    }
    return out;
};

const hasTransparency = pm => {
    for (let i = 3; i < pm.length; i += 4) if (pm[i] !== 255) return true;
    return false;
};

// Premultiplied RGBA over a background -> opaque RGBA.
const composite = (pm, w, h, bg) => {
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = ((y * w) + x) * 4;
            const b = bg.at(x, y) * (255 - pm[i + 3]) / 255;
            out[i] = Math.min(255, Math.round(pm[i] + b));
            out[i + 1] = Math.min(255, Math.round(pm[i + 1] + b));
            out[i + 2] = Math.min(255, Math.round(pm[i + 2] + b));
            out[i + 3] = 255;
        }
    }
    return out;
};

const rgbOnly = rgba => {
    const out = new Uint8Array(rgba.length / 4 * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
        out[j] = rgba[i];
        out[j + 1] = rgba[i + 1];
        out[j + 2] = rgba[i + 2];
    }
    return out;
};

const psnr = (a, b) => {
    let se = 0, n = 0;
    for (let i = 0; i < a.length; i += 4) {
        for (let c = 0; c < 3; c++) {
            const d = a[i + c] - b[i + c];
            se += d * d;
        }
        n += 3;
    }
    if (!se) return Infinity;
    return 10 * Math.log10(255 * 255 / (se / n));
};

// sRGB 8-bit -> CIE Lab (D65)
const LIN = new Float64Array(256);
for (let i = 0; i < 256; i++) {
    const c = i / 255;
    LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const f = t => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27 * t) + 16) / 116);
const lab = (r, g, b) => {
    const R = LIN[r], G = LIN[g], B = LIN[b];
    const X = ((0.4124564 * R) + (0.3575761 * G) + (0.1804375 * B)) / 0.95047;
    const Y = (0.2126729 * R) + (0.7151522 * G) + (0.0721750 * B);
    const Z = ((0.0193339 * R) + (0.1191920 * G) + (0.9503041 * B)) / 1.08883;
    const fx = f(X), fy = f(Y), fz = f(Z);
    return [(116 * fy) - 16, 500 * (fx - fy), 200 * (fy - fz)];
};

const rad = Math.PI / 180;
/** CIEDE2000 colour difference. */
export const ciede2000 = (l1, l2) => {
    const [L1, a1, b1] = l1, [L2, a2, b2] = l2;
    const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
    const Cm = (C1 + C2) / 2;
    const G = 0.5 * (1 - Math.sqrt(Math.pow(Cm, 7) / (Math.pow(Cm, 7) + Math.pow(25, 7))));
    const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2;
    const Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2);
    const hp = (b, ap) => {
        if (b === 0 && ap === 0) return 0;
        const h = Math.atan2(b, ap) / rad;
        return h < 0 ? h + 360 : h;
    };
    const hp1 = hp(b1, ap1), hp2 = hp(b2, ap2);
    const dL = L2 - L1, dC = Cp2 - Cp1;
    let dh = 0;
    if (Cp1 * Cp2 !== 0) {
        dh = hp2 - hp1;
        if (dh > 180) dh -= 360;
        else if (dh < -180) dh += 360;
    }
    const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin(dh * rad / 2);
    const Lm = (L1 + L2) / 2, Cpm = (Cp1 + Cp2) / 2;
    let hm = hp1 + hp2;
    if (Cp1 * Cp2 !== 0) {
        if (Math.abs(hp1 - hp2) > 180) hm += hm < 360 ? 360 : -360;
        hm /= 2;
    }
    const T = 1 - (0.17 * Math.cos((hm - 30) * rad)) + (0.24 * Math.cos(2 * hm * rad)) +
        (0.32 * Math.cos(((3 * hm) + 6) * rad)) - (0.20 * Math.cos(((4 * hm) - 63) * rad));
    const dTheta = 30 * Math.exp(-Math.pow((hm - 275) / 25, 2));
    const Rc = 2 * Math.sqrt(Math.pow(Cpm, 7) / (Math.pow(Cpm, 7) + Math.pow(25, 7)));
    const Sl = 1 + (0.015 * Math.pow(Lm - 50, 2) / Math.sqrt(20 + Math.pow(Lm - 50, 2)));
    const Sc = 1 + (0.045 * Cpm);
    const Sh = 1 + (0.015 * Cpm * T);
    const Rt = -Math.sin(2 * dTheta * rad) * Rc;
    return Math.sqrt(Math.pow(dL / Sl, 2) + Math.pow(dC / Sc, 2) + Math.pow(dH / Sh, 2) +
        (Rt * (dC / Sc) * (dH / Sh)));
};

// A 4x4 block is smooth when no neighbouring pixels inside it differ by more than SMOOTH_STEP
// in any channel: flat areas and gradients, where banding and colour shifts show most.
const SMOOTH_STEP = 3;
const smoothDeltaE99 = (ref, test, w, h) => {
    const values = [];
    for (let by = 0; by + 4 <= h; by += 4) {
        for (let bx = 0; bx + 4 <= w; bx += 4) {
            let smooth = true;
            for (let y = 0; y < 4 && smooth; y++) {
                for (let x = 0; x < 4 && smooth; x++) {
                    const i = (((by + y) * w) + bx + x) * 4;
                    for (let c = 0; c < 3 && smooth; c++) {
                        if (x < 3 && Math.abs(ref[i + c] - ref[i + 4 + c]) > SMOOTH_STEP) smooth = false;
                        if (y < 3 && Math.abs(ref[i + c] - ref[i + (w * 4) + c]) > SMOOTH_STEP) smooth = false;
                    }
                }
            }
            if (!smooth) continue;
            for (let y = 0; y < 4; y++) {
                for (let x = 0; x < 4; x++) {
                    const i = (((by + y) * w) + bx + x) * 4;
                    if (ref[i] === test[i] && ref[i + 1] === test[i + 1] && ref[i + 2] === test[i + 2]) {
                        values.push(0);
                    } else {
                        values.push(ciede2000(lab(ref[i], ref[i + 1], ref[i + 2]),
                            lab(test[i], test[i + 1], test[i + 2])));
                    }
                }
            }
        }
    }
    if (!values.length) return {p99: 0, count: 0};
    values.sort((a, b) => a - b);
    return {p99: values[Math.min(values.length - 1, Math.floor(values.length * 0.99))], count: values.length};
};

// Soft alpha edges: pixels the original draws partly transparent (reported only; the composited checks judge it).
const softAlphaError = (ref, test) => {
    let max = 0;
    for (let i = 3; i < ref.length; i += 4) {
        const a = ref[i];
        if (a > 0 && a < 255) max = Math.max(max, Math.abs(a - test[i]));
    }
    return max;
};

/**
 * @param {object} tools {butteraugli(refRGBA, testRGBA, w, h) -> number, ssimulacra2(refRGB, testRGB, w, h) -> number}
 * @param {Uint8Array} refPM original, premultiplied RGBA
 * @param {Uint8Array} testPM decoded compressed copy, premultiplied RGBA
 * @returns {{pass: boolean, reason: string, metrics: object}}
 */
export const checkPair = async (tools, refPM, testPM, w, h) => {
    const metrics = {};
    metrics.alpha = softAlphaError(refPM, testPM);
    const backgrounds = hasTransparency(refPM) ? BACKGROUNDS : [BACKGROUNDS[0]];
    let worst = {psnr: Infinity, butteraugli: 0, ssimulacra2: 100, de2000p99: 0};
    // Cheap checks on every background first, so a clear failure skips the slow ones.
    const pairs = backgrounds.map(bg => ({
        bg: bg.name,
        ref: composite(refPM, w, h, bg),
        test: composite(testPM, w, h, bg)
    }));
    for (const p of pairs) {
        const v = psnr(p.ref, p.test);
        worst.psnr = Math.min(worst.psnr, v);
        if (v < LIMITS.psnr) {
            Object.assign(metrics, worst);
            return {pass: false, reason: `PSNR ${v.toFixed(1)} dB over ${p.bg}`, metrics};
        }
    }
    for (const p of pairs) {
        const d = smoothDeltaE99(p.ref, p.test, w, h);
        worst.de2000p99 = Math.max(worst.de2000p99, d.p99);
        if (d.p99 > LIMITS.de2000p99) {
            Object.assign(metrics, worst);
            return {pass: false, reason: `smooth-area colour shift ΔE00 p99 ${d.p99.toFixed(2)} over ${p.bg}`, metrics};
        }
    }
    for (const p of pairs) {
        const s = w >= 8 && h >= 8 ? await tools.ssimulacra2(rgbOnly(p.ref), rgbOnly(p.test), w, h) : 100;
        worst.ssimulacra2 = Math.min(worst.ssimulacra2, s);
        if (s < LIMITS.ssimulacra2) {
            Object.assign(metrics, worst);
            return {pass: false, reason: `SSIMULACRA 2 ${s.toFixed(1)} over ${p.bg}`, metrics};
        }
    }
    for (const p of pairs) {
        const b = await tools.butteraugli(p.ref, p.test, w, h);
        worst.butteraugli = Math.max(worst.butteraugli, b);
        if (b > LIMITS.butteraugli) {
            Object.assign(metrics, worst);
            return {pass: false, reason: `Butteraugli ${b.toFixed(2)} over ${p.bg}`, metrics};
        }
    }
    Object.assign(metrics, worst);
    return {pass: true, reason: 'invisible', metrics};
};

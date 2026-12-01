// Decoder for BC7, the block format desktop graphics cards get. The packager uses it only to check, before it
// compresses an image, what those cards would really show (ASTC needs none: UASTC is a subset of it, so the
// transcoder's RGBA output is exactly what the card shows). Ported from Basis Universal v2.50 (Apache-2.0,
// Binomial LLC): basisu_transcoder.cpp (bc7u).
import {P2, P3, A2, A31, A32} from './bc7-tables.js';

const W2 = [0, 21, 43, 64];
const W3 = [0, 9, 18, 27, 37, 46, 55, 64];
const W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
const WT = {2: W2, 3: W3, 4: W4};

const interp = (l, h, w, bits) => {
    const t = WT[bits][w];
    return (l * (64 - t) + h * t + 32) >> 6;
};
const dq = (v, bits) => {
    v <<= 8 - bits;
    return v | (v >> bits);
};
const dqp = (v, p, bits) => {
    const total = bits + 1;
    v = ((v << 1) | p) << (8 - total);
    return v | (v >> total);
};

// Reads bits from a 16-byte block, low bit first.
class Bits {
    constructor (b, o) {
        this.b = b;
        this.o = o;
        this.pos = 0;
    }
    read (n) {
        let v = 0;
        for (let i = 0; i < n; i++, this.pos++) {
            v |= ((this.b[this.o + (this.pos >> 3)] >> (this.pos & 7)) & 1) << i;
        }
        return v;
    }
}

// out: 64 bytes (16 RGBA pixels, row by row)
const bc7Block = (b, o, out) => {
    const first = b[o];
    let mode = 0;
    while (mode < 8 && !(first & (1 << mode))) mode++;
    if (mode === 8) {
        out.fill(0);
        return;
    }
    const r = new Bits(b, o);
    r.read(mode + 1);
    if (mode === 0 || mode === 2 || mode === 1 || mode === 3 || mode === 7) {
        const three = mode === 0 || mode === 2;
        const subsets = three ? 3 : 2;
        const ends = subsets * 2;
        const comps = mode === 7 ? 4 : 3;
        const wb = (mode === 0 || mode === 1) ? 3 : 2;
        const eb = [4, 6, 5, 7, 0, 0, 0, 5][mode];
        const pbits = [6, 2, 0, 4, 0, 0, 0, 4][mode];
        const part = r.read(mode === 0 ? 4 : 6);
        const e = [];
        for (let i = 0; i < ends; i++) e.push([0, 0, 0, 255]);
        for (let c = 0; c < comps; c++) for (let i = 0; i < ends; i++) e[i][c] = r.read(eb);
        const p = [];
        for (let i = 0; i < pbits; i++) p.push(r.read(1));
        const w = new Array(16);
        for (let i = 0; i < 16; i++) {
            const anchor = three ?
                (i === 0 || i === A31[part] || i === A32[part]) :
                (i === 0 || i === A2[part]);
            w[i] = r.read(anchor ? wb - 1 : wb);
        }
        for (let i = 0; i < ends; i++) {
            for (let c = 0; c < comps; c++) {
                if (!pbits) e[i][c] = dq(e[i][c], eb);
                else e[i][c] = dqp(e[i][c], p[mode === 1 ? (i >> 1) : i], eb);
            }
        }
        const table = three ? P3 : P2;
        for (let i = 0; i < 16; i++) {
            const s = table[part * 16 + i];
            const l = e[s * 2], h = e[s * 2 + 1];
            for (let c = 0; c < 4; c++) {
                out[i * 4 + c] = c < comps ? interp(l[c], h[c], w[i], wb) : 255;
            }
        }
        return;
    }
    if (mode === 4 || mode === 5) {
        const rot = r.read(2);
        const idx = mode === 4 ? r.read(1) : 0;
        const eb = mode === 4 ? 5 : 7;
        const ab = mode === 4 ? 6 : 8;
        const aw = mode === 4 ? 3 : 2;
        const e = [[0, 0, 0, 0], [0, 0, 0, 0]];
        for (let c = 0; c < 4; c++) for (let i = 0; i < 2; i++) e[i][c] = r.read(c === 3 ? ab : eb);
        const bits = [idx ? aw : 2, idx ? 2 : aw];
        const w = new Array(16), a = new Array(16);
        for (let i = 0; i < 16; i++) (idx ? a : w)[i] = r.read(bits[idx] - (i ? 0 : 1));
        for (let i = 0; i < 16; i++) (idx ? w : a)[i] = r.read(bits[1 - idx] - (i ? 0 : 1));
        for (let i = 0; i < 2; i++) for (let c = 0; c < 4; c++) e[i][c] = dq(e[i][c], c === 3 ? ab : eb);
        for (let i = 0; i < 16; i++) {
            const px = [
                interp(e[0][0], e[1][0], w[i], bits[0]),
                interp(e[0][1], e[1][1], w[i], bits[0]),
                interp(e[0][2], e[1][2], w[i], bits[0]),
                interp(e[0][3], e[1][3], a[i], bits[1])
            ];
            if (rot) {
                const t = px[3];
                px[3] = px[rot - 1];
                px[rot - 1] = t;
            }
            out.set(px, i * 4);
        }
        return;
    }
    // mode 6
    const e = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let c = 0; c < 4; c++) for (let i = 0; i < 2; i++) e[i][c] = r.read(7);
    const p0 = r.read(1), p1 = r.read(1);
    for (let c = 0; c < 4; c++) {
        e[0][c] = (e[0][c] << 1) | p0;
        e[1][c] = (e[1][c] << 1) | p1;
    }
    for (let i = 0; i < 16; i++) {
        const s = r.read(i ? 4 : 3);
        for (let c = 0; c < 4; c++) out[i * 4 + c] = interp(e[0][c], e[1][c], s, 4);
    }
};

const DECODERS = {bc7: bc7Block};

/**
 * Decodes a whole level of 16-byte blocks to RGBA.
 * @param {'bc7'} format
 * @param {Uint8Array} blocks transcoded level
 * @param {number} width image width in pixels
 * @param {number} height image height in pixels
 * @returns {Uint8Array} width*height*4 RGBA bytes
 */
export const decodeBlocks = (format, blocks, width, height) => {
    const fn = DECODERS[format];
    const bw = Math.ceil(width / 4), bh = Math.ceil(height / 4);
    const out = new Uint8Array(width * height * 4);
    const px = new Uint8Array(64);
    for (let by = 0; by < bh; by++) {
        for (let bx = 0; bx < bw; bx++) {
            fn(blocks, ((by * bw) + bx) * 16, px);
            for (let y = 0; y < 4; y++) {
                const iy = (by * 4) + y;
                if (iy >= height) break;
                for (let x = 0; x < 4; x++) {
                    const ix = (bx * 4) + x;
                    if (ix >= width) break;
                    out.set(px.subarray(((y * 4) + x) * 4, ((y * 4) + x + 1) * 4), ((iy * width) + ix) * 4);
                }
            }
        }
    }
    return out;
};

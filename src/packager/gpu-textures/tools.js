// Loads the encoder and the metric tools (static/gpu-textures) inside a compression worker.

const fetchText = async url => (await fetch(url)).text();
const fetchBytes = async url => new Uint8Array(await (await fetch(url)).arrayBuffer());

// Emscripten scripts that define one global; run as a function so nothing leaks.
const runScript = (text, name) => new Function(`${text}\n;return ${name};`)();

const loadSsimulacra2 = async base => {
    const module = await WebAssembly.compile(await fetchBytes(base + 'ssimulacra2.wasm'));
    const imports = {};
    for (const {module: ns, name, kind} of WebAssembly.Module.imports(module)) {
        if (kind !== 'function') throw new Error(`ssimulacra2.wasm: unsupported import ${ns}.${name}`);
        (imports[ns] = imports[ns] || {})[name] = () => {
            throw new Error(`ssimulacra2.wasm called ${ns}.${name}`);
        };
    }
    const {exports} = await WebAssembly.instantiate(module, imports);
    return (a, b, w, h) => {
        const pa = exports.alloc(a.length);
        const pb = exports.alloc(b.length);
        try {
            const heap = new Uint8Array(exports.memory.buffer);
            heap.set(a, pa);
            heap.set(b, pb);
            return exports.score(pa, pb, w, h);
        } finally {
            exports.dealloc(pa, a.length);
            exports.dealloc(pb, b.length);
        }
    };
};

// Basis' threaded encoder (section 358) needs SharedArrayBuffer: the packager page is cross-origin isolated
// (the desktop app sends Document-Isolation-Policy). Its thread workers are made and loaded before encoding
// starts (a worker blocked in encode() can't start new ones), so the pool holds exactly the threads it may use.
const loadThreadedBasis = async (base, threads) => {
    const [js, wasm] = await Promise.all([
        fetchText(base + 'basis_encoder_threads.js'), fetchBytes(base + 'basis_encoder_threads.wasm')
    ]);
    const text = js.replace('pthreadPoolSize=32', `pthreadPoolSize=${threads - 1}`);
    if (text === js) throw new Error('basis_encoder_threads.js: thread pool size not found');
    const basis = await runScript(text, 'BASIS')({
        wasmBinary: wasm, mainScriptUrlOrBlob: new Blob([text], {type: 'text/javascript'})
    });
    basis.pmThreads = threads;
    return basis;
};
const loadBasis = async (base, threads) => {
    if (threads > 1 && self.crossOriginIsolated) {
        try {
            return await loadThreadedBasis(base, threads);
        } catch (e) {
            // eslint-disable-next-line no-console
            console.warn('[gpu-textures] threaded encoder unavailable, using one thread', e);
        }
    }
    const [js, wasm] = await Promise.all([fetchText(base + 'basis_encoder.js'), fetchBytes(base + 'basis_encoder.wasm')]);
    const basis = await runScript(js, 'BASIS')({wasmBinary: wasm});
    basis.pmThreads = 1;
    return basis;
};

/**
 * @param {string} base absolute URL of the gpu-textures folder, ending in /
 * @param {number} threads encoder threads this worker may use (1: the single-threaded encoder)
 * @returns {Promise<{basis: object, metrics: object}>} the started tools
 */
export const loadTools = async (base, threads) => {
    const [basis, visJs, visWasm, ssimulacra2] = await Promise.all([
        loadBasis(base, threads),
        fetchText(base + 'visdif.js'), fetchBytes(base + 'visdif.wasm'),
        loadSsimulacra2(base)
    ]);
    basis.initializeBasis();
    // in a worker made from a blob, location can't be a base for its wasm URL (unused: the bytes are given)
    const vis = await runScript(visJs.replace('location.href', JSON.stringify(base)), 'Module')({wasmBinary: visWasm});
    const butteraugli = (a, b, w, h) => {
        const diff = new vis.VisDiff(new Uint8ClampedArray(a.buffer, a.byteOffset, a.length), w, h);
        try {
            return diff.distance(new Uint8ClampedArray(b.buffer, b.byteOffset, b.length));
        } finally {
            diff.delete();
        }
    };
    return {basis, metrics: {butteraugli, ssimulacra2}};
};

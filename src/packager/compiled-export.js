// Desktop fork (section 404; section 503: every export, not only with "Protect project"): the exported game carries
// its scripts compiled and no blocks, and leaves out the engine's compiler. packager.js compileScripts loads the project in the game's own engine (a hidden frame running the same
// scaffolding script and settings as the game) and asks it for the compiled table (scratch-vm
// src/compiler/compiled-table.js: every hat script and monitor, by target id). applyCompiledTable then empties every
// target's blocks and puts the table into project.json as `pmCompiled`; the game's engine takes its scripts from
// there instead of compiling (section 405: also what extensions read of their blocks while running, so every project
// can go without blocks). Only a project that could not be compiled here (`{error}`) keeps its blocks, and its game
// the compiler (still scrambled and renamed with "Protect project", as before).
// Section 408 (parts 4-6 of Protect project): with it on, the compiled code is obfuscated here, in the packager, with no VM or
// compiler change (the engine runs the obfuscated code unchanged): its string literals move into a lookup table
// decoded once when a script is first evaluated (never per frame), the code is minified and its table keys shortened,
// and decoy variables, broadcasts and dead functions are added. See obfuscate() below.
// Plain functions without imports: the bench (PenguinMod-test\bench\protect-study.mjs --table) runs this file too, so
// it stays import-free and uses only plain JS (no Buffer / atob / btoa).

// Every target gets an id of its own (the table is keyed by it); projects saved by the editor already have one.
export const ensureTargetIds = (projectData) => {
  const targets = projectData.targets || [];
  const taken = new Set(targets.map((target) => target.id).filter((id) => typeof id === 'string' && id));
  const used = new Set();
  let n = 0;
  for (const target of targets) {
    if (typeof target.id !== 'string' || !target.id || used.has(target.id)) {
      let id;
      do {
        id = `pmTarget${n++}`;
      } while (taken.has(id));
      taken.add(id);
      target.id = id;
    }
    used.add(target.id);
  }
};

// Section 406 part 3: shuffle the order the table is written in. The engine looks a target's entry up by id and a
// script up by its key, so the order of these maps is never read; writing them in a random order only hides which
// scripts belong together. The `hats` and `sources` arrays are left in place (their order can carry behaviour).
const shuffleKeys = (object) => {
  const keys = Object.keys(object);
  for (let i = keys.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [keys[i], keys[j]] = [keys[j], keys[i]];
  }
  const out = {};
  for (const key of keys) out[key] = object[key];
  return out;
};
const shuffleTable = (table) => {
  for (const id of Object.keys(table.targets)) {
    table.targets[id].codes = shuffleKeys(table.targets[id].codes);
  }
  if (table.monitors) table.monitors = shuffleKeys(table.monitors);
  table.targets = shuffleKeys(table.targets);
};

// ---------------------------------------------------------------------------------------------------------------
// Section 408: obfuscate the compiled code (protected export only). Three parts.

const randHex = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes; i++) s += (Math.floor(Math.random() * 256) + 256).toString(16).slice(1);
  return s;
};
const WS = /\s/;
// Index of the next non-whitespace character at or after i.
const nextSig = (s, i) => {
  while (i < s.length && WS.test(s[i])) i++;
  return i;
};
// Characters after which a `/` begins a regular expression (not a division). A machine-written compiled script has
// no regex today, but extensions can register compiler code that does, so the scanner recognises them to be safe.
const REGEX_PREV = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '^', '~']);

// The value a double- or single-quoted literal stands for, or undefined if it cannot be read (then it is left inline).
const literalValue = (literal, quote) => {
  try {
    if (quote === '"') return JSON.parse(literal);
    return JSON.parse('"' + literal.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') + '"');
  } catch (e) {
    return undefined;
  }
};

// Part 5: cut the `console.log("<the whole script>")` that the compiler writes into every script's catch block. It is
// a plaintext copy of the script's own source — the single biggest readable-string leak — and runs only on an error,
// so removing it changes nothing a running game can observe.
const stripSelfLog = (src) => {
  const anchor = 'pmRetired) return;';
  const a = src.indexOf(anchor);
  if (a === -1) return src;
  let p = nextSig(src, a + anchor.length);
  if (!src.startsWith('console.log(', p)) return src;
  let q = nextSig(src, p + 'console.log('.length);
  const quote = src[q];
  if (quote !== '"' && quote !== "'") return src;
  let j = q + 1;
  while (j < src.length) {
    const d = src[j];
    if (d === '\\') { j += 2; continue; }
    if (d === quote) break;
    j++;
  }
  let r = nextSig(src, j + 1);
  if (src[r] !== ')') return src;
  r = nextSig(src, r + 1);
  if (src[r] !== ';') return src;
  r++;
  if (src[r] === '\n') r++;
  return src.slice(0, p) + src.slice(r);
};

// Part 4 + 5: rewrite one factory source. Every string literal becomes an index into a lookup array `_o` that is
// decoded once, at eval time, by an IIFE wrapped around the factory — so the decode never runs per frame; only the
// array index does. Comments are dropped, whitespace collapses to single spaces, and the self-log line is cut.
// The encoding is a per-export rolling XOR: enough to defeat a casual reader of the (already whole-blob-encrypted,
// section 407) compiled table, cheap to undo in one pass.
const obfuscateSource = (src, key) => {
  src = stripSelfLog(src);
  let out = '';
  const pool = new Map();
  const enc = [];
  const encode = (value) => {
    let idx = pool.get(value);
    if (idx !== undefined) return idx;
    idx = enc.length;
    let e = '';
    for (let k = 0; k < value.length; k++) e += String.fromCharCode(value.charCodeAt(k) ^ key ^ (k & 255));
    enc.push(JSON.stringify(e));
    pool.set(value, idx);
    return idx;
  };
  const n = src.length;
  let i = 0;
  let prevSig = '';
  while (i < n) {
    const c = src[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n) {
        const d = src[j];
        if (d === '\\') { j += 2; continue; }
        if (d === c) break;
        j++;
      }
      const literal = src.slice(i, j + 1);
      const value = literalValue(literal, c);
      if (value === undefined) { out += literal; i = j + 1; prevSig = c; continue; }
      // {"k": ...} or ,"k": ... — an object-literal key needs a computed key [_o[idx]]; a ternary consequent
      // (? "x" :) keeps the plain expression form.
      const after = nextSig(src, j + 1);
      const isKey = (prevSig === '{' || prevSig === ',') && src[after] === ':';
      const idx = encode(value);
      out += isKey ? `[_o[${idx}]]` : `_o[${idx}]`;
      i = j + 1;
      prevSig = ']';
      continue;
    }
    if (c === '`') {
      let j = i + 1;
      let depth = 0;
      while (j < n) {
        const d = src[j];
        if (d === '\\') { j += 2; continue; }
        if (d === '`' && depth === 0) break;
        if (d === '$' && src[j + 1] === '{') { depth++; j += 2; continue; }
        if (d === '}' && depth > 0) depth--;
        j++;
      }
      out += src.slice(i, j + 1); i = j + 1; prevSig = '`'; continue;
    }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === '/' && REGEX_PREV.has(prevSig)) {
      let j = i + 1;
      let cls = false;
      while (j < n) {
        const d = src[j];
        if (d === '\\') { j += 2; continue; }
        if (d === '[') cls = true;
        else if (d === ']') cls = false;
        else if (d === '/' && !cls) break;
        j++;
      }
      j++;
      while (j < n && /[a-z]/i.test(src[j])) j++;
      out += src.slice(i, j); i = j; prevSig = '/'; continue;
    }
    if (WS.test(c)) {
      let j = i;
      while (j < n && WS.test(src[j])) j++;
      out += ' '; i = j; continue;
    }
    out += c; prevSig = c; i++;
  }
  return `(function(){function _D(s){var r="",m=s.length,i=0;for(;i<m;i++)r+=String.fromCharCode(s.charCodeAt(i)^${key}^(i&255));return r;}var _o=[${enc.join(',')}].map(_D);return(${out});})()`;
};

// Part 5: shorten the table's block-id keys and hat labels. Block ids key the `codes` map, label the `hats` and sit
// in `links`. Some are read while the game runs (the ids a RUNTIME_READS block passes to the compatibility layer are
// the keys of `links`, and the message of a "when I receive (reporter)" hat); those are left as they are. Every other
// block id is remapped to a short token across `codes` keys, `hats[].id`, the values inside `links` (the next block
// and input ids) and the id part of the `\u0000click` / `\u0000value` keys — a self-consistent rename, since the game
// looks these up only against each other. Target ids (the table is keyed by them) and monitor ids (keyed by the
// project's monitors) are never touched.
const shortenKeys = (table) => {
  const frozen = new Set();
  for (const id of Object.keys(table.targets)) {
    const entry = table.targets[id];
    for (const key of Object.keys(entry.links || {})) frozen.add(key);
    for (const hat of entry.hats || []) if (hat.msg && hat.msg.reporter) frozen.add(hat.msg.reporter);
  }
  // one map for the whole table (ids are globally unique in a project)
  const map = new Map();
  let n = 0;
  const shortOf = (id) => {
    if (frozen.has(id)) return id;
    let s = map.get(id);
    if (s === undefined) { s = 'k' + (n++).toString(36); map.set(id, s); }
    return s;
  };
  // the id part of a `${id}\u0000value` / `${id}\u0000click` key
  const shortKey = (key) => {
    const z = key.indexOf('\u0000');
    return z === -1 ? shortOf(key) : shortOf(key.slice(0, z)) + key.slice(z);
  };
  for (const id of Object.keys(table.targets)) {
    const entry = table.targets[id];
    const codes = {};
    for (const key of Object.keys(entry.codes)) codes[shortKey(key)] = entry.codes[key];
    entry.codes = codes;
    for (const hat of entry.hats || []) hat.id = shortOf(hat.id);
    const links = {};
    for (const key of Object.keys(entry.links || {})) {
      const [next, inputs] = entry.links[key];
      const ins = {};
      for (const name of Object.keys(inputs || {})) ins[name] = inputs[name] == null ? inputs[name] : shortOf(inputs[name]);
      links[key] = [next == null ? next : shortOf(next), ins];
    }
    entry.links = links;
  }
};

// Part 6: add decoy noise to the protected export — unused variables, unreferenced broadcasts and dead compiled
// functions, so a reader cannot tell real content from filler. None of it is ever referenced or run, so it changes
// nothing. Decoy variables are marked (id prefix `pmDecoy`) only so the equality test can leave them out; broadcasts
// are stored as broadcast-message variables, which the test already ignores.
const DECOY_WORDS = ['state', 'index', 'value', 'buffer', 'offset', 'result', 'config', 'handler', 'counter', 'cache'];
const decoyName = () => DECOY_WORDS[Math.floor(Math.random() * DECOY_WORDS.length)] + randHex(2);
const decoySource = (key) => {
  const v = 'pmDecoy' + randHex(6);
  const id = 'b' + randHex(5);
  const src = `(function factory${randHex(2)}(thread) { let __target = thread.target; let target = __target; const runtime = __target.runtime; const stage = runtime.getTargetForStage();\n` +
    `const b0 = target.variables[${JSON.stringify(v)}];\n` +
    `return function* gen${randHex(2)} () {\nlet target = __target;\nif (thread.spoofing) {\ntarget = thread.spoofTarget;\n};\n` +
    `try {\nb0.value = ((b0.value) + 1);\nyield;\n} catch (err) {if (err === globalState.pmRetired) return;\n` +
    `console.error(err);runtime.emit("BLOCK_STACK_ERROR", {id:${JSON.stringify(id)},value:String(err),block:thread.stack[0],clone:!thread.target.isOriginal});\n}\nretire();\n}; })`;
  return obfuscateSource(src, key);
};
const addDecoys = (projectData, table, key) => {
  const targets = projectData.targets || [];
  if (!targets.length) return;
  const stage = targets.find((t) => t.isStage) || targets[0];
  // a few unused variables on random sprites
  for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
    const t = targets[Math.floor(Math.random() * targets.length)];
    t.variables = t.variables || {};
    t.variables['pmDecoy' + randHex(7)] = [decoyName(), Math.random() < 0.5 ? Math.floor(Math.random() * 1000) : decoyName()];
  }
  // a couple of unreferenced broadcasts (broadcast-message variables live on the stage in a PenguinMod project)
  stage.broadcasts = stage.broadcasts || {};
  for (let i = 0; i < 1 + Math.floor(Math.random() * 2); i++) {
    stage.broadcasts['pmDecoy' + randHex(7)] = 'message' + randHex(2);
  }
  // dead compiled functions: extra sources with code entries no hat, link or monitor ever points to, so the engine
  // never evaluates them. They are real-looking obfuscated factories.
  const ids = Object.keys(table.targets);
  if (!ids.length || !table.sources) return;
  for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
    const entry = table.targets[ids[Math.floor(Math.random() * ids.length)]];
    const start = table.sources.length;
    table.sources.push(decoySource(key));
    entry.codes['b' + randHex(6)] = {start, procs: [], yields: true, hat: false};
  }
};

// The whole obfuscation pass, in order: decoys first (so the dead code is remapped and encoded with the rest),
// then shorten keys, then encode the string literals of every source, then shuffle the map order (section 406).
const obfuscate = (projectData, table) => {
  const key = 1 + Math.floor(Math.random() * 255);
  addDecoys(projectData, table, key);
  shortenKeys(table);
  if (table.sources) table.sources = table.sources.map((src) => obfuscateSource(src, key));
  shuffleTable(table);
};

// ---------------------------------------------------------------------------------------------------------------

// Puts the compiled table into the project and removes its blocks (protect: also obfuscates the code). Returns what was
// done, for the report.
export const applyCompiledTable = (projectData, table, protect) => {
  if (!table || table.v !== 1) {
    return {compiled: false, kept: [table && table.error ? table.error : 'not compiled']};
  }
  // section 503: the game has no compiler to fall back on, so every sprite's scripts must be here
  const missing = (projectData.targets || []).filter((target) => !table.targets[target.id]);
  if (missing.length) {
    return {compiled: false, kept: missing.map((target) => `no compiled scripts for ${target.name}`)};
  }
  let scripts = 0;
  let failed = 0;
  for (const id of Object.keys(table.targets)) {
    for (const code of Object.values(table.targets[id].codes)) {
      scripts++;
      if (code.failed) failed++;
    }
  }
  if (protect) obfuscate(projectData, table);
  else table.sources = table.sources.map(stripSelfLog);
  for (const target of projectData.targets || []) {
    // a script's "tw stuck" comment is in its compiled code now; the project's settings stay (minify/sb3.js)
    for (const block of Object.values(target.blocks || {})) {
      if (block.comment && target.comments) delete target.comments[block.comment];
    }
    target.blocks = {};
  }
  projectData.pmCompiled = table;
  return {compiled: true, scripts, failed};
};

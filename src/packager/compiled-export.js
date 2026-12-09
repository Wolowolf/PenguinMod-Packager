// Desktop fork (section 404): with "Protect project" on, the exported game carries its scripts compiled and no
// blocks. packager.js compileScripts loads the project in the game's own engine (a hidden frame running the same
// scaffolding script and settings as the game) and asks it for the compiled table (scratch-vm
// src/compiler/compiled-table.js: every hat script and monitor, by target id). applyCompiledTable then empties every
// target's blocks and puts the table into project.json as `pmCompiled`; the game's engine takes its scripts from
// there instead of compiling (section 405: also what extensions read of their blocks while running, so every project
// can go without blocks). Only a project that could not be compiled here (`{error}`) keeps its blocks (still scrambled
// and renamed, as before).
// Plain functions without imports: the bench (PenguinMod-test\bench\protect-study.mjs --table) runs this file too.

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

// Puts the compiled table into the project and removes its blocks. Returns what was done, for the report.
export const applyCompiledTable = (projectData, table) => {
  if (!table || table.v !== 1) {
    return {compiled: false, kept: [table && table.error ? table.error : 'not compiled']};
  }
  let scripts = 0;
  let failed = 0;
  for (const id of Object.keys(table.targets)) {
    for (const code of Object.values(table.targets[id].codes)) {
      scripts++;
      if (code.failed) failed++;
    }
  }
  shuffleTable(table);
  for (const target of projectData.targets || []) {
    target.blocks = {};
    // a comment kept by the minifier (project settings, gamepad) no longer has a block to sit on
    for (const comment of Object.values(target.comments || {})) {
      if (comment && comment.blockId) comment.blockId = null;
    }
  }
  projectData.pmCompiled = table;
  return {compiled: true, scripts, failed};
};

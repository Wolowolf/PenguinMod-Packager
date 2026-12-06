// Desktop fork (section 400): with "Protect project" on, the exported game's custom block names (proccodes),
// argument names and variable / list names become short meaningless names. Every runtime lookup by one of these
// names reads a name that is stored in the project (a block's mutation or field, My Blocks Plus's saved data), so
// each name is changed by one map, the same everywhere in the project, and every lookup still finds its match:
// - custom blocks: mutation.proccode of prototypes and calls, My Blocks Plus's data (kept by proccode);
// - arguments: the prototypes' argumentnames, argument reporters, My Blocks Plus's "set [PARAM]" / "current value
//   of [PARAM]" menus;
// - variables and lists: their names, variable fields, variable and list reporters stored as [12|13, name, id],
//   the "of" and "set [PROPERTY] of" menus (they look a variable up by name in the sprite chosen while running).
// Names left alone: what players can see (variables and lists with a monitor, or shown / hidden by a block), cloud
// variables (a cloud server and saved cloud data know them by name), names the engine reads as built-in
// ("tw:debugger;", the "is compiled?" style booleans, the "of" block's own properties), and every variable and list
// of a project with a block that finds variables by a name made while running (VARIABLE_NAME_BLOCKS).
// Two variables or lists that share a name are given the same new name, so the engine's "look up by name when the
// id is not in this sprite" (target.js lookupOrCreateVariable, irgen.js _descendVariable; used by global custom
// blocks run in another sprite and by the "of" block) still finds the same one. A custom block's full proccode
// keeps its argument marks (%n %s %b) in order, because the engine parses them to pair inputs with arguments and My
// Blocks Plus keys its saved data by the full proccode (Session 417, verified: a mismatch there breaks the block).
// Plain functions without imports: the bench (PenguinMod-test\bench\protect-rename-check.mjs) runs this file too.

// Blocks whose extension finds variables or lists by a name it is given or returns their names (looked up in the
// VM's src/extensions, Session 417). Matched against the start of a block's opcode.
const VARIABLE_NAME_BLOCKS = [
  'SPadvControl_', // Extra Controls
  'lmsclonesplus_', // Clones+
  'DICandSPmonitorsPlus_', // Variables Expanded
  'penP_', // Pen+
  'xeltallivSimple3D_', // Simple 3D
  'ObscurasMIDITools_loadMidiFromList',
  'pmEventsExpansion_focusedTarget' // answers the variables' names as JSON
];
// What "of" and "set [PROPERTY] of" read before a variable of that name (scratch3_sensing.js)
const OF_PROPERTIES = new Set(['background #', 'backdrop #', 'backdrop name', 'volume', 'x position', 'y position',
  'direction', 'costume #', 'costume name', 'layer', 'size', 'costume', 'backdrop']);
const KEPT_PROCCODES = new Set(['tw:debugger;']);
// argument_reporter_boolean outside its custom block (irgen.js, scratch3_procedures.js), compared in lower case
const KEPT_ARGUMENTS = new Set(['is compiled?', 'is turbowarp?', 'is penguinmod?', 'is penguinmod or turbowarp?']);
const SHOW_HIDE = new Set(['data_showvariable', 'data_hidevariable', 'data_showlist', 'data_hidelist']);
const MBP_PARAM_BLOCKS = new Set(['SPmbpCST_setParam', 'SPmbpCST_currentValue']);
const OF_BLOCKS = new Set(['sensing_of', 'sensing_set_of']);

const parseNames = (value) => {
  if (Array.isArray(value)) return value;
  try {
    const names = JSON.parse(value);
    return Array.isArray(names) ? names : null;
  } catch (e) {
    return null;
  }
};

// One new name per old name, in the order the names are first met; new names avoid every name in `taken`
const makeNamer = (prefix, taken) => {
  const map = new Map();
  let next = 0;
  return {
    map,
    add (name) {
      if (map.has(name)) return;
      let candidate;
      do candidate = prefix + (next++).toString(36);
      while (taken.has(candidate));
      map.set(name, candidate);
    }
  };
};

// Every block object of a target (top-level reporters stored as arrays are not objects)
const eachBlock = (projectData, callback) => {
  for (const target of projectData.targets) {
    for (const block of Object.values(target.blocks || {})) {
      if (block && !Array.isArray(block)) callback(block, target);
    }
  }
};

// My Blocks Plus's saved data: {SPmbpCST: {<target id>: {<proccode>: {...}}, imgStorage}} for the project,
// {<proccode>: {...}} for a target (TurboWarp's form)
const renameMbpKeys = (procs, procMap) => {
  if (!procs || typeof procs !== 'object') return;
  for (const name of Object.keys(procs)) {
    const newName = procMap.get(name);
    if (newName === undefined) continue;
    procs[newName] = procs[name];
    delete procs[name];
  }
};
const renameMbpStorage = (projectData, procMap) => {
  for (const holder of [projectData.extensionData, projectData.extensionStorage]) {
    const all = holder && holder.SPmbpCST && holder.SPmbpCST.SPmbpCST;
    if (!all || typeof all !== 'object') continue;
    for (const [targetId, procs] of Object.entries(all)) {
      if (targetId !== 'imgStorage') renameMbpKeys(procs, procMap);
    }
  }
  for (const target of projectData.targets) {
    for (const holder of [target.extensionData, target.extensionStorage]) {
      if (holder && holder.SPmbpCST) renameMbpKeys(holder.SPmbpCST, procMap);
    }
  }
};

const renameProcedures = (projectData) => {
  const proccodes = new Set();
  const argumentNames = new Set();
  eachBlock(projectData, (block) => {
    const mutation = block.mutation;
    if (!mutation || typeof mutation.proccode !== 'string') return;
    if (block.opcode === 'procedures_prototype') proccodes.add(mutation.proccode);
    for (const name of parseNames(mutation.argumentnames) || []) argumentNames.add(String(name));
  });
  const procs = makeNamer('p', proccodes);
  for (const proccode of proccodes) {
    if (!KEPT_PROCCODES.has(proccode)) procs.add(proccode);
  }
  // old full proccode -> new full proccode: the base name plus the argument marks (%n %s %b) in their old order and
  // places, kept because the engine reads them (getProcedureParamNamesIdsAndDefaults) and My Blocks Plus keys its
  // saved data by the full proccode. Used for the prototypes, every call and the saved data, so all three agree.
  const fullProcMap = new Map();
  for (const [oldProccode, base] of procs.map) {
    // a %n / %s / %b not escaped by a backslash (the lookbehind also catches two marks in a row, e.g. %n%s)
    const marks = oldProccode.match(/(?<!\\)%[a-zA-Z]/g) || [];
    fullProcMap.set(oldProccode, [base, ...marks].join(' '));
  }
  // My Blocks Plus's PARAM is a menu; a reporter dropped on it would give a name made while running
  let argumentsSafe = true;
  eachBlock(projectData, (block, target) => {
    if (!MBP_PARAM_BLOCKS.has(block.opcode) || !block.inputs || !block.inputs.PARAM) return;
    const input = block.inputs.PARAM;
    const inner = typeof input[1] === 'string' ? target.blocks[input[1]] : null;
    if (!inner || Array.isArray(inner) || !inner.shadow || input[0] === 3) argumentsSafe = false;
  });
  const args = makeNamer('a', argumentNames);
  if (argumentsSafe) {
    for (const name of argumentNames) {
      if (!KEPT_ARGUMENTS.has(name.toLowerCase())) args.add(name);
    }
  }
  const renameArgument = (field) => {
    if (!Array.isArray(field)) return;
    const newName = args.map.get(String(field[0]));
    if (newName !== undefined) field[0] = newName;
  };

  eachBlock(projectData, (block, target) => {
    const mutation = block.mutation;
    if (mutation && typeof mutation.proccode === 'string') {
      const proccode = fullProcMap.get(mutation.proccode);
      if (proccode !== undefined) mutation.proccode = proccode;
      const names = parseNames(mutation.argumentnames);
      if (names) {
        const renamed = names.map((name) => {
          const newName = args.map.get(String(name));
          return newName === undefined ? name : newName;
        });
        mutation.argumentnames = Array.isArray(mutation.argumentnames) ? renamed : JSON.stringify(renamed);
      }
    }
    if (block.opcode.startsWith('argument_reporter_') || block.opcode.startsWith('argument_editor_')) {
      renameArgument(block.fields && block.fields.VALUE);
    }
    if (MBP_PARAM_BLOCKS.has(block.opcode)) {
      renameArgument(block.fields && block.fields.PARAM);
      const input = block.inputs && block.inputs.PARAM;
      const menu = input && typeof input[1] === 'string' ? target.blocks[input[1]] : null;
      if (menu && !Array.isArray(menu) && menu.fields) Object.values(menu.fields).forEach(renameArgument);
    }
  });
  renameMbpStorage(projectData, fullProcMap);
  return {procedures: procs.map.size, arguments: args.map.size, argumentsSafe};
};

const renameVariables = (projectData) => {
  const unsafeBlock = (() => {
    let found = null;
    eachBlock(projectData, (block) => {
      if (!found && VARIABLE_NAME_BLOCKS.some((start) => block.opcode.startsWith(start))) found = block.opcode;
    });
    return found;
  })();
  if (unsafeBlock) return {variables: 0, skippedFor: unsafeBlock};

  const ids = new Set();
  const names = [];
  const taken = new Set();
  for (const target of projectData.targets) {
    for (const [id, variable] of Object.entries(target.variables || {})) {
      ids.add(id);
      names.push({name: String(variable[0]), cloud: variable[2] === true});
    }
    for (const [id, list] of Object.entries(target.lists || {})) {
      ids.add(id);
      names.push({name: String(list[0]), cloud: false});
    }
    for (const name of Object.values(target.broadcasts || {})) taken.add(String(name));
  }
  for (const {name} of names) taken.add(name);

  // names players can see or the engine reads as something else
  const kept = new Set(OF_PROPERTIES);
  for (const {name, cloud} of names) {
    if (cloud || name.startsWith('☁')) kept.add(name);
  }
  for (const monitor of projectData.monitors || []) {
    const params = monitor.params || {};
    if (params.VARIABLE !== undefined) kept.add(String(params.VARIABLE));
    if (params.LIST !== undefined) kept.add(String(params.LIST));
  }
  eachBlock(projectData, (block) => {
    if (!SHOW_HIDE.has(block.opcode) || !block.fields) return;
    for (const field of Object.values(block.fields)) {
      if (Array.isArray(field)) kept.add(String(field[0]));
    }
  });

  const vars = makeNamer('v', taken);
  for (const {name} of names) {
    if (!kept.has(name)) vars.add(name);
  }
  const rename = (holder, index) => {
    const newName = vars.map.get(String(holder[index]));
    if (newName !== undefined) holder[index] = newName;
  };
  // [12, name, id] variable, [13, name, id] list: an input's value or a top-level reporter
  const renamePrimitive = (value) => {
    if (Array.isArray(value) && (value[0] === 12 || value[0] === 13) && ids.has(value[2])) rename(value, 1);
  };

  for (const target of projectData.targets) {
    for (const variable of Object.values(target.variables || {})) rename(variable, 0);
    for (const list of Object.values(target.lists || {})) rename(list, 0);
    for (const block of Object.values(target.blocks || {})) {
      if (Array.isArray(block)) {
        renamePrimitive(block);
        continue;
      }
      if (!block) continue;
      for (const [fieldName, field] of Object.entries(block.fields || {})) {
        if (!Array.isArray(field)) continue;
        // a variable field holds [name, id]
        if (field[1] !== null && field[1] !== undefined && ids.has(field[1])) rename(field, 0);
        else if (fieldName === 'PROPERTY' && OF_BLOCKS.has(block.opcode)) rename(field, 0);
      }
      for (const input of Object.values(block.inputs || {})) {
        if (!Array.isArray(input)) continue;
        for (let i = 1; i < input.length; i++) renamePrimitive(input[i]);
      }
    }
  }
  return {variables: vars.map.size, kept: kept.size - OF_PROPERTIES.size};
};

// Changes projectData (a parsed project.json) in place; answers what was renamed
const renameNames = (projectData) => {
  if (!projectData || !Array.isArray(projectData.targets)) return null;
  return Object.assign(renameProcedures(projectData), renameVariables(projectData));
};

export default renameNames;

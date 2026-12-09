// Desktop fork: with "Protect project" on, the exported game's name-based identifiers are replaced by meaningless
// tokens that look like ordinary code (section 406 reworks section 400). ONE shared pool hands out every new name,
// so there is no type logic and no prefix that tells a reverse-engineer what an identifier is; every token is
// globally unique, so names the runtime still resolves by string (costumes, sounds, broadcasts) never collide. It
// also strips all comments. Renamed from one pool:
// - variables and lists (their names, variable fields, [12|13] reporters, the "of" PROPERTY menu);
// - custom block proccodes and argument names (prototypes, calls, argument reporters, My Blocks Plus data);
// - broadcast messages (target.broadcasts, event_whenbroadcastreceived, event_broadcast(_menu), [11] primitives);
// - costumes and backdrops (costume .name; looks_costume own-target menu; looks_backdrops stage menu);
// - sounds (sound .name; sound_sounds_menu own-target menu).
// Every runtime lookup by one of these names reads a name stored in the project, so each name is changed by the same
// map everywhere and every lookup still finds its match. Two variables or lists that share a name get the same new
// name, so the engine's by-name fallback (target.js lookupOrCreateVariable, irgen.js _descendVariable) still finds
// the same one. A custom block's full proccode keeps its argument marks (%n %s %b) in order (Session 417).
// Equality-safe (section 406 decision): a whole category is left alone when the project could surface one of its
// names as a value, build one at run time, OR hold one in a slot this file does not rewrite (an extension block that
// takes the name as a plain input; see referencedOutside) -- so a running game is never changed. References are
// rewritten at KNOWN slots only, never by matching a value (a costume named "90" must not be taken for a number).
// Sprite / target names are NOT renamed: PenguinMod passes a sprite to motion / looks / extension blocks as an
// inline string input that cannot be told apart from a literal, so renaming could not be made equality-safe.
// Costume / sound order is NOT shuffled either (it is positional: costume number, next costume); the only order the
// protection shuffles is the compiled table's lookup maps (compiled-export.js), which the engine never reads in order.
// Plain functions without imports: the bench (PenguinMod-test\bench\protect-*) imports this file.

// --- variables and lists (section 400, now fed from the shared pool) -------------------------------------------
// Blocks whose extension finds variables or lists by a name it is given or returns their names (Session 417); also
// sensing_getspritewithattrib, which looks a variable up by the name it is given and returns every variable's name.
const VARIABLE_NAME_BLOCKS = [
  'SPadvControl_', // Extra Controls
  'lmsclonesplus_', // Clones+
  'DICandSPmonitorsPlus_', // Variables Expanded
  'penP_', // Pen+
  'xeltallivSimple3D_', // Simple 3D
  'ObscurasMIDITools_loadMidiFromList',
  'pmEventsExpansion_focusedTarget', // answers the variables' names as JSON
  'sensing_getspritewithattrib' // looks up by a given variable name and returns variable names as JSON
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

// --- the slots that hold a name of a category, and the blocks that surface one as a value -----------------------
const COSTUME_FIELDS = new Set(['looks_costume.COSTUME', 'looks_backdrops.BACKDROP']);
const COSTUME_DYNAMIC = {looks_switchcostumeto: 'COSTUME', looks_switchbackdropto: 'BACKDROP', looks_switchbackdroptoandwait: 'BACKDROP'};
// A game that reads a costume / backdrop name as a value: leave every costume alone.
const COSTUME_SURFACES = (block) => (
  ((block.opcode === 'looks_costumenumbername' || block.opcode === 'looks_backdropnumbername') &&
    block.fields && Array.isArray(block.fields.NUMBER_NAME) && String(block.fields.NUMBER_NAME[0]) === 'name') ||
  (OF_BLOCKS.has(block.opcode) && block.fields && Array.isArray(block.fields.PROPERTY) &&
    (String(block.fields.PROPERTY[0]) === 'costume name' || String(block.fields.PROPERTY[0]) === 'backdrop name')) ||
  block.opcode === 'pmEventsExpansion_whenCostumeChanged' // hat gives the new costume's name
);
const SOUND_FIELDS = new Set(['sound_sounds_menu.SOUND_MENU']);
const SOUND_DYNAMIC = {sound_play: 'SOUND_MENU', sound_playuntildone: 'SOUND_MENU'};
const BROADCAST_FIELDS = new Set(['event_whenbroadcastreceived.BROADCAST_OPTION', 'event_broadcast_menu.BROADCAST_OPTION']);

const parseNames = (value) => {
  if (Array.isArray(value)) return value;
  try {
    const names = JSON.parse(value);
    return Array.isArray(names) ? names : null;
  } catch (e) {
    return null;
  }
};

// Every block object of a target (top-level reporters stored as arrays are not objects)
const eachBlock = (projectData, callback) => {
  for (const target of projectData.targets) {
    for (const block of Object.values(target.blocks || {})) {
      if (block && !Array.isArray(block)) callback(block, target);
    }
  }
};

// An input that a reporter drives (not a plain shadow): the value is built at run time.
const inputIsDynamic = (input) => Array.isArray(input) && (input[0] === 2 || input[0] === 3);

// The first place a name of `names` sits that this file does NOT rewrite, or null. allowedFields is a set of
// "opcode.FIELD"; the [11] broadcast primitive is a rename slot only when allowPrimitive is set. A plain [10] string
// input is never a slot we rewrite, so a category whose name turns up there (an extension block that takes it as an
// input, e.g. pmEventsExpansion_whenMsgReceived MSG) is left alone, and so is one that shares a value with a literal.
const referencedOutside = (projectData, names, allowedFields, allowPrimitive) => {
  let found = null;
  eachBlock(projectData, (block) => {
    if (found) return;
    for (const [fieldName, field] of Object.entries(block.fields || {})) {
      if (Array.isArray(field) && names.has(String(field[0])) && !allowedFields.has(block.opcode + '.' + fieldName)) {
        found = block.opcode + '.' + fieldName;
      }
    }
    for (const input of Object.values(block.inputs || {})) {
      if (found || !Array.isArray(input)) continue;
      const walk = (x) => {
        if (found || !Array.isArray(x)) return;
        if (x[0] === 10 && names.has(String(x[1]))) found = block.opcode + ' [10]';
        else if (x[0] === 11 && !allowPrimitive && names.has(String(x[1]))) found = block.opcode + ' [11]';
        for (const y of x) walk(y);
      };
      walk(input);
    }
  });
  return found;
};

// ---------------------------------------------------------------------------------------------------------------
// The shared pool: tokens that look like ordinary code, then minified-style names, each one globally unique and not
// equal to any name already in the project. The same key always gives the same token (so a name is renamed the same
// way everywhere); different keys always give different tokens (so nothing the runtime resolves by name collides).
const TOKEN_WORDS = ['length', 'return', 'this', 'ctx', 'tmp', 'self', 'null', 'len', 'val', 'obj', 'arr', 'idx',
  'ret', 'buf', 'ptr', 'env', 'key', 'map', 'set', 'out', 'acc', 'cur', 'res', 'num', 'str', 'raw', 'arg', 'ref',
  'src', 'dst', 'min', 'max', 'sum', 'pos', 'dir', 'top', 'end', 'row', 'col', 'tag', 'mod', 'lib', 'app', 'cfg',
  'log', 'err', 'msg', 'opt', 'fmt', 'hex', 'vec', 'mat', 'pad', 'off', 'node', 'data', 'temp', 'name', 'item',
  'list', 'type', 'size', 'next', 'prev', 'head', 'tail', 'base', 'func', 'proc', 'task', 'flag', 'mask', 'byte',
  'word', 'line', 'char', 'text', 'init', 'main', 'util', 'core', 'view', 'cell', 'slot', 'hash', 'seed', 'rand',
  'i', 'j', 'k', 'n', 't', 'e', 'r', 's', 'a', 'b', 'c', 'd', 'x', 'y', 'z', 'fn'];

const makePool = (taken) => {
  const used = new Set(taken);
  const byKey = new Map();
  let wi = 0, hi = 0;
  const fresh = () => {
    let candidate;
    do {
      if (wi < TOKEN_WORDS.length) candidate = TOKEN_WORDS[wi++];
      else candidate = '_0x' + (hi++).toString(16).padStart(4, '0');
    } while (used.has(candidate));
    used.add(candidate);
    return candidate;
  };
  return {
    get (key) {
      if (!byKey.has(key)) byKey.set(key, fresh());
      return byKey.get(key);
    },
    size: () => byKey.size
  };
};

// Collect every name already in the project, so no token ever equals one that stays readable or that the runtime
// resolves by string.
const collectTaken = (projectData) => {
  const taken = new Set();
  const add = (v) => { if (v !== undefined && v !== null) taken.add(String(v)); };
  for (const target of projectData.targets) {
    add(target.name);
    for (const variable of Object.values(target.variables || {})) add(variable[0]);
    for (const list of Object.values(target.lists || {})) add(list[0]);
    for (const name of Object.values(target.broadcasts || {})) add(name);
    for (const costume of target.costumes || []) add(costume.name);
    for (const sound of target.sounds || []) add(sound.name);
    for (const block of Object.values(target.blocks || {})) {
      if (!block || Array.isArray(block) || !block.mutation) continue;
      if (typeof block.mutation.proccode === 'string') add(block.mutation.proccode);
      for (const n of parseNames(block.mutation.argumentnames) || []) add(n);
    }
  }
  return taken;
};

// ---------------------------------------------------------------------------------------------------------------
// My Blocks Plus's saved data, keyed by full proccode (section 417)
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

const renameProcedures = (projectData, pool) => {
  const proccodes = new Set();
  const argumentNames = new Set();
  eachBlock(projectData, (block) => {
    const mutation = block.mutation;
    if (!mutation || typeof mutation.proccode !== 'string') return;
    if (block.opcode === 'procedures_prototype') proccodes.add(mutation.proccode);
    for (const name of parseNames(mutation.argumentnames) || []) argumentNames.add(String(name));
  });
  const procMap = new Map(); // old full proccode -> new base token
  for (const proccode of proccodes) {
    if (!KEPT_PROCCODES.has(proccode)) procMap.set(proccode, pool.get('proc:' + proccode));
  }
  // old full proccode -> new full proccode: the base token plus the argument marks (%n %s %b) in their old order
  const fullProcMap = new Map();
  for (const [oldProccode, base] of procMap) {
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
  const argMap = new Map();
  if (argumentsSafe) {
    for (const name of argumentNames) {
      if (!KEPT_ARGUMENTS.has(name.toLowerCase())) argMap.set(name, pool.get('arg:' + name));
    }
  }
  const renameArgument = (field) => {
    if (!Array.isArray(field)) return;
    const newName = argMap.get(String(field[0]));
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
          const newName = argMap.get(String(name));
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
  return {procedures: procMap.size, arguments: argMap.size, argumentsSafe};
};

const renameVariables = (projectData, pool) => {
  const unsafeBlock = (() => {
    let found = null;
    eachBlock(projectData, (block) => {
      if (!found && VARIABLE_NAME_BLOCKS.some((start) => block.opcode.startsWith(start))) found = block.opcode;
    });
    return found;
  })();
  if (unsafeBlock) return {variables: 0, variablesSkippedFor: unsafeBlock};

  const ids = new Set();
  const names = [];
  for (const target of projectData.targets) {
    for (const [id, variable] of Object.entries(target.variables || {})) {
      ids.add(id);
      names.push({name: String(variable[0]), cloud: variable[2] === true});
    }
    for (const [id, list] of Object.entries(target.lists || {})) {
      ids.add(id);
      names.push({name: String(list[0]), cloud: false});
    }
  }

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

  const varMap = new Map();
  for (const {name} of names) {
    if (!kept.has(name) && !varMap.has(name)) varMap.set(name, pool.get('data:' + name));
  }
  const rename = (holder, index) => {
    const newName = varMap.get(String(holder[index]));
    if (newName !== undefined) holder[index] = newName;
  };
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
        if (field[1] !== null && field[1] !== undefined && ids.has(field[1])) rename(field, 0);
        else if (fieldName === 'PROPERTY' && OF_BLOCKS.has(block.opcode)) rename(field, 0);
      }
      for (const input of Object.values(block.inputs || {})) {
        if (!Array.isArray(input)) continue;
        for (let i = 1; i < input.length; i++) renamePrimitive(input[i]);
      }
    }
  }
  return {variables: varMap.size, variablesKept: kept.size - OF_PROPERTIES.size};
};

// --- broadcasts (global) ---------------------------------------------------------------------------------------
const renameBroadcasts = (projectData, pool) => {
  const names = new Set();
  for (const target of projectData.targets) {
    for (const name of Object.values(target.broadcasts || {})) names.add(String(name));
  }
  if (names.size === 0) return {broadcasts: 0};
  let unsafe = null;
  eachBlock(projectData, (block) => {
    if (!unsafe && (block.opcode === 'event_broadcast' || block.opcode === 'event_broadcastandwait') &&
      block.inputs && inputIsDynamic(block.inputs.BROADCAST_INPUT)) unsafe = block.opcode + ' (dynamic)';
  });
  unsafe = unsafe || referencedOutside(projectData, names, BROADCAST_FIELDS, true);
  if (unsafe) return {broadcasts: 0, broadcastsSkippedFor: unsafe};

  const map = (name) => pool.get('bcast:' + name);
  for (const target of projectData.targets) {
    for (const [id, name] of Object.entries(target.broadcasts || {})) {
      if (names.has(String(name))) target.broadcasts[id] = map(String(name));
    }
    for (const block of Object.values(target.blocks || {})) {
      if (!block || Array.isArray(block)) continue;
      const field = block.fields && block.fields.BROADCAST_OPTION;
      if (Array.isArray(field) && names.has(String(field[0]))) field[0] = map(String(field[0]));
      for (const input of Object.values(block.inputs || {})) {
        if (!Array.isArray(input)) continue;
        for (const part of input) {
          if (Array.isArray(part) && part[0] === 11 && names.has(String(part[1]))) part[1] = map(String(part[1]));
        }
      }
    }
  }
  return {broadcasts: names.size};
};

// --- costumes and backdrops ------------------------------------------------------------------------------------
const renameCostumes = (projectData, pool) => {
  const names = new Set();
  for (const target of projectData.targets) for (const costume of target.costumes || []) names.add(String(costume.name));
  if (names.size === 0) return {costumes: 0};
  let unsafe = null;
  eachBlock(projectData, (block) => {
    if (!unsafe && COSTUME_SURFACES(block)) unsafe = block.opcode;
    for (const [opcode, inp] of Object.entries(COSTUME_DYNAMIC)) {
      if (!unsafe && block.opcode === opcode && block.inputs && inputIsDynamic(block.inputs[inp])) unsafe = opcode + ' (dynamic)';
    }
  });
  unsafe = unsafe || referencedOutside(projectData, names, COSTUME_FIELDS, false);
  if (unsafe) return {costumes: 0, costumesSkippedFor: unsafe};

  const map = (name) => pool.get('costume:' + name);
  const stage = projectData.targets.find((t) => t.isStage);
  const stageCostumes = new Set((stage && stage.costumes || []).map((c) => String(c.name)));
  let renamed = 0;
  for (const target of projectData.targets) {
    const own = new Set((target.costumes || []).map((c) => String(c.name)));
    for (const costume of target.costumes || []) { costume.name = map(String(costume.name)); renamed++; }
    for (const block of Object.values(target.blocks || {})) {
      if (!block || Array.isArray(block) || !block.fields) continue;
      const cf = block.fields.COSTUME;
      if (block.opcode === 'looks_costume' && Array.isArray(cf) && own.has(String(cf[0]))) cf[0] = map(String(cf[0]));
      const bf = block.fields.BACKDROP;
      if (block.opcode === 'looks_backdrops' && Array.isArray(bf) && stageCostumes.has(String(bf[0]))) bf[0] = map(String(bf[0]));
    }
  }
  return {costumes: renamed};
};

// --- sounds ----------------------------------------------------------------------------------------------------
const renameSounds = (projectData, pool) => {
  const names = new Set();
  for (const target of projectData.targets) for (const sound of target.sounds || []) names.add(String(sound.name));
  if (names.size === 0) return {sounds: 0};
  let unsafe = null;
  eachBlock(projectData, (block) => {
    for (const [opcode, inp] of Object.entries(SOUND_DYNAMIC)) {
      if (!unsafe && block.opcode === opcode && block.inputs && inputIsDynamic(block.inputs[inp])) unsafe = opcode + ' (dynamic)';
    }
  });
  unsafe = unsafe || referencedOutside(projectData, names, SOUND_FIELDS, false);
  if (unsafe) return {sounds: 0, soundsSkippedFor: unsafe};

  const map = (name) => pool.get('sound:' + name);
  let renamed = 0;
  for (const target of projectData.targets) {
    const own = new Set((target.sounds || []).map((s) => String(s.name)));
    for (const sound of target.sounds || []) { sound.name = map(String(sound.name)); renamed++; }
    for (const block of Object.values(target.blocks || {})) {
      if (!block || Array.isArray(block) || !block.fields) continue;
      const sf = block.fields.SOUND_MENU;
      if (block.opcode === 'sound_sounds_menu' && Array.isArray(sf) && own.has(String(sf[0]))) sf[0] = map(String(sf[0]));
    }
  }
  return {sounds: renamed};
};

// --- comments (section 406 part 2) -----------------------------------------------------------------------------
const stripComments = (projectData) => {
  let removed = 0;
  for (const target of projectData.targets) {
    if (target.comments && typeof target.comments === 'object') {
      removed += Object.keys(target.comments).length;
      target.comments = {};
    }
    for (const block of Object.values(target.blocks || {})) {
      if (block && !Array.isArray(block) && block.comment) block.comment = null;
    }
  }
  return {comments: removed};
};

// Changes projectData (a parsed project.json) in place; answers what was obfuscated
const renameNames = (projectData) => {
  if (!projectData || !Array.isArray(projectData.targets)) return null;
  const pool = makePool(collectTaken(projectData));
  const summary = Object.assign({},
    renameProcedures(projectData, pool),
    renameVariables(projectData, pool),
    renameBroadcasts(projectData, pool),
    renameCostumes(projectData, pool),
    renameSounds(projectData, pool),
    stripComments(projectData));
  summary.tokens = pool.size();
  return summary;
};

export default renameNames;

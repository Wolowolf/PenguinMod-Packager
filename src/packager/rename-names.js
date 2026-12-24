// Desktop fork: with "Protect project" on, the exported game's name-based identifiers are replaced by meaningless
// tokens that look like ordinary code (section 406 reworks section 400, section 506 its asset names). ONE shared pool
// hands out every new name, so there is no type logic and no prefix that tells a reverse-engineer what an identifier
// is; every token is globally unique, so names the runtime still resolves by string never collide. It also strips all
// comments. Renamed from one pool:
// - variables and lists (their names, variable fields, [12|13] reporters, the "of" PROPERTY menu);
// - custom block proccodes and argument names (prototypes, calls, argument reporters, My Blocks Plus data);
// - sprites, costumes and backdrops, sounds, broadcast messages (the names and every slot of NAME_SLOTS below).
// Every runtime lookup by one of these names reads a name stored in the project, so each name is changed by the same
// map everywhere and every lookup still finds its match. Two variables or lists that share a name get the same new
// name, so the engine's by-name fallback (target.js lookupOrCreateVariable, irgen.js _descendVariable) still finds
// the same one. A custom block's full proccode keeps its argument marks (%n %s %b) in order (Session 417).
// Equality-safe (section 506): a name stays as it is when the player could see it, when a calculation could use it or
// when it is written anywhere this file does not rewrite; a whole kind of name stays when a block looks one up by a
// text made while the game runs. References are rewritten at KNOWN slots only, never by matching a value.
// Costume / sound order is NOT shuffled (it is positional: costume number, next costume); the only order the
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

// --- sprites, costumes, sounds, broadcasts: where the blocks take and give their names (section 506) -------------
// Every input or field that looks a name up. A new extension block that takes one of these names must be added here
// (PenguinMod-test\bench\name-slots-check.mjs lists the ones that are missing).
const slots = (text) => new Set(text.trim().split(/\s+/).flatMap((entry) => {
  const [opcode, inputs] = entry.split('.');
  return inputs.split(',').map((input) => `${opcode}.${input}`);
}));
export const NAME_SLOTS = {
  sprites: slots(`
    control_create_clone_of.CLONE_OPTION control_delete_clones_of.CLONE_OPTION control_run_as_sprite.RUN_AS_OPTION
    control_stop_sprite.STOP_OPTION
    looks_changeVisibilityOfSpriteHide.VISIBLE_OPTION looks_changeVisibilityOfSpriteShow.VISIBLE_OPTION
    looks_getOtherSpriteVisible.VISIBLE_OPTION looks_goTargetLayer.VISIBLE_OPTION
    motion_goto.TO motion_pointtowards.TOWARDS motion_ifonspritebounce.SPRITE
    sensing_touchingobject.TOUCHINGOBJECTMENU sensing_distanceto.DISTANCETOMENU
    sensing_objecttouchingobject.FULLTOUCHINGOBJECTMENU,SPRITETOUCHINGOBJECTMENU
    sensing_objecttouchingclonesprite.FULLTOUCHINGOBJECTMENU,SPRITETOUCHINGOBJECTMENU
    sensing_getxyoftouchingsprite.SPRITE sensing_hitboxdistance.SPRITE sensing_hitboxmoveout.SPRITE
    sensing_hitboxside.SPRITE sensing_of.OBJECT sensing_set_of.OBJECT
    pmEventsExpansion_whenSpriteClicked.SPRITE pmEventsExpansion_whenSpriteDragDrop.SPRITE
    pmEventsExpansion_broadcastToSprite.SPRITE pmEventsExpansion_broadcastToTargetAndWait.SPRITE
    pmEventsExpansion_broadcastDataToTarget.SPRITE pmEventsExpansion_broadcastDataToTargetAndWait.SPRITE
    pmEventsExpansion_forceRunEvent.TARGET
    jgTailgating_startTrackingSprite.SPRITE pmTilemap_setPlaceBySprite.SPRITE pmSpriteTree_setParent.PARENT
    pmRays_castRay.TARGET pmRays_rayDistance.TARGET
    g1nxIrisText_setSmoothingForThisSprite.SPRITE g1nxIrisText_applyExportSettings.SPRITE
    g1nxLighting_setSpriteExcluded.SPRITE g1nxLighting_isSpriteExcluded.SPRITE
    g1nxLighting_spriteTouchingLightSensitivity.SPRITE
    HyperSense2SP_spritePointing.SPRITE1,SPRITE2 HyperSense2SP_getNeighbors.SPRITE
    lmsclonesplus_cloneIdWithVar.SPRITE lmsclonesplus_stopScriptsInSprite.INPUT
    lmsclonesplus_deleteClonesInSprite.INPUT lmsclonesplus_spriteCloneCount.INPUT
    lmsLooksPlus_effectValue.TARGET lmsLooksPlus_targetCostumeNumber.TARGET
    lmsSoundExpanded_stopAllSpriteSounds.TARGET lmsSoundExpanded_getSoundEffect.TARGET
    lmsVideo_showVideo.TARGET lmsVideo_stopShowingVideo.TARGET lmsVideo_getCurrentVideo.TARGET
    penP_stampSprite.sprite videoSensing_showVideoOn.TARGET
    SharkPoolSharktilities_setTargetCostume.SPRITE SharkPoolSharktilities_setSpriteEffect.SPRITE
    SharkPoolSharktilities_unboundSound.SPRITE
    SPadvControl_runInSprite.SPRITE SPadvControl_asClone.SPRITE SPadvControl_getInSprite.SPRITE
    SPlayering_getID.TARGET SPrecording2_saveRecording.SPRITE
    SPpartEngine_createEngine.TARGET SPpartEngine_deleteEngine.TARGET SPpartEngine_engineAction.TARGET
    SPpartEngine_setVisible.TARGET SPpartEngine_setEngineSize.TARGET SPpartEngine_setCanvasQuality.TARGET
    SPpartEngine_setLayer.TARGET SPpartEngine_getLayer.TARGET SPpartEngine_setEngineOpt.TARGET
    SPpartEngine_setEngineBlend.TARGET SPpartEngine_createEmitter.TARGET SPpartEngine_deleteEmitter.TARGET
    SPpartEngine_deleteEmitterWait.TARGET SPpartEngine_emitterExist.TARGET SPpartEngine_setEmitPos.TARGET
    SPpartEngine_emitterPos.TARGET SPpartEngine_setEmitTexture.TARGET SPpartEngine_setEmitMotion.TARGET
    SPpartEngine_setEmitColor.TARGET SPpartEngine_getBehaviour.TARGET SPpartEngine_importEmit.TARGET
    SPpartEngine_exportEmit.TARGET
    SPturboSkins_setSkin.TARGET SPturboSkins_setCostumeSkin.TARGET,SCRAP SPturboSkins_restoreTarget.TARGET
    SPturboSkins_currentSkin.TARGET`),
  // costumes and backdrops ("set [costume] of" also takes one: costumeSlot)
  costumes: slots(`
    looks_switchcostumeto.COSTUME looks_switchbackdropto.BACKDROP looks_switchbackdroptoandwait.BACKDROP
    looks_getinputofcostume.COSTUME event_whenbackdropswitchesto.BACKDROP
    pmEventsExpansion_whenCostumeChanged.COSTUME pmAnimation_create.FROM,TO pmAnimation_addCostume.COSTUME
    pmTilemap_setTileset.COSTUME SharkPoolSharktilities_setTargetCostume.NUM
    xeltallivSimple3D_textureFromCostume.NAME`),
  sounds: slots(`
    sound_play.SOUND_MENU sound_playuntildone.SOUND_MENU sound_play_at_seconds.SOUND_MENU
    sound_play_at_seconds_until_done.SOUND_MENU sound_stop.SOUND_MENU sound_set_stop_fadeout_to.SOUND_MENU
    sound_isSoundPlaying.SOUND_MENU sound_getLength.SOUND_MENU pmTextToSpeech_setCloneVoice.SOUND
    lmsSoundExpanded_startLooping.SOUND lmsSoundExpanded_startLoopingBeginEnd.SOUND lmsSoundExpanded_stopLooping.SOUND
    lmsSoundExpanded_playSoundToAndWait.SOUND lmsSoundExpanded_playSoundTo.SOUND lmsSoundExpanded_pauseSound.SOUND
    lmsSoundExpanded_setSoundMode.SOUND lmsSoundExpanded_whenSound.SOUND lmsSoundExpanded_soundIs.SOUND
    lmsSoundExpanded_attributeOfSound.SOUND lmsSoundExpanded_soundAtTime.SOUND lmsSoundExpanded_cropSound.SOUND
    lmsSoundExpanded_joinSound.SOUND,SOUND2 lmsSoundExpanded_setSoundValue.SOUND lmsSoundExpanded_setReverb.SOUND
    lmsSoundExpanded_setDelay.SOUND lmsSoundExpanded_setPan3D.SOUND lmsSoundExpanded_setTremolo.SOUND
    lmsSoundExpanded_setFuzz.SOUND lmsSoundExpanded_setBitcrush.SOUND lmsSoundExpanded_setPass.SOUND
    lmsSoundExpanded_setFlanger.SOUND lmsSoundExpanded_setCompress.SOUND lmsSoundExpanded_setEqualize.SOUND
    lmsSoundExpanded_resetEffect.SOUND`),
  broadcasts: slots(`
    event_broadcast.BROADCAST_INPUT event_broadcastandwait.BROADCAST_INPUT
    event_whenbroadcastreceived.BROADCAST_OPTION
    pmEventsExpansion_sendWithData.BROADCAST pmEventsExpansion_isBroadcastReceived.BROADCAST
    pmEventsExpansion_broadcastToSprite.BROADCAST pmEventsExpansion_broadcastFunction.BROADCAST
    pmEventsExpansion_broadcastThreadCount.BROADCAST pmEventsExpansion_broadcastFunctionArgs.BROADCAST
    pmEventsExpansion_broadcastToTargetAndWait.BROADCAST pmEventsExpansion_broadcastDataToTarget.BROADCAST
    pmEventsExpansion_broadcastDataToTargetAndWait.BROADCAST pmEventsExpansion_whenMsgReceived.MSG
    SharkPoolSharktilities_broadcastRun.MSG`)
};
const KINDS = Object.keys(NAME_SLOTS);

// Blocks that answer a name as text, or look one up in a way no slot covers: [opcode, word, whose names stay]. With a
// word only when one of the block's menus says it (or a reporter may). Whose: 'all'; 'own' = those of the sprite with
// the block (also its own sprite name); 'stage' = the backdrops; 'object' = those of the sprite chosen in "of".
export const NAME_ANSWERS = {
  sprites: [
    ['sensing_getspritewithattrib', null, 'all'],
    ['pmSensingExpansion_spriteName', null, 'own'],
    ['pmEventsExpansion_focusedTarget', 'name', 'all'],
    ['pmRays_rayResult', 'sprite', 'all'],
    ['pmSpriteTree_parent', null, 'all'],
    ['pmSpriteTree_children', null, 'all'],
    ['HyperSense2SP_getNeighbors', null, 'all'],
    ['SPlayering_getOwner', null, 'all'],
    ['SPturboSkins_attSkin', 'users', 'all'],
    ['ShovelUtils_getAllSprites', null, 'all']
  ],
  costumes: [
    ['looks_costumenumbername', 'name', 'own'],
    ['looks_backdropnumbername', 'name', 'stage'],
    ['sensing_of', 'costume name', 'object'],
    ['sensing_of', 'backdrop name', 'stage'],
    ['lmsclonesplus_getThingOfClone', 'costume name', 'own'],
    ['lmsclonesplus_getThingOfMainSprite', 'costume name', 'own'],
    ['pmAnimation_frameCostume', null, 'own'],
    ['MouseCursor_getCur', null, 'all'],
    ['SPturboSkins_setCostumeSkin', null, 'all'], // "skin of" and "restore sprites with skin" use the name
    ['penP_getTextureInShader', null, 'all'],
    ['ShovelUtils_importImage', null, 'all'] // adds a costume with a name given while running
  ],
  sounds: [
    ['ShovelUtils_importSound', null, 'all'], // add a sound with a name given while running
    ['SPrecording2_saveRecording', null, 'all']
  ],
  broadcasts: [
    ['pmEventsExpansion_messageName', null, 'all']
  ]
};
// "set [costume] of" and "set [backdrop] of"
const costumeSlot = (block) => block.opcode === 'sensing_set_of' && block.fields && block.fields.PROPERTY &&
  ['costume', 'backdrop'].includes(String(block.fields.PROPERTY[0]));
// Inputs that take such a name among other texts: Pen+ its own textures, Input Map "finger on <sprite>". A name written
// there stays, a text made while the game runs keeps them all.
export const LOOSE_SLOTS = {
  sprites: (slot) => /^pmInputMap_((un)?bind\.INPUT|setMap\.MAP)$/.test(slot),
  costumes: (slot) => /^penP_(createCubemap\.|\w+\.(tex|texture|costume)$)/.test(slot)
};
// Blocks whose branch or reporter runs as another sprite (Extra Controls' functions too): "own" names are then any sprite's
const RUNS_ELSEWHERE = /^(control_run_as_sprite$|SPadvControl_)/;
// Reporters that can only give a number (a costume or sound number then)
const NUMBER_REPORTERS = new Set(['operator_add', 'operator_subtract', 'operator_multiply', 'operator_divide',
  'operator_random', 'operator_round', 'operator_mod', 'operator_mathop', 'operator_length', 'data_lengthoflist',
  'data_itemnumoflist', 'motion_xposition', 'motion_yposition', 'motion_direction', 'looks_size', 'sensing_timer',
  'sensing_mousex', 'sensing_mousey', 'sound_volume']);
const CORE_BLOCK = /^(argument|control|data|event|looks|motion|operator|procedures|sensing|sound)_/;
const SHOWS_VARIABLE = new Set(['data_showvariable', 'data_showlist']);
// Words some menu or block reads as something else than a name
const SPECIAL_NAMES = new Set(['', 'stage', 'myself', 'mouse-pointer', 'edge', 'any', 'all', 'none', 'random', 'true',
  'false', 'next costume', 'previous costume', 'random costume', 'next backdrop', 'previous backdrop',
  'random backdrop']);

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

// Collect every name already in the project and every text in its blocks, so no token ever equals one that stays
// readable, that the runtime resolves by string or that a block looks up without finding it (without case: hats do).
const collectTaken = (projectData) => {
  const taken = new Set();
  const add = (v) => { if (v !== undefined && v !== null) taken.add(String(v).toLowerCase()); };
  for (const target of projectData.targets) {
    add(target.name);
    for (const variable of Object.values(target.variables || {})) add(variable[0]);
    for (const list of Object.values(target.lists || {})) add(list[0]);
    for (const name of Object.values(target.broadcasts || {})) add(name);
    for (const costume of target.costumes || []) add(costume.name);
    for (const sound of target.sounds || []) add(sound.name);
    for (const block of Object.values(target.blocks || {})) {
      if (!block || Array.isArray(block)) continue;
      for (const field of Object.values(block.fields || {})) if (Array.isArray(field)) add(field[0]);
      for (const input of Object.values(block.inputs || {})) {
        for (const part of Array.isArray(input) ? input : []) if (Array.isArray(part)) add(part[1]);
      }
      if (!block.mutation) continue;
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

const renameVariables = (projectData, pool, customCode) => {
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
    if (cloud || name.startsWith('☁') || quotedIn(customCode, name)) kept.add(name);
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

// --- sprites, costumes and backdrops, sounds, broadcasts (section 506) -------------------------------------------
// Names are compared without case: a broadcast "Go" also starts "when I receive go", and hats compare in capitals.
const fold = (value) => String(value).toLowerCase();

// What stands in an input: the texts written there (a typed text or number, a broadcast, a menu's choice) as
// [holder, index], and the reporter that makes the value while the game runs, if there is one.
const readInput = (input, blocks) => {
  const written = [];
  let reporter = null;
  if (!Array.isArray(input)) return {written, reporter};
  for (let i = 1; i < input.length; i++) {
    const part = input[i];
    if (Array.isArray(part)) {
      if (part[0] === 12 || part[0] === 13) {
        if (i === 1) reporter = 'variable';
      } else {
        written.push([part, 1]);
      }
      continue;
    }
    const inner = typeof part === 'string' ? blocks[part] : null;
    if (!inner) continue;
    if (inner.shadow && !Array.isArray(inner) && Object.keys(inner.inputs || {}).length === 0 &&
      !inner.opcode.startsWith('argument_')) {
      for (const field of Object.values(inner.fields || {})) if (Array.isArray(field)) written.push([field, 0]);
    } else if (i === 1) {
      reporter = Array.isArray(inner) ? 'variable' : inner.opcode;
    }
  }
  return {written, reporter};
};

// Every text in saved extension data, keys and data saved as JSON text included (pictures and sounds are not)
const eachText = (value, callback) => {
  if (typeof value === 'string') {
    if (!value.startsWith('data:')) callback(value);
  } else if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (!Array.isArray(value)) callback(key);
      eachText(value[key], callback);
    }
  }
};

// Does the exporter's own JavaScript (packager option "Custom JavaScript") use this name?
const quotedIn = (code, name) => Boolean(code) && ['"', "'", '`'].some((quote) => code.includes(quote + name + quote));

const nameHolders = (projectData, kind) => {
  if (kind === 'sprites') return projectData.targets.filter((target) => !target.isStage).map((target) => [target, 'name']);
  if (kind === 'broadcasts') {
    return projectData.targets.flatMap(({broadcasts}) => Object.keys(broadcasts || {}).map((id) => [broadcasts, id]));
  }
  return projectData.targets.flatMap((target) => (target[kind] || []).map((asset) => [asset, 'name']));
};

const renameAssets = (projectData, pool, customCode) => {
  const {targets} = projectData;
  const stage = targets.find((target) => target.isStage);
  const kinds = {};
  for (const kind of KINDS) {
    const holders = nameHolders(projectData, kind);
    kinds[kind] = {
      holders, // the names themselves, then every slot that uses one
      names: new Set(holders.map(([holder, key]) => String(holder[key]))),
      kept: new Set(),
      skippedFor: null
    };
  }
  const keep = (kind, name) => kinds[kind].kept.add(fold(name));
  const skip = (kind, reason) => {
    if (!kinds[kind].skippedFor) kinds[kind].skippedFor = reason;
  };
  const keepNamesOf = (kind, target) => {
    if (!target) return;
    if (kind === 'sprites') keep(kind, target.name);
    else for (const asset of target[kind] || []) keep(kind, asset.name);
  };

  // texts outside the slots: names equal to one of the core blocks' texts stay, and names an extension's text or
  // saved data contains ("finger on Button", "Stage: backdrop1", JSON)
  const plainTexts = new Set();
  const extensionTexts = new Set();
  const mention = (opcode, text) => (CORE_BLOCK.test(opcode) ? plainTexts : extensionTexts).add(fold(text));

  // does a block run as another sprite than the one it is in? (also a My Blocks Plus block of another sprite)
  const elsewhere = targets.some((target) => {
    const blocks = Object.values(target.blocks || {}).filter((block) => block && !Array.isArray(block));
    const proccodes = (opcode) => blocks.filter((block) => block.opcode === opcode && block.mutation)
      .map((block) => block.mutation.proccode);
    const own = new Set(proccodes('procedures_prototype'));
    return blocks.some((block) => RUNS_ELSEWHERE.test(block.opcode)) ||
      proccodes('procedures_call').some((proccode) => !own.has(proccode) && !KEPT_PROCCODES.has(proccode));
  });
  // inputs: {name: readInput()}, fields: [text]
  const checkAnswers = (opcode, inputs, fields, target) => {
    for (const kind of KINDS) {
      for (const [answerer, word, whose] of NAME_ANSWERS[kind]) {
        if (answerer !== opcode) continue;
        const read = Object.values(inputs);
        if (word !== null && !fields.includes(word) && !read.some(({written, reporter}) => reporter ||
          written.some(([holder, index]) => String(holder[index]) === word))) continue;
        if (whose === 'stage') {
          keepNamesOf(kind, stage);
        } else if (whose === 'own' && !elsewhere) {
          keepNamesOf(kind, target);
        } else if (whose === 'object' && inputs.OBJECT && !inputs.OBJECT.reporter) {
          const objects = inputs.OBJECT.written.map(([holder, index]) => String(holder[index]));
          targets.filter(({name}) => objects.includes(name)).forEach((object) => keepNamesOf(kind, object));
        } else {
          skip(kind, opcode);
        }
      }
    }
  };

  const shownVariables = new Set();
  let showsVariables = false;
  eachBlock(projectData, (block, target) => {
    const {opcode} = block;
    const ownShadow = block.shadow && Object.keys(block.inputs || {}).length === 0;
    if (ownShadow || opcode.startsWith('argument_')) return; // a menu or typed text is read with the block it is in
    const inputs = {};
    for (const [name, input] of Object.entries(block.inputs || {})) inputs[name] = readInput(input, target.blocks);
    const fields = Object.entries(block.fields || {}).filter(([, field]) => Array.isArray(field));
    if (SHOWS_VARIABLE.has(opcode)) {
      showsVariables = true;
      for (const [, field] of fields) shownVariables.add(field[1]);
    }
    // Variables Expanded shows any variable
    if (opcode.startsWith('DICandSPmonitorsPlus_')) showsVariables = 'any';
    checkAnswers(opcode, inputs, fields.map(([, field]) => String(field[0])), target);

    const takes = fields.map(([name, field]) => [name, [[field, 0]], null]);
    for (const [name, {written, reporter}] of Object.entries(inputs)) takes.push([name, written, reporter]);
    for (const [name, written, reporter] of takes) {
      const slot = `${opcode}.${name}`;
      const kind = KINDS.find((each) => NAME_SLOTS[each].has(slot)) ||
        (name === 'VALUE' && costumeSlot(block) ? 'costumes' : null);
      const looseKind = kind || KINDS.find((each) => LOOSE_SLOTS[each] && LOOSE_SLOTS[each](slot));
      if (looseKind && reporter && !NUMBER_REPORTERS.has(reporter)) skip(looseKind, `${slot} (${reporter})`);
      if (kind) {
        kinds[kind].holders.push(...written);
      } else if (!opcode.startsWith('data_') || inputs[name]) { // (not the name of a variable)
        for (const [holder, index] of written) mention(opcode, holder[index]);
      }
    }
  });

  // monitors: a sprite's own variable is shown as "Sprite: variable"; any other text in one is read by its block
  const targetByName = (name) => targets.find((target) => target.name === name);
  for (const monitor of projectData.monitors || []) {
    const params = Object.values(monitor.params || {}).filter((value) => typeof value === 'string');
    const target = monitor.spriteName ? targetByName(monitor.spriteName) : stage;
    checkAnswers(String(monitor.opcode), {}, params, target);
    if (!/^data_/.test(monitor.opcode)) {
      for (const text of params) mention(String(monitor.opcode), text);
    }
    if (!monitor.spriteName) continue;
    if (monitor.visible !== false || showsVariables) keep('sprites', monitor.spriteName);
    else kinds.sprites.holders.push([monitor, 'spriteName']);
  }
  for (const target of targets) {
    const own = [...Object.keys(target.variables || {}), ...Object.keys(target.lists || {})];
    if (own.some((id) => showsVariables === 'any' || shownVariables.has(id))) keep('sprites', target.name);
  }
  for (const holder of [projectData, ...targets]) {
    for (const data of [holder.extensionData, holder.extensionStorage]) {
      eachText(data, (text) => extensionTexts.add(fold(text)));
    }
  }

  const allExtensionTexts = [...extensionTexts].join('\n');
  const summary = {};
  for (const kind of KINDS) {
    const {holders, names, kept, skippedFor} = kinds[kind];
    if (skippedFor) {
      summary[kind] = 0;
      summary[kind + 'SkippedFor'] = skippedFor;
      continue;
    }
    // two names that differ only in case start the same hats but are found apart: only broadcasts may share a token
    const spellings = new Map();
    for (const name of names) spellings.set(fold(name), (spellings.get(fold(name)) || 0) + 1);
    const map = new Map();
    for (const name of names) {
      const key = fold(name);
      const stays = kept.has(key) || SPECIAL_NAMES.has(key) || plainTexts.has(key) ||
        /^_.*_$/.test(name) || name.startsWith('{') || // "_mouse_"; a sprite looked up by JSON
        !isNaN(name) || !isNaN(parseInt(name, 10)) || // also the number of a costume or sound
        (kind !== 'broadcasts' && spellings.get(key) > 1) || fold(name.toUpperCase()) !== key ||
        allExtensionTexts.includes(key) || quotedIn(customCode, name);
      if (!stays) map.set(name, pool.get(`${kind}:${key}`));
    }
    for (const [holder, key] of holders) {
      const newName = map.get(String(holder[key]));
      if (newName !== undefined) holder[key] = newName;
    }
    summary[kind] = map.size;
    summary[kind + 'Kept'] = names.size - map.size;
  }
  return summary;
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

// Changes projectData (a parsed project.json) in place; answers what was obfuscated.
// customCode: the JavaScript the exporter adds to the game; names written there stay
const renameNames = (projectData, customCode = '') => {
  if (!projectData || !Array.isArray(projectData.targets)) return null;
  const pool = makePool(collectTaken(projectData));
  const summary = Object.assign({},
    renameProcedures(projectData, pool),
    renameVariables(projectData, pool, customCode),
    renameAssets(projectData, pool, customCode),
    stripComments(projectData));
  summary.tokens = pool.size();
  return summary;
};

export default renameNames;

// Desktop fork (section 306): the id pool (shortest new ids for the most used ids) is the VM's
import compress from 'scratch-vm/src/serialization/tw-compress-sb3';
const {Pool} = compress;

// Desktop fork (section 507): the only comments a game needs, cut down to the line the engine reads. Everything else the
// creator wrote stays out of the export. Settings: the first stage comment with the mark counts, as in the engine
// (runtime.js findProjectOptionsComment, web-shared/gamepad-controls.js).
const SETTINGS = {config: ' // _twconfig_', gamepad: ' // _gamepad_'};
const STUCK = 'stuck';

const settingsComments = (target) => {
  const result = {};
  if (!target.isStage) return result;
  for (const [id, magic] of Object.entries(SETTINGS)) {
    const comment = Object.values(target.comments).find((i) => i.text.includes(magic));
    const line = comment && comment.text.split('\n').find((i) => i.endsWith(magic));
    if (line) result[id] = {text: line};
  }
  return result;
};

// "tw stuck" on a script (irgen.js readTopBlockComment); applyCompiledTable drops it once the scripts are compiled
const isStuckComment = (comment) => !!comment && comment.text.split('\n')
  .some((line) => /^tw\b/.test(line) && line.split(' ').includes('stuck'));

const optimizeSb3Json = (projectData) => {
  // Note: we modify projectData in-place

  // Scan global attributes of the project so we can generate optimal IDs later
  const blockPool = new Pool();

  for (const target of projectData.targets) {
    for (const [blockId, block] of Object.entries(target.blocks)) {
      blockPool.addReference(blockId);
      if (Array.isArray(block)) {
        continue;
      }

      if (block.parent) {
        blockPool.addReference(block.parent);
      }
      if (block.next) {
        blockPool.addReference(block.next);
      }

      for (const input of Object.values(block.inputs)) {
        for (let i = 1; i < input.length; i++) {
          const inputValue = input[i];
          if (typeof inputValue === 'string') {
            blockPool.addReference(inputValue);
          }
        }
      }
    }
  }

  blockPool.generateNewIds();

  if (projectData.monitors) {
    for (const monitor of projectData.monitors) {
      // Remove redundant monitor values
      monitor.value = Array.isArray(monitor.value) ? [] : 0;
    }
  }

  // Use gathered data to optimize the project
  for (const target of projectData.targets) {
    const newBlocks = {};
    const newComments = settingsComments(target);

    for (const [blockId, block] of Object.entries(target.blocks)) {
      newBlocks[blockPool.getNewId(blockId)] = block;
      if (Array.isArray(block)) {
        continue;
      }

      if (block.parent) {
        block.parent = blockPool.getNewId(block.parent);
      }
      if (block.next) {
        block.next = blockPool.getNewId(block.next);
      }

      for (const input of Object.values(block.inputs)) {
        for (let i = 1; i < input.length; i++) {
          const inputValue = input[i];
          if (typeof inputValue === 'string') {
            input[i] = blockPool.getNewId(inputValue);
          }
        }
      }
      if (!block.shadow) {
        delete block.shadow;
      }
      if (block.topLevel && isStuckComment(target.comments[block.comment])) {
        newComments[STUCK] = {text: 'tw stuck'};
        block.comment = STUCK;
      } else {
        delete block.comment;
      }
      if (!block.topLevel) {
        delete block.topLevel;
      }
      delete block.x;
      delete block.y;
      delete block.collapsed;
      delete block.pmFold;
    }

    target.blocks = newBlocks;
    target.comments = newComments;
  }

  // Remove unnecessary metadata
  delete projectData.folderColors;
  if (projectData.meta) {
    delete projectData.meta.agent;
    delete projectData.meta.vm;
  }

  return projectData;
};

export default optimizeSb3Json;

import renameNames from '../../src/packager/rename-names';

// Sprites, costumes, sounds and broadcasts replaced in protected exports (section 506)
const project = (blocks = {}, more = {}) => ({
  targets: [
    {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {m1: 'Start Attack'}, blocks: {},
      costumes: [{name: 'Night Sky'}], sounds: []},
    {isStage: false, name: 'Hero Cat', variables: {}, lists: {}, broadcasts: {}, blocks,
      costumes: [{name: 'Hero Idle'}, {name: '2'}], sounds: [{name: 'Hero Step'}]},
    {isStage: false, name: 'Enemy Dog', variables: {}, lists: {}, broadcasts: {}, blocks: {},
      costumes: [{name: 'Dog Walk'}], sounds: []}
  ],
  monitors: [],
  ...more
});
const block = (opcode, inputs = {}, fields = {}, shadow = false) => ({opcode, inputs, fields, shadow, next: null, parent: null});

test('replaces the names and the menus that use them alike', () => {
  const data = project({
    go: block('motion_goto', {TO: [1, 'menu']}),
    menu: block('motion_goto_menu', {}, {TO: ['Enemy Dog', null]}, true),
    send: block('event_broadcast', {BROADCAST_INPUT: [1, [11, 'Start Attack', 'm1']]}),
    typed: block('looks_switchcostumeto', {COSTUME: [1, [10, 'Hero Idle']]}),
    play: block('sound_play', {SOUND_MENU: [1, [10, 'Hero Step']]})
  });
  renameNames(data);
  const [stage, hero, enemy] = data.targets;
  expect(stage.name).toBe('Stage');
  expect(enemy.name).not.toBe('Enemy Dog');
  expect(hero.blocks.menu.fields.TO[0]).toBe(enemy.name);
  expect(hero.blocks.send.inputs.BROADCAST_INPUT[1][1]).toBe(stage.broadcasts.m1);
  expect(hero.blocks.typed.inputs.COSTUME[1][1]).toBe(hero.costumes[0].name);
  expect(hero.blocks.play.inputs.SOUND_MENU[1][1]).toBe(hero.sounds[0].name);
  expect(hero.costumes[1].name).toBe('2'); // also a costume number
  expect(JSON.stringify(data)).not.toMatch(/Attack|Hero|Enemy|Night|Dog/);
});

test('keeps names the player sees', () => {
  const data = project({
    name: block('looks_costumenumbername', {}, {NUMBER_NAME: ['name', null]}),
    say: block('data_addtolist', {ITEM: [1, [10, 'Enemy Dog']]}, {LIST: ['log', 'l']})
  });
  renameNames(data);
  expect(data.targets[1].costumes.map((costume) => costume.name)).toEqual(['Hero Idle', '2']);
  expect(data.targets[2].costumes[0].name).not.toBe('Dog Walk');
  expect(data.targets[2].name).toBe('Enemy Dog');
});

test('keeps every name of a kind that is looked up by a text made while running', () => {
  const data = project({
    send: block('event_broadcast', {BROADCAST_INPUT: [3, 'join', [11, 'Start Attack', 'm1']]}),
    join: block('operator_join', {STRING1: [1, [10, 'Start ']], STRING2: [1, [10, 'Attack']]})
  });
  renameNames(data);
  expect(data.targets[0].broadcasts.m1).toBe('Start Attack');
  expect(data.targets[1].name).not.toBe('Hero Cat');
});

test('keeps names used by the custom JavaScript', () => {
  const data = project();
  renameNames(data, 'vm.runtime.getSpriteTargetByName("Hero Cat")');
  expect(data.targets[1].name).toBe('Hero Cat');
  expect(data.targets[2].name).not.toBe('Enemy Dog');
});

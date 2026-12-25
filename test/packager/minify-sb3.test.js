import optimizeSb3 from '../../src/packager/minify/sb3';

const clone = (obj) => JSON.parse(JSON.stringify(obj));

const emptyTarget = () => ({
  name: '',
  blocks: {},
  comments: {},
  variables: {},
  lists: {},
  broadcasts: {},
});

test('does not throw if project does not have monitors', () => {
  const data = {
    targets: [],
    meta: {}
  };
  optimizeSb3(clone(data));
});

test('drops every comment', () => {
  const block = {opcode: 'event_whenflagclicked', inputs: {}, fields: {}, next: null, parent: null, topLevel: true};
  const data = {
    targets: [{
      ...emptyTarget(),
      isStage: true,
      comments: {a: {text: 'a design note', x: 1, y: 2}},
      blocks: {p: {...block, x: 5, y: 6, comment: 'a', collapsed: true, pmFold: {label: 'note'}}}
    }],
    folderColors: {folder: '#ff0000'}
  };
  const optimized = optimizeSb3(clone(data));
  expect(optimized.targets[0].comments).toBeUndefined();
  expect(Object.values(optimized.targets[0].blocks)).toEqual([block]);
  expect(optimized.folderColors).toBeUndefined();
});

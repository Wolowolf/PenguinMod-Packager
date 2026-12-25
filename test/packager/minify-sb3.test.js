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

test('keeps only what the engine reads of the comments', () => {
  const config = '{"framerate":45,"interpolation":true} // _twconfig_';
  const data = {
    targets: [
      {
        ...emptyTarget(),
        isStage: true,
        comments: {
          a: {text: 'a design note', x: 1, y: 2},
          b: {text: `Configuration\nmy note\n${config}\nmore notes`, x: 1, y: 2},
          c: {text: 'note\n{"axes":[],"buttons":[]} // _gamepad_'},
          d: {text: '{"framerate":10} // _twconfig_'}
        }
      },
      {
        ...emptyTarget(),
        isStage: false,
        comments: {
          e: {text: 'a note on a script'},
          f: {text: 'why\ntw stuck\nmore'},
          g: {text: config}
        },
        blocks: {
          p: {opcode: 'event_whenflagclicked', inputs: {}, fields: {}, next: null, parent: null, topLevel: true, x: 5, y: 6, comment: 'e', collapsed: true, pmFold: {label: 'note'}},
          q: {opcode: 'event_whenflagclicked', inputs: {}, fields: {}, next: null, parent: null, topLevel: true, x: 5, y: 6, comment: 'f'}
        }
      }
    ],
    folderColors: {folder: '#ff0000'}
  };
  const optimized = optimizeSb3(clone(data));
  expect(optimized.targets[0].comments).toEqual({
    config: {text: config},
    gamepad: {text: '{"axes":[],"buttons":[]} // _gamepad_'}
  });
  expect(optimized.targets[1].comments).toEqual({stuck: {text: 'tw stuck'}});
  const block = {opcode: 'event_whenflagclicked', inputs: {}, fields: {}, next: null, parent: null, topLevel: true};
  expect(Object.values(optimized.targets[1].blocks)).toEqual([block, {...block, comment: 'stuck'}]);
  expect(optimized.folderColors).toBeUndefined();
});

test('a settings comment without a valid line gives no settings, as in the engine', () => {
  const data = {
    targets: [{
      ...emptyTarget(),
      isStage: true,
      comments: {
        a: {text: 'about the // _twconfig_ comment'},
        b: {text: '{"framerate":45} // _twconfig_'}
      }
    }]
  };
  expect(optimizeSb3(clone(data)).targets[0].comments).toEqual({});
});

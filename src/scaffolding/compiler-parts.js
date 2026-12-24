// PenguinMod Desktop (section 503): in place of the engine's src/compiler/parts.js (webpack.config.js). What turns
// blocks into scripts (the compiler, the compiled table's maker, the reader of a project's blocks) is a chunk of its
// own, "compiler": a game carries its scripts compiled and leaves the chunk out. The packager puts it into the page
// that compiles the scripts, and into a game whose scripts could not be compiled (packager.js), and has it loaded
// there before the project (Scaffolding.loadProject).
const parts = {};

const load = () => import(/* webpackChunkName: "compiler" */ 'scratch-vm/src/compiler/parts.js').then(({default: real}) => {
  for (const name of Object.keys(real)) parts[name] = real[name];
});
Object.defineProperty(parts, 'load', {value: load});

module.exports = parts;

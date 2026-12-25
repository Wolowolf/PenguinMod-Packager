import fs from 'fs';
import path from 'path';
import {downloadProject} from '../../src/packager/download-project'

const readTestProject = (name) => {
  const buffer = fs.readFileSync(path.resolve(__dirname, 'projects', name));
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
};

test('sb3', async () => {
  const project = await downloadProject(readTestProject('no-music.sb3'), () => {});
  expect(project.type).toBe('sb3');
});

test('sb3 with comments', async () => {
  const project = await downloadProject(readTestProject('comments.sb3'), () => {});
  expect(project.type).toBe('sb3');
  expect(project.analysis.settings).toEqual({});
});

test('sb and sb2 are refused', async () => {
  for (const name of ['no-music.sb2', 'project.sb']) {
    await expect(downloadProject(readTestProject(name), () => {})).rejects.toThrow();
  }
});

test('subdirectory', async () => {
  const project = await downloadProject(readTestProject('subdirectory.sb3'), () => {});
  expect(project.type).toBe('sb3');
});

test('invalid project', async () => {
  try {
    await downloadProject(readTestProject('invalid.txt'), () => {});
  } catch (e) {
    return;
  }
  throw new Error('Expected error, got success');
});

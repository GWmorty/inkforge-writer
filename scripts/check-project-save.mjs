import { strict as assert } from 'node:assert';
import { build } from 'esbuild';
import { createRequire } from 'node:module';

const { outputFiles } = await build({
  entryPoints: ['src/hooks/useProjectPersistence.ts'],
  platform: 'node', format: 'cjs', bundle: true, external: ['react'], write: false,
});
const mod = { exports: {} };
const nodeRequire = createRequire(import.meta.url);
// 仅模拟 React 状态容器和 IPC，实际写入、切换和定时器逻辑使用生产 hook。
const hooks = {
  useRef: current => ({ current }),
  useState: initial => [initial, () => {}],
  useCallback: fn => fn,
};
new Function('module', 'exports', 'require', outputFiles[0].text)(
  mod, mod.exports, name => name === 'react' ? hooks : nodeRequire(name)
);
const draft = title => ({ id: 'A', title });
function setup(saveProject) {
  globalThis.window = {
    setTimeout, clearTimeout,
    inkforge: {
      saveProject, recordWritingStats: async () => {},
      loadProject: async id => ({ id, title: id }),
      createProject: async () => { throw Error('unexpected project creation'); },
    },
  };
  return mod.exports.useProjectPersistence({ showToast() {}, onProjectActivated() {} });
}

{
  let fail = true;
  const h = setup(async p => {
    if (fail) throw Error('ENOSPC');
    return p;
  });
  h.scheduleAutoSave(draft('保留我的正文'));
  assert.equal(await h.flushForClose(), false);
  assert.equal(await h.selectProject('B'), false);
  assert.equal(await h.createProject({ title: 'C' }), false);
  assert.equal(h.latestProjectRef.current.title, '保留我的正文');
  assert.equal(h.dirtyRef.current, true);
  fail = false;
  assert.equal(await h.selectProject('B'), true);
  assert.equal(h.latestProjectRef.current.id, 'B');
}

{
  let finish;
  const calls = [];
  const h = setup(p => {
    calls.push(p.title);
    return new Promise(resolve => { finish = () => resolve(p); });
  });
  h.scheduleAutoSave(draft('第一版'));
  const first = h.flushPendingSave();
  h.scheduleAutoSave(draft('第二版'));
  h.scheduleAutoSave(draft('第三版'));
  const switchProject = h.selectProject('B');
  assert.deepEqual(calls, ['第一版']);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['第一版', '第三版']);
  assert.equal(h.latestProjectRef.current.id, 'A');
  assert.equal(h.dirtyRef.current, true);
  finish();
  assert.equal(await first, true);
  assert.equal(await switchProject, true);
  assert.equal(h.latestProjectRef.current.id, 'B');
  assert.equal(h.dirtyRef.current, false);
}

{
  const calls = [];
  const h = setup(async p => { calls.push(p.title); return p; });
  window.inkforge.loadProject = async id => {
    h.scheduleAutoSave(draft('载入另一作品时的输入'));
    return { id };
  };
  h.scheduleAutoSave(draft('切换前'));
  assert.equal(await h.selectProject('B'), true);
  assert.deepEqual(calls, ['切换前', '载入另一作品时的输入']);
}
{
  const h = setup(async p => p);
  let disk = { id: 'B', title: '初稿' };
  window.inkforge.loadProject = async () => disk;
  window.inkforge.saveProject = async p => { disk = p; return p; };
  await Promise.all([
    h.applyBackgroundProjectPatch('B', p => ({ ...p, title: p.title + '甲' }), '甲'),
    h.applyBackgroundProjectPatch('B', p => ({ ...p, title: p.title + '乙' }), '乙'),
    h.selectProject('B'),
    h.flushForClose(),
  ]);
  assert.equal(h.latestProjectRef.current.title, '初稿甲乙');
}
console.log('PASS save failure, retry, concurrent edits, switch during save and load, background patches, close');

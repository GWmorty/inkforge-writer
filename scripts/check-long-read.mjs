import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const mod = { exports: {} };
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/utils/backgroundJobs'; export { splitBookIntoChunks } from './src/utils/bookAnalyzer';", resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'cjs', write: false,
});
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url));
const { startFullAnalyzeJob, splitBookIntoChunks, getProjectJobState } = mod.exports;
const content = Array.from({ length: 200 }, (_, i) => '第' + (i + 1) + '章 长文测试\n' + '故事发展。'.repeat(600)).join('\n');
const project = { id:'test', title:'书', references:[{ id:'ref',title:'参考',content }], chapters:[], outline:[], lore:[], foreshadows:[] };
const start = performance.now();
const chunks = splitBookIntoChunks(content);
console.log({ chars:content.length, chunks:chunks.length, sampled:chunks.reduce((n,c)=>n+c.text.length,0), splitMs:Math.round(performance.now()-start) });
assert.equal(chunks.length,16);
const done = new Set(), errors = new Set();
const listen = set => cb => { set.add(cb); return () => set.delete(cb); };
let active, peak, failed, merged, replies, runs;
globalThis.window = {
  setTimeout, clearTimeout,
  inkforge: {
    writeDiagnosticLog: async () => {},
    createProfileSnapshot: async () => ({ snapshotId:'s' }),
    releaseProfileSnapshot: async () => {},
    onAiStreamChunk: () => () => {},
    onAiStreamDone: listen(done), onAiStreamError: listen(errors),
    async startAiStream({requestId, messages, maxTokens, profileSnapshotId}) {
      assert.equal(profileSnapshotId,'s');
      const text = messages.at(-1).content;
      const index = maxTokens === 3200 ? Number(text.match(/第 (\d+)\//)[1]) : 0;
      peak = Math.max(peak, ++active);
      runs++;
      setTimeout(() => {
        active--;
        if (failed && runs <= 2 && index === 2) {
          failed = false;
          for (const fn of errors) fn({requestId,error:'(429) 限流'});
          return;
        }
        if (!index) merged = text;
        else replies.push(index);
        for (const fn of done) fn({requestId,content:JSON.stringify({ plotSummary:'段落' + index + '结束', overview:'全书总结' })});
      }, index % 2 ? 15 : 5);
      return { started: true };
    },
  },
};
for (const [concurrency,rateLimit] of [[1,false],[2,false],[2,true]]) {
  active = peak = runs = 0;
  replies = [];
  failed = rateLimit;
  merged = '';
  let saved = false;
  const t = performance.now();
  await startFullAnalyzeJob({ project, sourceMode:'ref', concurrency, applyPatch:async (_,patch) => {
    saved = Boolean(patch(project).storyBrief);
  }});
  assert.equal(peak,concurrency);
  assert.equal(getProjectJobState(project.id,'full_analyze').error,null);
  assert.equal(saved,true);
  assert.equal(runs,17 + Number(rateLimit));
  assert.deepEqual([...merged.matchAll(/段落(\d+)结束/g)].map(m=>Number(m[1])),chunks.map(c=>c.index+1));
  assert.equal(replies.length,16);
  console.log('PASS', {concurrency,rateLimit,runs,ms:Math.round(performance.now()-t)});
}

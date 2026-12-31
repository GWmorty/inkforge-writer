import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const output = await build({
  stdin: {
    contents: [
      './src/types/research',
      './electron/researchStore',
      ...[
        'opening',
        'rankParser',
        'rankStats',
        'researchRunner',
        'topicBuilder',
        'textMetrics',
        'researchExport',
      ].map((x) => './src/utils/research/' + x),
    ]
      .map((f) => "export * from '" + f + "'")
      .join('\n'),
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const r = await import(
  'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].contents).toString('base64')
);
const store = new r.ResearchStore(mkdtempSync(join(tmpdir(), 'inkforge-test-')));
const rows = r.parseRanks(
  '书名,作者,题材,在读,简介\n春,李,悬疑,1万,"雪,山"\n秋,王,悬疑,2万,山',
  '甲',
  '新书',
);
assert.equal(rows[0].intro, '雪,山');
assert.equal(r.stats([...rows, ...rows])[0].median, 15000);
assert.equal(
  r.parseRanks('# 甲 · 新书\n### #1 春\n*李 · 悬疑 · 连载 · 10万字 · 3万收藏*', '乙', '月')[0]
    .author,
  '李',
);
assert.equal(r.parseRanks('[{"title":"月"}]', '乙', '月')[0].title, '月');
assert.throws(() => store.load('../evil'));
const opening = [1, 2, 3, 4]
  .map((n) => '第' + n + '章 标题！\n' + (n + '夜色笼罩山川。').repeat(40))
  .join('\n');
assert.equal(r.inspect(opening, 3).error, undefined);
assert.throws(() => r.selectedSource('只有简介', 3));
assert.throws(() => r.selectedSource(opening.replace('第2章', '第6章'), 3));
assert.throws(() => r.selectedSource(opening.replaceAll('2夜色', '1夜色'), 3));
assert.throws(() => r.selectedSource(opening.replaceAll('夜色', '\ue012\ue013'), 3));
assert.equal(r.quality('订阅本章'), '受限或付费章节');
assert.equal(r.quality('请输入验证码'), '页面需要验证');
assert.equal(r.quality('下载APP继续阅读'), '疑似截断');
assert.equal(r.quality('短文'), '正文过短或不完整');
assert.equal(r.parseChapters('第一章 初见\n第二章 夜\n' + opening).length, 4);
const book = Array.from(
  { length: 31 },
  (_, i) => '第' + (i + 1) + '章\n' + (i + '雨后的钟楼。').repeat(40),
).join('\n');
for (const n of [3, 10, 30]) assert.equal(r.parseChapters(r.selectedSource(book, n)).length, n);
const d = r.fresh('黄金三章');
d.chapterCount = 3;
d.source = r.selectedSource(opening, 3);
assert.ok(!d.source.includes('第4章'));
assert.equal(r.plan(d).length, 3);
const t = { title: '山', idea: '风', genre: '古风', tags: '山,海', evidence: '样本', risk: '长' };
const p = {
  opening: {
    start: '开篇',
    conflict: '冲突',
    conflictQuote: '夜色',
    promise: '期待',
    turns: ['转折'],
    questions: ['悬念'],
    technique: '借鉴',
  },
  report: '风起',
  anchor: '夜色',
  emotion: 3,
  hook: '远山',
  payoff: '风',
  clues: '月',
};
let done,
  calls = 0;
globalThis.window = {
  setTimeout,
  clearTimeout,
  inkforge: {
    onAiStreamError: () => () => {},
    onAiStreamChunk: () => () => {},
    onAiStreamDone: (f) => {
      done = f;
      return () => {};
    },
    startAiStream: async ({ requestId, messages }) => {
      calls++;
      const result = messages[0].content.includes('"topics"')
        ? { report: '分析', topics: [t, t] }
        : p;
      done({ requestId, content: JSON.stringify(result) });
      return { started: true };
    },
  },
};
const ctx = {
  profileId: 'mock',
  stream: () => {},
  signal: new AbortController().signal,
  save: async (a) => store.save(a),
};
await assert.rejects(
  r.analyze(d, {
    ...ctx,
    save: async (a) => {
      store.save(a);
      if (a.parts.length === 1) throw Error('pause');
    },
  }),
  /pause/,
);
assert.equal(store.load(d.id).parts.length, 1);
await r.analyze(store.load(d.id), ctx);
assert.equal(calls, 4);
assert.equal(store.load(d.id).parts[0].opening.conflict, '冲突');
assert.equal(store.load(d.id).parts[0].anchor, '夜色');
assert.equal(store.list()[0].complete, true);
assert.match(r.exported(store.load(d.id)), /远山/);
assert.equal(r.seed(t, '起点', '男频').platform, 'qidian');
store.delete(d.id);
assert.equal(store.list().length, 0);
for (const a of [
  { ...r.fresh('扫榜'), books: rows },
  { ...r.fresh('深度拆书', true), source: '夜色中东风起。'.repeat(20) },
]) {
  await r.analyze(a, ctx);
  assert.equal(store.load(a.id).topics.length, 2);
  store.delete(a.id);
}
async function simulate(outputs) {
  const budgets = [];
  globalThis.window.inkforge.startAiStream = async ({ requestId, maxTokens }) => {
    budgets.push(maxTokens);
    const response = outputs.shift();
    if (!response) throw Error('unexpected attempt');
    done({ requestId, ...response });
    return { started: true };
  };
  const a = { ...r.fresh('简介'), source: '介绍样本' };
  let error = '';
  try {
    await r.analyze(a, ctx);
  } catch (e) {
    error = e.message;
  }
  const record = store.load(a.id);
  store.delete(a.id);
  return { budgets, error, complete: record.complete };
}
const truncated = { finishReason: 'length', content: '{"report":"未写完' };
const invalid = { finishReason: 'stop', content: '{}' };
const success = {
  finishReason: 'stop',
  content: JSON.stringify({ report: '报告', topics: [t, t] }),
};
assert.deepEqual(await simulate([truncated, success]), {
  budgets: [8192, 16384],
  error: '',
  complete: true,
});
assert.deepEqual(await simulate([invalid, success]), {
  budgets: [8192, 8192],
  error: '',
  complete: true,
});
const failed = await simulate([truncated, truncated]);
assert.deepEqual(failed.budgets, [8192, 16384]);
assert.equal(failed.complete, false);
assert.match(failed.error, /截断/);
assert.match((await simulate([invalid, invalid])).error, /字段/);
console.log('PASS truncation retry, format retry, failure reporting');
console.log(
  'PASS import, stats, chapters, mock stream, resume, storage, export, wizard seed, market, short story',
);

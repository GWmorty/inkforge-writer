import { useMemo, useState } from 'react';
import { metrics, chunks } from '../../utils/research/textMetrics';
import type { Study, Part } from '../../types/research';

function position(body: string, quote: string) {
  const at = quote ? body.indexOf(quote) : -1;
  return at < 0 ? '未定位' : '第 ' + (body.slice(0, at).replace(/\s/g, '').length + 1) + ' 字';
}
function Findings({ p, body }: { p: Part; body: string }) {
  const o = p.opening;
  return (
    <div className="rs-findings">
      {o && (
        <>
          <strong>开篇切入</strong>
          <p>{o.start}</p>
          <strong>首次冲突 · {position(body, o.conflictQuote)}</strong>
          <p>{o.conflict}</p>
          <strong>期待与兑现</strong>
          <p>{o.promise}</p>
          <strong>爽点 · {o.turns.length}</strong>
          <p>{o.turns.join(' / ') || '未识别'}</p>
          <strong>悬念 · {o.questions.length}</strong>
          <p>{o.questions.join(' / ') || '未识别'}</p>
        </>
      )}
      <strong>章末钩子</strong>
      <p>{p.hook}</p>
      <strong>爽点与伏笔</strong>
      <p>
        {p.payoff} · {p.clues}
      </p>
      {o && (
        <>
          <strong>可迁移的技巧</strong>
          <p>{o.technique}</p>
        </>
      )}
      <details>
        <summary>详细分析</summary>
        <article>{p.report}</article>
      </details>
    </div>
  );
}
export function SideBySide({ study, index }: { study: Study; index: number }) {
  const parts = useMemo(() => chunks(study), [study.source, study.mode, study.chapterCount]);
  const body = parts[index]?.text || '';
  const p = study.parts[index];
  if (!p) return null;
  const quote = p.opening?.conflictQuote;
  const anchor = quote && body.includes(quote) ? quote : p.anchor;
  const at = anchor ? body.indexOf(anchor) : -1;
  return (
    <div className="rs-side">
      <small>{metrics(body)}</small>
      <small>字数和位置按非空白字符统计。爽点、冲突和悬念由模型判断。</small>
      <div className="rs-columns">
        <div>
          <strong>原文 · {p.title}</strong>
          <article>
            {at < 0 ? (
              body
            ) : (
              <>
                {body.slice(0, at)}
                <mark>{anchor}</mark>
                {body.slice(at + anchor.length)}
              </>
            )}
          </article>
        </div>
        <Findings p={p} body={body} />
      </div>
    </div>
  );
}
export function Comparison({ studies }: { studies: Study[] }) {
  const [chapter, pick] = useState(1);
  return (
    <>
      <h3>开篇对比 · {studies.length} 本</h3>
      {[1, 2, 3].map((n) => (
        <button key={n} aria-pressed={n === chapter} onClick={() => pick(n)}>
          第 {n} 章
        </button>
      ))}
      <div className="rs-columns rs-comparison">
        {studies.map((s) => {
          const batches = chunks(s);
          const matching = batches.filter((c) => !c.title.includes(' · 续') && c.title !== '序文')[
            chapter - 1
          ];
          const items = s.parts
            .map((p, i) => ({ p, b: batches[i] }))
            .filter(
              ({ b }) =>
                matching && b && (b === matching || b.title.startsWith(matching.title + ' · 续')),
            );
          return (
            <div key={s.id}>
              <h3>{s.name}</h3>
              <small>{new Date(s.date).toLocaleString()}</small>
              {items.length
                ? items.map(({ p, b }) => (
                    <div key={p.title}>
                      <strong>{p.title}</strong>
                      <small>{metrics(b.text)}</small>
                      <Findings p={p} body={b.text} />
                    </div>
                  ))
                : '该报告无对应章节'}
            </div>
          );
        })}
      </div>
    </>
  );
}

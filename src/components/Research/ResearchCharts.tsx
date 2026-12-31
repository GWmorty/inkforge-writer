import { useState } from 'react';
import type { Study } from '../../types/research';
import { SideBySide } from './Comparison';
import { stats } from '../../utils/research/rankStats';
export function ResearchCharts({ data: d }: { data: Study }) {
  const [index, pick] = useState(0);
  const [section, select] = useState('综合');
  const parts = d.parts,
    i = Math.min(index, parts.length - 1),
    p = parts[i];
  const x = (j: number) => 12 + (j * 576) / Math.max(1, parts.length - 1);
  const y = (n: number) => 75 - n * 7;
  const sections = d.report.split(/^##\s+/m).filter((s) => s.trim());
  return (
    <>
      {d.mode === '扫榜' &&
        stats(d.books).map((g) => (
          <div className="rs-bar" key={g.key}>
            <span>
              {g.key} · {g.count} 本 · {g.percent}%
            </span>
            <i style={{ width: g.percent + '%' }} />
            <small>
              指标中位 {g.median}　字数中位 {g.words}　{g.sample}
            </small>
          </div>
        ))}
      {d.mode === '黄金三章' && p && (
        <>
          <h3>黄金三章 · 原文对照</h3>
          {parts.map((a, j) => (
            <button key={j} aria-pressed={j === i} onClick={() => pick(j)}>
              {a.title}
            </button>
          ))}
          <SideBySide study={d} index={i} />
          <h3>综合拆解</h3>
        </>
      )}
      {sections.length > 1 && (
        <div className="rs-row">
          {['综合', ...sections.map((s) => s.split('\n')[0].slice(0, 18))].map((s, j) => (
            <button key={j} aria-pressed={s === section} onClick={() => select(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      <article>
        {section === '综合' ? d.report : sections.find((s) => s.startsWith(section)) || d.report}
      </article>
      {p && (
        <>
          <h3>{d.mode === '扫榜' ? '分批样本' : '章节节奏 · 情绪与爽点'}</h3>
          {d.mode !== '扫榜' && (
            <svg viewBox="0 0 600 170" width="100%">
              <path d="M10 75 H590" stroke="var(--border-strong)" />
              <polyline
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
                points={parts.map((a, j) => x(j) + ',' + y(a.emotion)).join(' ')}
              />
              {parts.map((a, j) => (
                <g key={j} onClick={() => pick(j)} style={{ cursor: 'pointer' }}>
                  <title>{a.title + ' · ' + a.emotion + ' ' + a.payoff}</title>
                  <circle
                    cx={x(j)}
                    cy={y(a.emotion)}
                    r={i === j ? 6 : 3}
                    fill={i === j ? 'var(--fanfic)' : 'var(--accent)'}
                  />
                  <rect
                    x={x(j) - 2}
                    y="151"
                    width="4"
                    height="10"
                    fill={/^(无|未知|未见)/.test(a.payoff) ? 'transparent' : 'var(--article)'}
                  />
                </g>
              ))}
            </svg>
          )}
          <select value={i} onChange={(e) => pick(+e.target.value)}>
            {parts.map((a, j) => (
              <option key={j} value={j}>
                {j + 1} · {a.title}　{a.emotion}
              </option>
            ))}
          </select>
          {d.mode !== '黄金三章' &&
            (d.mode === '深度拆书' ? (
              <SideBySide study={d} index={i} />
            ) : (
              <article>{p.report}</article>
            ))}
          <p>依据 · {p.anchor}</p>
          <details>
            <summary>钩子、爽点与伏笔时间轴</summary>
            {parts.map((a, j) => (
              <button key={j} onClick={() => pick(j)}>
                {a.title}　{a.hook} / {a.payoff} / {a.clues}
              </button>
            ))}
          </details>
        </>
      )}
    </>
  );
}

import { useMemo, useState } from 'react';
import { BookOpen, Download, FileUp, CheckCircle2, TriangleAlert } from 'lucide-react';
import type { Book, Study } from '../../types/research';
import {
  inspect,
  decodeDrop,
  serialize,
  parseChapters,
  type TrialResult,
} from '../../utils/research/opening';
import { metrics } from '../../utils/research/textMetrics';
import type { Ask } from './ResearchConfirm';
type Props = {
  ask: Ask;
  title: string;
  name: (t: string) => void;
  book?: Book;
  url: string;
  link: (url: string) => void;
  source: string;
  text: (s: string) => void;
  short: boolean;
  mode: Study['mode'];
  count: number;
  work: (label: string, fn: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  note: (s: string) => void;
  start: (signal: AbortSignal) => Promise<void>;
};
export function OpeningPanel({
  title,
  name,
  book,
  url,
  link,
  source,
  text,
  short,
  mode,
  count,
  ask,
  work,
  note,
  start,
}: Props) {
  const [slot, select] = useState(0);
  const [editing, edit] = useState<string>();
  const checked = useMemo(() => inspect(count ? source : '', count), [source, count]);
  const measurements = useMemo(() => metrics(source), [source]);
  const api = window.inkforge!;
  const preview = checked.rows[slot - 1]?.chapter;
  const isIntro = mode === '简介';
  const startLabel =
    mode === '黄金三章' ? '开始拆解黄金三章' : mode === '深度拆书' ? '开始深度拆书' : '分析作品简介';
  const canTry = !!url.trim() && !short && !isIntro;
  function change(v: string) {
    if (!slot) {
      text(v);
      return;
    }
    const all = parseChapters(source);
    const single = parseChapters(v);
    if (single.length > 1 || (single.length === 1 && single[0].no !== slot)) {
      note('单章框只接受当前章，粘贴整本请切换到全部原文。');
      return;
    }
    while (all.length < slot)
      all.push({ no: all.length + 1, title: '第' + (all.length + 1) + '章', body: '' });
    edit(single[0]?.body ?? v);
    const old = all[slot - 1];
    all[slot - 1] = single[0] || {
      no: slot,
      title: old.title,
      body: v,
    };
    text(all.map((c) => c.title + '\n' + c.body).join('\n\n'));
  }
  async function applyFile(fileName: string, content: string) {
    if (!content.trim()) throw Error('文件为空');
    if (
      source.trim() &&
      !(await ask({
        title: '导入新文件？',
        message: fileName + ' 将替换当前输入，历史报告会保留。',
        action: '替换输入',
      }))
    )
      return;
    const match = content.slice(0, 600).match(/《([^》\n]{1,60})》/);
    const fileTitle =
      match?.[1] ||
      fileName
        .replace(/\.(txt|md|markdown)$/i, '')
        .replace(/^\s*《|》.*$/g, '')
        .trim();
    if (
      book &&
      !fileName.includes(book.title) &&
      !content.slice(0, 600).includes(book.title) &&
      !(await ask({
        title: '书名不匹配',
        message: '文件中没有找到《' + book.title + '》，请确认是否用于当前作品。',
        action: '仍然导入',
      }))
    )
      return;
    if (!book) name(fileTitle);
    select(0);
    text(content);
    note('已导入 ' + fileName + '，请核对篇名和章节范围。');
  }
  async function trial(signal: AbortSignal) {
    const r = (await api.research('trial', url.trim())) as TrialResult;
    signal.throwIfAborted();
    if (
      r.chapters.length &&
      (!source.trim() ||
        (await ask({
          title: '替换当前正文？',
          message:
            '本次读取了 ' +
            r.chapters.length +
            ' / 3 章。确认后会替换输入框中的全部正文。' +
            r.reason,
          action: '使用试读正文',
        })))
    ) {
      text(serialize(r.chapters));
      select(0);
    }
    note(
      '已读取 ' +
        r.chapters.length +
        ' / 3 章。' +
        (r.reason
          ? r.reason + ' 请打开官方阅读页核对，或补充有权使用的正文。'
          : '请预览并确认正文后开始拆解。'),
    );
  }
  return (
    <section
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.currentTarget.closest('fieldset')?.disabled) return;
        const f = e.dataTransfer.files[0];
        if (f)
          void work('读取文件', async () => {
            if (!/\.(txt|md|markdown)$/i.test(f.name)) throw Error('请拖入 TXT 或 Markdown 文件');
            const content = decodeDrop(await f.arrayBuffer());
            await applyFile(f.name, content);
          });
      }}
    >
      <h3>
        {short ? '短篇' : '长篇'} · {count ? '前 ' + count + ' 章' : mode}
      </h3>
      <input placeholder="作品名称" value={title} onChange={(e) => name(e.target.value)} />
      {book && (
        <details className="rs-detail">
          <summary>
            作品详情 · {book.platform}　{book.author}
          </summary>
          <small>
            {book.board}　{book.genre}　{book.tags}　{book.words}　{book.heat}
          </small>
          <article>{book.intro || '暂无简介'}</article>
        </details>
      )}
      <input
        placeholder="官方作品详情链接（可选）"
        value={url}
        onChange={(e) => link(e.target.value)}
      />
      {!short && !isIntro && (
        <button
          className="rs-primary"
          disabled={!canTry}
          onClick={() => void work('正在核对目录与公开试读章节', trial)}
        >
          <Download size={14} />
          获取前三章试读
        </button>
      )}
      <button
        disabled={!url.trim()}
        onClick={() =>
          void work('打开阅读器', async () => {
            await api.research('reader', url.trim());
          })
        }
      >
        <BookOpen size={14} />
        官方阅读页
      </button>
      <button
        onClick={() =>
          void work('导入', async () => {
            const f = await api.importTextFile();
            if (f) await applyFile(f.fileName, f.content);
          })
        }
      >
        <FileUp size={14} />
        导入文件
      </button>
      <small>
        {isIntro
          ? '只分析简介，不推断正文。'
          : '可拖入 TXT 或 Markdown。仅获取公开试读前三章，更长范围请导入本地原文。'}
      </small>
      {count > 0 && (
        <>
          <div className="rs-check-list">
            <strong className="rs-check-head">
              正文核对 · {checked.rows.filter((r) => !r.error).length} / {count} 章通过
            </strong>
            {checked.rows.map(({ chapter: c, error }, i) => {
              const ok = !error;
              return (
                <div key={i} className={'rs-check-row' + (ok ? ' ok' : '')}>
                  {ok ? <CheckCircle2 size={15} /> : <TriangleAlert size={15} />}
                  <span className="rs-check-no">第 {i + 1} 章</span>
                  {c?.title && <span className="rs-check-title">{c.title}</span>}
                  <small className={ok ? 'rs-check-status' : 'rs-warning rs-check-status'}>
                    {ok ? '已通过检查 · ' + (c?.body ?? '').replace(/\s/g, '').length + ' 字' : error}
                  </small>
                  <button
                    aria-pressed={slot === i + 1}
                    onClick={() => {
                      if (source.trim() && !checked.total) {
                        note('当前文本缺少独立章节标题，请在全部原文中补上“第1章”等标题。');
                        return;
                      }
                      edit(undefined);
                      select(i + 1);
                    }}
                  >
                    预览
                  </button>
                </div>
              );
            })}
          </div>
          <button aria-pressed={!slot} onClick={() => select(0)}>
            全部原文 · 识别 {checked.total} 章
          </button>
          {slot > 0 && <small>正在编辑第 {slot} 章 · 粘贴本章正文即可</small>}
        </>
      )}
      <details className="rs-ws-source" open={!!checked.error}>
        <summary>查看 / 编辑原文</summary>
        <textarea
          className="rs-source rs-input"
          value={slot ? (editing ?? preview?.body ?? '') : source}
          onChange={(e) => change(e.target.value)}
          placeholder={
            isIntro
              ? '粘贴简介'
              : slot
                ? '粘贴当前章正文'
                : '粘贴正文，章节标题独立成行，如“第一章 初遇”'
          }
        />
        <small>{slot ? metrics(preview?.body || '') : measurements}</small>
        {count > 0 && checked.error && (
          <small className="rs-warning">{checked.error}，请补齐后再分析。</small>
        )}
      </details>
      <button
        className="rs-primary"
        disabled={!source.trim() || !!checked.error}
        onClick={() => void work('拆解中', start)}
      >
        {startLabel}
      </button>
    </section>
  );
}

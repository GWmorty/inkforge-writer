import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { FilePlus2, Trash2, BookOpen, Pause } from 'lucide-react';
import type { ModelProfile } from '../../types/ai';
import type { PromptPreset } from '../../types/prompts';
import type { Topic } from '../../types/research';
import {
  buildGlobalPreferenceBlock,
  getPromptFlowCategory,
  type DefaultPromptsByAction,
  type GlobalWritingPreference,
} from '../../utils/promptIO';
import type { Ask } from './ResearchConfirm';
import { cancelTask, getBackgroundJobsSnapshot, subscribeBackgroundJobs } from '../../utils/backgroundJobs';
import {
  changeMode, countParts, estimate, getLibrary, importBooks, openLibrary, removeBook,
  removeReport, selectBooks, studyLibrary, subscribeLibrary, isImporting,
} from '../../utils/research/localLibrary';

export function LocalLibrary({
  profile,
  configure,
  ask,
  launch,
  presets = [],
  defaultPromptsByAction,
  globalWritingPref,
  onOpenPromptManager,
}: {
  profile: ModelProfile | null;
  configure: () => void;
  ask: Ask;
  launch: (topic: Topic) => void;
  presets?: PromptPreset[];
  defaultPromptsByAction?: DefaultPromptsByAction;
  globalWritingPref?: GlobalWritingPreference;
  onOpenPromptManager?: () => void;
}) {
  const { books, reports, mode } = useSyncExternalStore(subscribeLibrary, getLibrary);
  const jobs = useSyncExternalStore(subscribeBackgroundJobs, getBackgroundJobsSnapshot);
  const job = jobs.find(j => j.key === 'local-library');
  const [ready, setReady] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const [direction, setDirection] = useState('');
  const [index, setIndex] = useState(0);
  const [manualPresetId, setManualPresetId] = useState<string | null>(null);
  const researchPresets = presets.filter((p) => getPromptFlowCategory(p) === 'research');
  const defaultResearchId =
    defaultPromptsByAction?.research ?? researchPresets[0]?.id ?? '';
  const activePresetId = manualPresetId ?? defaultResearchId;
  const activeResearchPreset =
    activePresetId === '__none__'
      ? null
      : researchPresets.find((p) => p.id === activePresetId) ?? null;
  const input = useRef<HTMLInputElement>(null);
  const report = reports[index];
  const plan = estimate(direction, profile?.model ?? '');
  const selected = plan.books.length;
  const importing = useSyncExternalStore(subscribeLibrary, isImporting);
  const busy = importing || working || !!job?.running || !ready;
  useEffect(() => {
    void openLibrary().then(() => setReady(true), err => setMessage(String(err)));
  }, []);
  const perform = async (action: () => Promise<void>) => {
    if (busy) return;
    setWorking(true);
    setMessage('');
    try { await action(); }
    catch (err) { setMessage(String(err)); }
    finally { setWorking(false); }
  };
  const start = () => perform(async () => {
    if (!profile) return configure();
    if (!(await ask({
      title: '确认批量研读', action: '开始研读',
      message: '将向 ' + profile.name + '（' + profile.model + '）发送 ' + selected + ' 本书的' +
        (mode === 'full' ? '分段正文' : '首、中、尾样本') + '或已保存笔记，以及创作要求。预计 ' +
        plan.calls + ' 次模型调用，格式异常可能再重试一次。使用云端模型会将材料发给对应服务商，可能产生费用。请确认有权使用这些材料。',
    }))) return;
    setIndex(0);
    const extraPrompt = [
      activeResearchPreset?.systemPrompt?.trim() ?? '',
      buildGlobalPreferenceBlock(globalWritingPref, 'research').trim(),
    ]
      .filter(Boolean)
      .join('\n\n');
    await studyLibrary(profile.id, profile.model, direction, extraPrompt || undefined);
  });
  return (
    <div className="rs-layout rs-batch">
      <section>
        <h3>本地书库</h3>
        <p>每个文件作为一本书。支持 UTF-8、GBK 编码的 TXT、Markdown，按内容去重。</p>
        <input ref={input} type="file" style={{ display: 'none' }} multiple accept=".txt,.md,.markdown"
          onChange={e => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = '';
            if (files.length) void perform(() => importBooks(files, setMessage));
          }} />
        <button className="rs-primary" disabled={busy} onClick={() => input.current?.click()}>
          <FilePlus2 size={15} />{importing ? '正在导入…' : '批量导入'}
        </button>
        <button disabled={busy || !books.length} onClick={() => void perform(() => selectBooks(selected !== books.length))}>
          {selected && selected === books.length ? '取消全选' : '全选'}
        </button>
        <small>已选 {selected} / {books.length} 本</small>
        {message && <p role="status">{message}</p>}
        {books.map(b => {
          const note = b.notes[mode];
          return <div className="batch-book" key={b.id}>
            <div className="rs-row">
              <input type="checkbox" checked={b.selected} disabled={busy} aria-label={'选择' + b.title}
                onChange={() => void perform(() => selectBooks(!b.selected, b.id))} />
              <strong>{b.title}</strong>
              <button disabled={busy} title="移除本地副本" aria-label={'移除' + b.title} onClick={() => void perform(async () => {
                if (await ask({ title: '移除《' + b.title + '》？', message: '删除书库副本和该书笔记，保留原文件及已生成的综合报告。', action: '移除', danger: true })) await removeBook(b.id);
              })}><Trash2 size={14} /></button>
            </div>
            <small>{b.size.toLocaleString()} 字 · {note?.done ?? 0}/{countParts(b, mode)} 段</small>
            {note && <details><summary>查看笔记 · {note.model}</summary><p>{note.summary}</p></details>}
          </div>;
        })}
      </section>
      <section>
        <h3>综合研读</h3>
        <p>原文副本与笔记保存在本机。导入不会调用模型。选择范围后，系统会复用同一范围的已读笔记。</p>
        <button aria-pressed={mode === 'sample'} disabled={busy} onClick={() => void perform(() => changeMode('sample'))}>快速取样</button>
        <button aria-pressed={mode === 'full'} disabled={busy} onClick={() => void perform(() => changeMode('full'))}>全文研读</button>
        <p>{mode === 'sample' ? '每本最多读 12,000 字，长文各取首、中、尾 4,000 字。' : '每 12,000 字读一段，逐段更新笔记。长篇可能产生较高费用。'}</p>
        {researchPresets.length > 0 && (
          <div className="flow-prompt-bar">
            <span className="flow-prompt-label">研读视角</span>
            <select
              className="text-input-sm"
              value={activeResearchPreset?.id ?? '__none__'}
              disabled={busy}
              onChange={(e) => setManualPresetId(e.target.value)}
              aria-label="选择批量研读提示词模板"
            >
              <option value="__none__">仅内置研读规则</option>
              {researchPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {defaultPromptsByAction?.research === p.id ? '（默认）' : ''}
                </option>
              ))}
            </select>
            {onOpenPromptManager && (
              <button
                type="button"
                className="btn-ghost-sm"
                disabled={busy}
                onClick={onOpenPromptManager}
                title="管理研读提示词与全局创作偏好"
              >
                管理
              </button>
            )}
          </div>
        )}
        <textarea rows={4} value={direction} disabled={busy} maxLength={2000} aria-label="创作要求"
          placeholder="创作要求（可选），例如都市悬疑，重点研究章尾悬念，避免重生设定"
          onChange={e => setDirection(e.target.value)} />
        <p>{profile?.model || '请配置分析模型'} · 预计 {selected ? plan.calls : 0} 次调用</p>
        {job?.running ? <>
          <p role="status">{job.stage}</p>
          {job.progress && <progress value={job.progress.done} max={job.progress.total} />}
          <button onClick={() => cancelTask(job.key)}><Pause size={14} />暂停研读</button>
        </> : <button className="rs-primary" disabled={busy || !selected} onClick={start}>
          <BookOpen size={15} />{profile ? '研读并生成方案' : '配置分析模型'}
        </button>}
        {!job?.running && (job?.error || job?.banner) && <p role="status">{job.error || job.banner}</p>}
        {reports.length > 0 && <>
          <h3>历史报告</h3>
          {reports.map((r, i) => <button key={r.date} aria-pressed={index === i} onClick={() => setIndex(i)}>
            {r.titles.length} 本 · {new Date(r.date).toLocaleString()}
          </button>)}
        </>}
      </section>
      <section>
        {!report ? <div className="rs-empty"><BookOpen size={34} /><h3>从多本书提炼写作规律</h3>
          <p>勾选书籍后生成跨书分析与三个原创选题。确认方案后可以直接进入开书向导。</p></div> : <>
          <h3>写作规律与题材差异</h3>
          <small>{report.model} · {report.mode === 'full' ? '全文' : '取样'} · {report.titles.length} 本</small>
          <details><summary>研读来源及要求</summary>{report.titles.join('、')}<p>{report.direction}</p></details>
          <p>{report.rules}</p>
          {report.topics.map((topic, i) => <div className="rs-topic" key={i}>
            <h3>{topic.title}</h3><small>{topic.genre} · {topic.tags}</small>
            <p>{topic.idea}</p><p>借鉴规律 · {topic.evidence}</p><p>风险 · {topic.risk}</p>
            <button className="rs-primary" onClick={() => launch(topic)}>使用此选题建书</button>
          </div>)}
          <button disabled={busy} onClick={() => void perform(async () => {
            if (await ask({ title: '删除这份报告？', message: '本地书籍和逐书笔记会保留。', action: '删除', danger: true })) {
              await removeReport(index);
              setIndex(0);
            }
          })}>删除报告</button>
        </>}
      </section>
    </div>
  );
}

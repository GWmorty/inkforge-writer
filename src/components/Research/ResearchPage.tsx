import { useState, useRef, useEffect } from 'react';
import { Radar, BookOpen, Star, History } from 'lucide-react';
import {
  boards,
  fresh,
  type Book,
  type Study,
  type Summary,
  type Topic,
} from '../../types/research';
import type { AiSettings } from '../../types/ai';
import type { WizardDraftState } from '../../types/bookCreation';
import { parseRanks } from '../../utils/research/rankParser';
import { numberOf, summary, unique, identity } from '../../utils/research/rankStats';
import { selectedSource, quality } from '../../utils/research/opening';
import { useResearchConfirm } from './ResearchConfirm';
import { loadWizardDraft } from '../../utils/briefBuilder';
import { OpeningPanel } from './OpeningPanel';
import { Comparison } from './Comparison';
import { metrics } from '../../utils/research/textMetrics';
import { analyze, develop, plan } from '../../utils/research/researchRunner';
import { exported } from '../../utils/research/researchExport';
import { seed } from '../../utils/research/topicBuilder';
import { ResearchCharts } from './ResearchCharts';
import '../../styles/research.css';

const tabs = ['扫榜选材', '拆解爆款', '选题收藏', '历史记录'];
const techniques = [
  '开篇结构',
  '爽点节奏',
  '冲突升级',
  '悬念设计',
  '成长机制',
  '情绪控制',
  '章末钩子',
  '叙述风格',
];
const load = async (id: string) => (await window.inkforge!.research('load', id)) as Study;
const toggle = (a: string[], v: string) => (a.includes(v) ? a.filter((x) => x !== v) : [...a, v]);
type Props = {
  visible: boolean;
  settings: AiSettings;
  configure: () => void;
  launch: (s: Partial<WizardDraftState>) => void;
};

export function ResearchPage({ visible, settings, configure, launch }: Props) {
  const { ask, modal, pending } = useResearchConfirm(visible);
  const [tab, go] = useState(0),
    [short, len] = useState(false),
    [channel, setChannel] = useState('全部');
  const [selected, choose] = useState<string[]>([]),
    [limit, setLimit] = useState(30);
  const [platform, setPlatform] = useState('起点'),
    [board, setBoard] = useState('手动导入');
  const [raw, paste] = useState(''),
    [books, list] = useState<Book[]>([]),
    [query, search] = useState(''),
    [sort, order] = useState('排名');
  const [title, name] = useState(''),
    [source, text] = useState(''),
    [mode, setMode] = useState<Study['mode']>('黄金三章');
  const [brief, describe] = useState(''),
    [direction, direct] = useState(''),
    [selectedTips, tips] = useState(techniques.slice(0, 4));
  const [records, index] = useState<Summary[]>([]),
    [data, show] = useState<Study>(),
    [message, note] = useState('');
  const [busy, status] = useState(''),
    [live, stream] = useState(''),
    controller = useRef<AbortController | null>(null),
    livePendingRef = useRef<string | null>(null),
    liveTimerRef = useRef<number | null>(null);
  const clearLiveThrottle = () => {
    if (liveTimerRef.current !== null) {
      window.clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    livePendingRef.current = null;
  };
  const throttledStream = (next: string) => {
    livePendingRef.current = next;
    if (liveTimerRef.current !== null) return;
    liveTimerRef.current = window.setTimeout(() => {
      liveTimerRef.current = null;
      if (livePendingRef.current !== null) {
        const value = livePendingRef.current;
        livePendingRef.current = null;
        stream(value);
      }
    }, 120);
  };
  useEffect(() => {
    return () => {
      clearLiveThrottle();
    };
  }, []);
  const profile =
    settings.profiles.find((p) => p.id === settings.analysisProfileId) ||
    settings.profiles.find((p) => p.id === settings.activeProfileId);
  const api = window.inkforge!;
  const refresh = async () => index((await api.research('list')) as Summary[]);
  useEffect(() => {
    if (visible && api) void refresh().catch((e) => note(String(e)));
  }, [visible]);
  const [book, setBook] = useState<Book>();
  const [url, link] = useState('');
  const [intro, setIntro] = useState('');
  const [depth, setDepth] = useState(0);
  const [compare, setCompare] = useState<Study[]>([]);
  const count = short ? 0 : mode === '黄金三章' ? 3 : mode === '深度拆书' ? depth : 0;
  if (!visible) return null;
  const options = Object.keys(boards).filter(
    (k) =>
      short === k.startsWith('点众') &&
      (channel === '全部' || !/[男女]频/.test(k) || k.includes(channel)),
  );
  const filtered = books
    .filter((b) =>
      [b.title, b.genre, b.author, b.tags, b.platform, b.intro].join(' ').includes(query.trim()),
    )
    .sort((a, b) =>
      sort === '排名' ? a.rank - b.rank : (numberOf(b.words) || 0) - (numberOf(a.words) || 0),
    );
  async function work(label: string, fn: (signal: AbortSignal) => Promise<void>) {
    if (controller.current) return;
    const c = new AbortController();
    controller.current = c;
    status(label);
    note('');
    try {
      await fn(c.signal);
    } catch (e) {
      note(
        c.signal.aborted
          ? '已停止，完成的批次可从历史记录继续。'
          : e instanceof Error
            ? e.message
            : String(e),
      );
    } finally {
      clearLiveThrottle();
      controller.current = null;
      status('');
      stream('');
    }
  }
  async function save(d: Study) {
    await api.research('save', d.parts.length ? { ...d, source: '' } : d);
    show(d);
    await refresh();
  }
  async function favorite(item: Book | Topic) {
    const d = fresh('author' in item ? '作品' : '选题', data?.short ?? short);
    if ('author' in item) d.books = [item];
    else d.topics = [item];
    await api.research('save', { ...d, name: item.title, complete: true });
    await refresh();
    note('已收藏《' + item.title + '》');
  }
  function add(rows: Book[]) {
    list((old) =>
      Array.from(
        new Map([...old, ...rows.slice(0, limit)].map((b) => [identity(b) + b.board, b])).values(),
      ),
    );
    search('');
    show(undefined);
  }
  async function collect(signal: AbortSignal) {
    const notes: string[] = [];
    for (const key of selected.filter((k) => options.includes(k))) {
      signal.throwIfAborted();
      status('正在采集 ' + key);
      try {
        const rows = (await api.research('collect', key)) as Book[];
        signal.throwIfAborted();
        add(rows);
        notes.push(key + ' 读取 ' + Math.min(limit, rows.length) + ' 条');
      } catch (e) {
        if (signal.aborted) throw e;
        notes.push(key + ' 未采到，已排除。可手动导入。' + String(e));
      }
    }
    note(notes.join('\n'));
  }
  async function start(signal: AbortSignal, resume?: Study) {
    if (!profile) {
      configure();
      return;
    }
    let d = resume;
    if (!d) {
      d = fresh(tab === 0 ? '扫榜' : mode, short);
      d.name =
        tab === 0
          ? [...new Set(filtered.map((b) => b.platform))].join('、') +
            ' · ' +
            unique(filtered).length +
            ' 本'
          : title.trim() || '未命名作品';
      d.brief = channel + ' / ' + brief;
      if (tab === 0) {
        if (!filtered.length) throw Error('请先采集或导入榜单');
        d.books = filtered;
        d.scope = JSON.stringify([
          short,
          channel,
          query,
          limit,
          [...new Set(filtered.map((b) => b.platform + ' · ' + b.board))].sort(),
        ]);
        let previous: Study | undefined;
        for (const rec of records.filter((r) => r.mode === '扫榜' && r.complete)) {
          const old = await load(rec.id);
          if (old.scope === d.scope) {
            previous = old;
            break;
          }
        }
        d.brief +=
          '\n' +
          (previous ? '上期 ' + new Date(previous.date).toLocaleString() : '单期样本') +
          '\n' +
          summary(filtered, previous?.books);
      } else {
        d.source = mode === '简介' ? intro.trim() : selectedSource(source, count);
        if (mode !== '简介' && !count && quality(d.source)) throw Error(quality(d.source));
        if (mode !== '简介' && book?.intro && d.source.trim() === book.intro.trim())
          throw Error('只有作品简介，请提供章节正文');
        d.chapterCount = count;
        d.origin = url;
        if (book) d.books = [book];
        if (count) d.brief += ' · 前' + count + '章';
        if (mode === '简介' && d.source.length > 9000)
          throw Error('简介过长，请切换深度拆书或缩短至 9000 字以内。');
        if (d.source.length < 10) throw Error('请先粘贴或导入足够的文本');
        d.brief +=
          '\n' +
          metrics(
            plan(d)
              .map((c) => c.text)
              .join('\n'),
          );
      }
    }
    if (d.mode === '黄金三章' && !d.chapterCount) selectedSource(d.source, 3);
    const tasks = plan(d);
    const calls =
      d.mode === '简介' || (d.mode === '扫榜' && tasks.length === 1)
        ? 1
        : tasks.length - d.parts.length + 1;
    const action = d.parts.length ? '继续分析' : d.mode === '扫榜' ? '分析榜单' : '开始拆解';
    const scope =
      d.mode === '扫榜' ? '筛选后的样本' : d.mode === '简介' ? '作品简介' : '所选正文和分析摘要';
    if (
      !(await ask({
        title: d.mode === '扫榜' ? '确认榜单分析' : '确认拆解 · ' + d.mode,
        action,
        message:
          '将创作偏好、' +
          scope +
          '发送给以上模型。' +
          (d.chapterCount ? '仅保存并分析所选范围。' : ''),
        analysis: {
          name: d.name,
          profile: profile.name,
          model: profile.model,
          tasks,
          calls,
          done: d.parts.length,
        },
      }))
    )
      return;
    signal.throwIfAborted();
    await analyze(
      { ...d, model: profile.name + ' / ' + profile.model },
      { profileId: profile.id, modelName: profile.model, signal, stream: throttledStream, save, onRetry: note },
    );
    note('分析完成，已保存至历史记录。');
  }
  async function deepen(signal: AbortSignal, d: Study) {
    if (!profile) {
      configure();
      return;
    }
    if (
      !(await ask({
        title: '生成原创方案',
        message:
          '将选题、报告摘要与创作方向发送给「' + profile.name + ' · ' + profile.model + '」。',
        action: '生成方案',
      }))
    )
      return;
    const topics = await develop(d, selectedTips.join('、') + ' ' + direction, {
      profileId: profile.id,
      modelName: profile.model,
      signal,
      onRetry: note,
      stream: throttledStream,
      save,
    });
    await save({ ...fresh('选题', d.short), name: topics[0].title, topics, complete: true });
    note('已生成原创方案。');
    go(2);
  }
  function row(b: Book) {
    return (
      <div key={identity(b) + b.board} className="rs-list-item">
        <details>
          <summary>
            <strong>
              {b.rank}　{b.title}
            </strong>
            　{b.author}
            <small>
              {b.platform} · {b.board}　{b.genre}　{b.words}　{b.heat}　{b.status}
            </small>
          </summary>
          <p>
            {b.tags} {b.intro || '暂无简介，可在拆解页补充。'}
          </p>
          <button onClick={() => void work('收藏', () => favorite(b))}>收藏作品</button>
        </details>
        <button
          onClick={async () => {
            if (
              (source || (intro && intro !== book?.intro)) &&
              !(await ask({
                title: '切换到《' + b.title + '》？',
                message: '当前拆解页的输入会被替换，已保存的历史报告会保留。',
                action: '切换作品',
              }))
            )
              return;
            if (data && short !== data.short && books.length && !(await changeLength())) return;
            name(b.title);
            setPlatform(b.platform);
            if (data && short !== data.short) {
              len(data.short);
              list([]);
              choose([]);
            }
            setBook(b);
            link(b.url);
            setIntro(b.intro);
            text('');
            setDepth(0);
            setMode((data?.short ?? short) ? '深度拆书' : '黄金三章');
            go(1);
            show(undefined);
            note('已选《' + b.title + '》。简介和正文独立保存，请获取试读或导入正文。');
          }}
        >
          {(data?.short ?? short) ? '去拆解' : '黄金三章'}
        </button>
      </div>
    );
  }
  const changeLength = () =>
    ask({
      title: '切换篇幅？',
      message: '当前待分析的榜单会被清空，收藏和历史记录会保留。',
      action: '清空并切换',
      danger: true,
    });
  const history = records.filter((r) => ['作品', '选题'].includes(r.mode) === (tab === 2));
  return (
    <main className="research">
      <nav>
        {tabs.map((t, i) => {
          const Icon = [Radar, BookOpen, Star, History][i];
          return (
            <button
              key={t}
              disabled={!!busy}
              aria-pressed={tab === i}
              onClick={() => {
                go(i);
                show(undefined);
                note('');
              }}
            >
              <Icon size={15} />
              {t}
            </button>
          );
        })}
        <button
          className="rs-model"
          disabled={!!busy}
          title={busy ? '拆解进行中，请先点击「暂停 / 停止」再修改模型配置' : '配置分析模型'}
          onClick={configure}
        >
          {profile?.name || '配置分析模型'}
        </button>
      </nav>
      {message && (
        <div className="rs-message" role="status">
          {message}
        </div>
      )}
      {modal}
      {busy && !pending && (
        <div className="rs-message">
          {busy}　{data && !data.complete ? '已保存 ' + data.parts.length + ' 批' : ''}
          <button
            onClick={() => {
              controller.current?.abort();
              void api.research('stop');
            }}
          >
            暂停 / 停止
          </button>
          {live && <article>{live.slice(-420)}</article>}
        </div>
      )}
      <fieldset disabled={!!busy} className={'rs-layout ' + (tab > 1 ? 'rs-library' : '')}>
        {tab < 2 && (
          <section>
            <h3>创作定位</h3>
            {['长篇', '短篇'].map((s, i) => (
              <button
                key={s}
                aria-pressed={short === !!i}
                onClick={async () => {
                  if (short === !!i) return;
                  if (books.length && !(await changeLength())) return;
                  len(!!i);
                  choose([]);
                  list([]);
                  show(undefined);
                  setMode(i ? '深度拆书' : '黄金三章');
                  setDepth(0);
                  setPlatform(i ? '点众' : '起点');
                }}
              >
                {s}
              </button>
            ))}
            <select value={channel} onChange={(e) => setChannel(e.target.value)}>
              {['全部', '男频', '女频'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <textarea
              placeholder="题材方向、计划字数、擅长素材、征稿要求…"
              value={brief}
              onChange={(e) => describe(e.target.value)}
            />
            {tab === 0 ? (
              <>
                <h3>公开榜单</h3>
                {options.map((k) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={selected.includes(k)}
                      onChange={() => choose(toggle(selected, k))}
                    />
                    {k}
                  </label>
                ))}
                <label>
                  每榜上限{' '}
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={limit}
                    onChange={(e) => setLimit(Math.min(200, Math.max(1, +e.target.value)))}
                  />
                </label>
                <button
                  className="rs-primary"
                  disabled={!options.some((k) => selected.includes(k))}
                  onClick={() => void work('采集', collect)}
                >
                  开始扫榜
                </button>
                <small>频道仅筛选已标频道的榜单。顺序按页面采样，混合页和书库不代表热度榜。</small>
              </>
            ) : (
              <>
                <h3>拆解范围</h3>
                {(short ? ['简介', '深度拆书'] : ['简介', '黄金三章', '深度拆书']).map((s) => (
                  <button
                    key={s}
                    aria-pressed={mode === s}
                    onClick={() => {
                      if (mode !== s) {
                        setMode(s as Study['mode']);
                        show(undefined);
                      }
                    }}
                  >
                    {s}
                  </button>
                ))}
                {!short && mode === '深度拆书' && (
                  <select
                    value={depth}
                    onChange={(e) => {
                      setDepth(+e.target.value);
                      show(undefined);
                    }}
                  >
                    <option value={0}>所有导入正文</option>
                    <option value={10}>前 10 章</option>
                    <option value={30}>前 30 章</option>
                  </select>
                )}
                <small>
                  简介与正文分开保留。黄金三章需核对连续的第 1 至 3
                  章。正文通过检查后仍请预览，避免误取。
                </small>
              </>
            )}
          </section>
        )}
        {tab === 0 && (
          <section>
            <h3>榜单样本 · {unique(filtered).length} 本</h3>
            <details open={!books.length}>
              <summary>粘贴、手动添加或导入文件</summary>
              <div className="rs-row">
                <input
                  list="rs-platforms"
                  placeholder="平台"
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                />
                <input
                  placeholder="榜单"
                  value={board}
                  onChange={(e) => setBoard(e.target.value)}
                />
              </div>
              <datalist id="rs-platforms">
                {['起点', '番茄', '七猫', '晋江', '刺猬猫', '知乎盐言', '黑岩', '点众'].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </datalist>
              <textarea
                value={raw}
                onChange={(e) => paste(e.target.value)}
                placeholder={
                  '每行一本，可只填书名\n书名,作者,题材,热度,简介,字数,标签\n支持表头、制表符及 oh-story 榜单'
                }
              />
              <button
                onClick={() =>
                  void work('导入', async () => {
                    const f = await api.importTextFile();
                    if (f) paste(f.content);
                  })
                }
              >
                选择文件
              </button>
              <button
                disabled={!raw.trim()}
                onClick={() =>
                  void work('解析', async () => {
                    add(parseRanks(raw, platform, board));
                    paste('');
                  })
                }
              >
                加入榜单
              </button>
              <small>支持 TXT、MD、CSV、JSON。CSV 和 JSON 请选「所有文件」。</small>
            </details>
            <div className="rs-row">
              <input
                placeholder="搜索书名、题材、作者…"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <select value={sort} onChange={(e) => order(e.target.value)}>
                <option>排名</option>
                <option>字数</option>
              </select>
            </div>
            <button
              className="rs-primary"
              disabled={!filtered.length}
              onClick={() => void work('市场分析', start)}
            >
              分析筛选结果
            </button>
            <button
              onClick={async () => {
                if (
                  await ask({
                    title: '清空待分析样本？',
                    message:
                      '将移除当前榜单中的 ' + books.length + ' 条记录。收藏和历史报告不受影响。',
                    action: '清空样本',
                    danger: true,
                  })
                ) {
                  list([]);
                  show(undefined);
                }
              }}
            >
              清空
            </button>
            {filtered.map(row)}
          </section>
        )}
        {tab === 1 && (
          <OpeningPanel
            key={mode + count + short}
            title={title}
            name={name}
            book={book}
            url={url}
            link={link}
            source={mode === '简介' ? intro : source}
            text={mode === '简介' ? setIntro : text}
            mode={mode}
            short={short}
            count={count}
            ask={ask}
            work={work}
            note={note}
            start={start}
          />
        )}
        {tab > 1 && (
          <section>
            <h3>{tabs[tab]}</h3>
            {tab === 3 && (
              <>
                <small>勾选 2–3 份已完成的黄金三章报告，横向比较开篇。</small>
                {compare.length > 0 && <button onClick={() => setCompare([])}>退出对比</button>}
              </>
            )}
            {!history.length && <small>暂无记录</small>}
            {history.map((r) => (
              <div key={r.id} className="rs-history">
                <button
                  aria-pressed={data?.id === r.id}
                  onClick={() => void work('打开', async () => show(await load(r.id)))}
                >
                  {r.name} {!r.complete && ' · 未完成'}
                </button>
                {tab === 3 && r.mode === '黄金三章' && r.complete && (
                  <label>
                    <input
                      type="checkbox"
                      checked={compare.some((c) => c.id === r.id)}
                      disabled={compare.length >= 3 && !compare.some((c) => c.id === r.id)}
                      onChange={(e) => {
                        if (e.target.checked)
                          void work('读取报告', async () => {
                            const d = await load(r.id);
                            setCompare((old) => [...old, d]);
                            show(d);
                          });
                        else setCompare((old) => old.filter((c) => c.id !== r.id));
                      }}
                    />
                    加入对比
                  </label>
                )}
                <small>
                  {r.mode} · {new Date(r.date).toLocaleString()}
                </small>
                <button
                  onClick={() =>
                    void work('删除', async () => {
                      if (
                        await ask({
                          title: '删除这条记录？',
                          message:
                            '《' +
                            r.name +
                            '》的记录和对应原文副本将被永久删除。原始文件不受影响。',
                          action: '删除记录',
                          danger: true,
                        })
                      ) {
                        await api.research('delete', r.id);
                        setCompare((old) => old.filter((c) => c.id !== r.id));
                        if (data?.id === r.id) show(undefined);
                        await refresh();
                      }
                    })
                  }
                >
                  删除
                </button>
              </div>
            ))}
          </section>
        )}
        <section>
          {tab === 3 && compare.length >= 2 ? (
            <Comparison studies={compare} />
          ) : !data ? (
            <div className="rs-empty">
              <Radar size={36} />
              <h3>
                {tab === 0
                  ? '从真实样本寻找选题'
                  : tab === 1
                    ? '从正文提取写作技巧'
                    : '选择一条记录'}
              </h3>
              <p>
                {tab === 0
                  ? '勾选公开榜单或导入已有资料，核对样本后开始分析。'
                  : tab === 1
                    ? '拆解结果将按章节或片段保存，可在历史记录中继续。'
                    : '可查看、导出或继续分析。'}
              </p>
            </div>
          ) : (
            <>
              <h3>{data.name}</h3>
              <small>
                {data.mode} · {new Date(data.date).toLocaleString()}　{data.model}
              </small>
              {!data.complete && (
                <button onClick={() => void work('继续分析', (s) => start(s, data))}>
                  继续分析
                </button>
              )}
              {(['md', 'txt'] as const).map((format) => (
                <button
                  key={format}
                  onClick={() =>
                    void work('导出', async () => {
                      await api.exportFile({
                        format,
                        defaultFileName: '选材拆书.' + format,
                        content: exported(data),
                      });
                    })
                  }
                >
                  导出 {format.toUpperCase()}
                </button>
              ))}
              {data.origin && <small>作品页 · {data.origin}</small>}
              {data.source && (
                <details>
                  <summary>回看原文</summary>
                  <textarea className="rs-source" readOnly value={data.source} />
                </details>
              )}
              {data.brief && (
                <details>
                  <summary>范围与统计依据</summary>
                  <article>{data.brief}</article>
                </details>
              )}
              {tab > 1 && (data.mode === '作品' || data.mode === '扫榜') && data.books.map(row)}
              <ResearchCharts key={data.id} data={data} />
              {data.topics.map((t, i) => (
                <div className="rs-topic" key={i}>
                  <h3>{t.title}</h3>
                  <small>
                    {t.genre} · {t.tags}
                  </small>
                  <article>{t.idea}</article>
                  <p>依据 · {t.evidence}</p>
                  <p>风险 · {t.risk}</p>
                  <button onClick={() => void work('收藏', () => favorite(t))}>收藏</button>
                  <button onClick={() => direct(t.title + ' ' + t.idea)}>深化此选题</button>
                  <button
                    className="rs-primary"
                    onClick={async () => {
                      if (
                        loadWizardDraft() &&
                        !(await ask({
                          title: '已有建书草稿',
                          message: '继续后，编辑新方案或完成建书将替换旧草稿。取消可保留旧草稿。',
                          action: '继续建书',
                        }))
                      )
                        return;
                      launch(seed(t, data.books[0]?.platform || platform, channel));
                    }}
                  >
                    使用此选题建书
                  </button>
                </div>
              ))}
              {data.complete && data.mode !== '作品' && (
                <>
                  <h3>生成我的原创方案</h3>
                  {techniques.map((t) => (
                    <button
                      key={t}
                      aria-pressed={selectedTips.includes(t)}
                      onClick={() => tips(toggle(selectedTips, t))}
                    >
                      {t}
                    </button>
                  ))}
                  <textarea
                    placeholder="输入自己的创作方向…"
                    value={direction}
                    onChange={(e) => direct(e.target.value)}
                  />
                  <button onClick={() => void work('生成原创方案', (s) => deepen(s, data))}>
                    提取技巧并生成原创方案
                  </button>
                </>
              )}
            </>
          )}
        </section>
      </fieldset>
    </main>
  );
}

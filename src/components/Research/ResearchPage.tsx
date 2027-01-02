import { LocalLibrary } from './LocalLibrary';
import { useState, useRef, useEffect } from 'react';
import { Radar, BookOpen, Star, History, Library } from 'lucide-react';
import {
  boards,
  fresh,
  type Book,
  type Study,
  type Summary,
  type Topic,
} from '../../types/research';
import { getProviderPreset, type AiSettings, type TaskRole } from '../../types/ai';
import type { ProjectSummary } from '../../types/models';
import type { PromptPreset } from '../../types/prompts';
import {
  buildGlobalPreferenceBlock,
  getPromptFlowCategory,
  type DefaultPromptsByAction,
  type GlobalWritingPreference,
} from '../../utils/promptIO';
import type { ImportedPromptPackPayload } from '../../utils/research/promptExtractor';
import { ModelSwitchPopover } from '../ModelSwitchPopover';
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
import { ApplyTechniquesDialog } from './ApplyTechniquesDialog';
import { beginTask, endTask, type ProjectPatchApplier } from '../../utils/backgroundJobs';
import { resolveTaskProfile } from '../../utils/taskProfiles';
import '../../styles/research.css';

const tabs = ['扫榜选材', '拆书工作台', '选题收藏', '拆书库', '批量研读'];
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
type ScanState = {
  books: Book[];
  selected: string[];
  channel: string;
  query: string;
  sort: string;
  limit: number;
  brief: string;
  scannedAt: number | null;
  prevRanks: Record<string, number>;
  picked: string[];
};
const SCAN_STORAGE_KEY = 'inkforge.research.scan.v1';
const defaultScanState = (): ScanState => ({
  books: [],
  selected: [],
  channel: '全部',
  query: '',
  sort: '排名',
  limit: 30,
  brief: '',
  scannedAt: null,
  prevRanks: {},
  picked: [],
});
function loadScanStates(): { long: ScanState; short: ScanState } {
  try {
    const raw = localStorage.getItem(SCAN_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { long?: Partial<ScanState>; short?: Partial<ScanState> };
      return {
        long: { ...defaultScanState(), ...(parsed?.long || {}) },
        short: { ...defaultScanState(), ...(parsed?.short || {}) },
      };
    }
  } catch {
    // 解析失败时回退默认值
  }
  return { long: defaultScanState(), short: defaultScanState() };
}
function saveScanStates(next: { long: ScanState; short: ScanState }) {
  try {
    localStorage.setItem(SCAN_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 存储已满或不可用时静默
  }
}
const boardName = (key: string) => key.split(' · ')[1] || key;
const relativeTime = (ts: number) => {
  const diff = Math.max(0, Date.now() - ts);
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
  return Math.floor(diff / 86400000) + ' 天前';
};
type Props = {
  studyRequest: { id: string } | null;
  onStudyHandled: (request: null) => void;
  initialTabRequest?: { tab: number; nonce: number } | null;
  visible: boolean;
  settings: AiSettings;
  presets?: PromptPreset[];
  defaultPromptsByAction?: DefaultPromptsByAction;
  globalWritingPref?: GlobalWritingPreference;
  onOpenPromptManager?: () => void;
  onImportExtractedPack?: (payload: ImportedPromptPackPayload) => Promise<void>;
  onShowToast?: (msg: string) => void;
  configure: () => void;
  onSelectAnalysisProfile: (profileId: string) => void;
  launch: (s: Partial<WizardDraftState>) => void;
  projects: ProjectSummary[];
  currentProjectId: string | null;
  currentChapterId: string | null;
  onApplyProjectPatch: ProjectPatchApplier;
  onTryInQuickPlay?: (seed: {
    title: string;
    idea: string;
    genre: string;
    tags: string;
  }) => void;
};

export function ResearchPage({
  studyRequest,
  onStudyHandled,
  initialTabRequest,
  visible,
  settings,
  presets = [],
  defaultPromptsByAction,
  globalWritingPref,
  onOpenPromptManager,
  onImportExtractedPack,
  onShowToast,
  configure,
  onSelectAnalysisProfile,
  launch,
  projects,
  currentProjectId,
  currentChapterId,
  onApplyProjectPatch,
  onTryInQuickPlay,
}: Props) {
  const { ask, modal, pending } = useResearchConfirm(visible);
  const [manualResearchPresetId, setManualResearchPresetId] = useState<string | null>(null);
  const researchPresets = presets.filter((p) => getPromptFlowCategory(p) === 'research');
  const defaultResearchPresetId =
    defaultPromptsByAction?.research ?? researchPresets[0]?.id ?? '';
  const activeResearchPresetId = manualResearchPresetId ?? defaultResearchPresetId;
  const activeResearchPreset =
    activeResearchPresetId === '__none__'
      ? null
      : researchPresets.find((p) => p.id === activeResearchPresetId) ?? null;
  const effectiveResearchExtraPrompt = [
    activeResearchPreset?.systemPrompt?.trim() ?? '',
    buildGlobalPreferenceBlock(globalWritingPref, 'research').trim(),
  ]
    .filter(Boolean)
    .join('\n\n');
  const [tab, go] = useState(0),
    [short, len] = useState(false);
  const [scanStates, setScanStates] = useState(loadScanStates);
  const [activePlatform, setActivePlatform] = useState<string | null>(null);
  const [platform, setPlatform] = useState('起点'),
    [board, setBoard] = useState('手动导入');
  const [raw, paste] = useState('');
  const [title, name] = useState(''),
    [source, text] = useState(''),
    [mode, setMode] = useState<Study['mode']>('黄金三章');
  const [direction, direct] = useState(''),
    [selectedTips, tips] = useState(techniques.slice(0, 4));
  const [showDevelop, setShowDevelop] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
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
  const resolveRoleProfile = (role: TaskRole) =>
    resolveTaskProfile(
      settings,
      role,
      settings.analysisProfileId || settings.activeProfileId || null
    );
  const api = window.inkforge!;
  const refresh = async () => index((await api.research('list')) as Summary[]);
  useEffect(() => {
    if (visible && api) void refresh().catch((e) => note(String(e)));
  }, [visible]);
  useEffect(() => {
    const timer = window.setTimeout(() => saveScanStates(scanStates), 500);
    return () => window.clearTimeout(timer);
  }, [scanStates]);
  const [book, setBook] = useState<Book>();
  const [url, link] = useState('');
  const [intro, setIntro] = useState('');
  const [depth, setDepth] = useState(0);
  const [compare, setCompare] = useState<Study[]>([]);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [wsTab, setWsTab] = useState<'analysis' | 'history'>('analysis');
  useEffect(() => {
    if (initialTabRequest && typeof initialTabRequest.tab === 'number') {
      go(initialTabRequest.tab);
    }
  }, [initialTabRequest]);
  useEffect(() => {
    if (!studyRequest) return;
    if (!visible || controller.current) {
      if (visible) note('另一个任务正在运行，请在任务结束后打开记录。');
      onStudyHandled(null);
      return;
    }
    if (studyRequest.id === 'local-library') {
      go(4);
      note('');
      onStudyHandled(null);
      return;
    }
    let cancelled = false;
    go(3);
    setCompare([]);
    show(undefined);
    note('正在载入拆书记录…');
    void load(studyRequest.id).then((study) => {
      if (cancelled || controller.current) return;
      if (!study || study.id !== studyRequest.id) throw new Error('记录不存在');
      show(study);
      note(study.complete ? '已打开报告' : '已恢复 ' + study.parts.length + ' 个分析批次，点击「继续分析」后再确认模型。');
    }).catch((err) => {
      if (!cancelled) note('无法打开拆书记录：' + String(err));
    }).finally(() => {
      if (!cancelled) onStudyHandled(null);
    });
    return () => { cancelled = true; };
  }, [visible, studyRequest, onStudyHandled]);
  const listScrollRef = useRef<HTMLElement | null>(null);
  const savedListScrollRef = useRef(0);
  const count = short ? 0 : mode === '黄金三章' ? 3 : mode === '深度拆书' ? depth : 0;
  useEffect(() => {
    if (tab !== 0 || savedListScrollRef.current <= 0) return;
    const raf = requestAnimationFrame(() => {
      if (listScrollRef.current) listScrollRef.current.scrollTop = savedListScrollRef.current;
    });
    return () => cancelAnimationFrame(raf);
  }, [tab]);
  if (!visible) return null;
  const scanKey: 'long' | 'short' = short ? 'short' : 'long';
  const scan = scanStates[scanKey];
  const { books, selected, channel, query, sort, limit, brief, scannedAt, prevRanks } = scan;
  const picked = scan.picked || [];
  const updateScan = (patch: Partial<ScanState> | ((cur: ScanState) => Partial<ScanState>)) =>
    setScanStates((old) => {
      const k: 'long' | 'short' = short ? 'short' : 'long';
      const cur = old[k];
      return { ...old, [k]: { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) } };
    });
  const setChannel = (v: string) => updateScan({ channel: v });
  const setLimit = (v: number) => updateScan({ limit: v });
  const search = (v: string) => updateScan({ query: v });
  const order = (v: string) => updateScan({ sort: v });
  const describe = (v: string) => updateScan({ brief: v });
  const setPicked = (next: string[] | ((old: string[]) => string[])) =>
    updateScan((cur) => ({
      picked: typeof next === 'function' ? next(cur.picked || []) : next,
    }));
  const keyOf = (b: Book) => identity(b) + b.board;
  const options = Object.keys(boards).filter(
    (k) =>
      short === k.startsWith('点众') &&
      (channel === '全部' || !/[男女]频/.test(k) || k.includes(channel)),
  );
  const platforms = [...new Set(options.map((k) => k.split(' · ')[0]))];
  const currentPlatform =
    activePlatform && platforms.includes(activePlatform) ? activePlatform : null;
  const boardScope = currentPlatform
    ? options.filter((k) => k.startsWith(currentPlatform + ' · '))
    : options;
  const boardNames = [...new Set(boardScope.map(boardName))];
  const filtered = books
    .filter((b) =>
      [b.title, b.genre, b.author, b.tags, b.platform, b.intro].join(' ').includes(query.trim()),
    )
    .sort((a, b) =>
      sort === '排名' ? a.rank - b.rank : (numberOf(b.words) || 0) - (numberOf(a.words) || 0),
    );
  const pickedBooks = filtered.filter((b) => picked.includes(keyOf(b)));
  const favKeys = new Set(records.filter((r) => r.mode === '作品').map((r) => r.name));
  async function work(
    label: string,
    fn: (signal: AbortSignal, snapshotId?: string) => Promise<void>,
    role?: TaskRole,
  ) {
    if (controller.current) return;
    const c = new AbortController();
    controller.current = c;
    beginTask({ key: 'research', kind: 'research', projectId: '', projectTitle: label, controller: c });
    status(label);
    note('');
    let snapshotId: string | undefined;
    let taskError: string | null = null;
    try {
      const snapshotProfile = role ? resolveRoleProfile(role) : profile;
      if (snapshotProfile) {
        snapshotId = (await api.createProfileSnapshot(snapshotProfile.id))?.snapshotId;
      }
      await fn(c.signal, snapshotId);
    } catch (e) {
      const message =
        c.signal.aborted
          ? '已停止，完成的批次可从拆书库继续。'
          : e instanceof Error
            ? e.message
            : String(e);
      if (!c.signal.aborted) taskError = message;
      note(message);
    } finally {
      if (snapshotId) await api.releaseProfileSnapshot(snapshotId).catch(() => undefined);
      endTask('research', { error: taskError });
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
  function add(rows: Book[], firstScan = false) {
    updateScan((cur) => {
      // 合并前记录当前 books 中同一 key 的旧排名；首次扫榜则以自身排名为基线
      const prev = { ...cur.prevRanks };
      const incoming = rows.slice(0, limit);
      for (const b of incoming) {
        const key = identity(b) + b.board;
        if (prev[key] !== undefined) continue;
        const old = cur.books.find((x) => identity(x) + x.board === key);
        if (old) prev[key] = old.rank;
        else if (firstScan) prev[key] = b.rank;
      }
      const books = Array.from(
        new Map([...cur.books, ...incoming].map((b) => [identity(b) + b.board, b])).values(),
      );
      return { books, prevRanks: prev, query: '', scannedAt: Date.now() };
    });
    show(undefined);
  }
  async function collect(signal: AbortSignal) {
    const notes: string[] = [];
    const firstScan = scanStates[scanKey].scannedAt === null;
    for (const key of selected.filter((k) => options.includes(k))) {
      signal.throwIfAborted();
      status('正在采集 ' + key);
      try {
        const rows = (await api.research('collect', key)) as Book[];
        signal.throwIfAborted();
        add(rows, firstScan);
        notes.push(key + ' 读取 ' + Math.min(limit, rows.length) + ' 条');
      } catch (e) {
        if (signal.aborted) throw e;
        notes.push(key + ' 未采到，已排除。可手动导入。' + String(e));
      }
    }
    note(notes.join('\n'));
  }
  async function start(signal: AbortSignal, snapshotId?: string, resume?: Study, onlyBooks?: Book[]) {
    const startRole: TaskRole =
      (resume?.mode ?? (tab === 0 ? '扫榜' : mode)) === '黄金三章'
        ? 'research_golden'
        : 'research_deep';
    const taskProfile = resolveTaskProfile(
      settings,
      startRole,
      settings.analysisProfileId || settings.activeProfileId || null
    );
    if (!taskProfile) {
      configure();
      return;
    }
    let d = resume;
    if (!d) {
      d = fresh(tab === 0 ? '扫榜' : mode, short);
      d.brief = channel + ' / ' + brief;
      if (tab === 0) {
        const target = onlyBooks && onlyBooks.length ? onlyBooks : filtered;
        if (!target.length) throw Error('请先采集或导入榜单');
        d.name =
          [...new Set(target.map((b) => b.platform))].join('、') +
          ' · ' +
          unique(target).length +
          ' 本';
        d.books = target;
        d.scope = JSON.stringify([
          short,
          channel,
          query,
          limit,
          [...new Set(target.map((b) => b.platform + ' · ' + b.board))].sort(),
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
          summary(target, previous?.books);
      } else {
        d.name = title.trim() || '未命名作品';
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
          profile: taskProfile.name,
          model: taskProfile.model,
          tasks,
          calls,
          done: d.parts.length,
        },
      }))
    )
      return;
    signal.throwIfAborted();
    await analyze(
      { ...d, model: taskProfile.name + ' / ' + taskProfile.model },
      {
        profileId: taskProfile.id,
        profileSnapshotId: snapshotId,
        modelName: taskProfile.model,
        signal,
        stream: throttledStream,
        save,
        onRetry: note,
        extraPrompt: effectiveResearchExtraPrompt || undefined,
      },
    );
    note('分析完成，已保存至拆书库。');
  }
  async function deepen(signal: AbortSignal, snapshotId: string | undefined, d: Study) {
    const deepenProfile = resolveTaskProfile(
      settings,
      'planning',
      settings.analysisProfileId || settings.activeProfileId || null
    );
    if (!deepenProfile) {
      configure();
      return;
    }
    if (
      !(await ask({
        title: '生成原创方案',
        message:
          '将选题、报告摘要与创作方向发送给「' + deepenProfile.name + ' · ' + deepenProfile.model + '」。',
        action: '生成方案',
      }))
    )
      return;
    const topics = await develop(d, selectedTips.join('、') + ' ' + direction, {
      profileId: deepenProfile.id,
      profileSnapshotId: snapshotId,
      modelName: deepenProfile.model,
      signal,
      onRetry: note,
      stream: throttledStream,
      save,
      extraPrompt: effectiveResearchExtraPrompt || undefined,
    });
    await save({ ...fresh('选题', d.short), name: topics[0].title, topics, complete: true });
    note('已生成原创方案。');
    go(2);
  }
  async function openBook(b: Book) {
    if (
      (source || (intro && intro !== book?.intro)) &&
      !(await ask({
        title: '切换到《' + b.title + '》？',
        message: '当前拆解页的输入会被替换，已保存的历史报告会保留。',
        action: '切换作品',
      }))
    )
      return;
    name(b.title);
    setPlatform(b.platform);
    if (data && short !== data.short) len(data.short);
    setBook(b);
    link(b.url);
    setIntro(b.intro);
    text('');
    setDepth(0);
    setMode((data?.short ?? short) ? '深度拆书' : '黄金三章');
    setWsTab('analysis');
    savedListScrollRef.current = listScrollRef.current?.scrollTop ?? 0;
    go(1);
    show(undefined);
    note('已选《' + b.title + '》。简介和正文独立保存，请获取试读或导入正文。');
  }
  function switchLength(next: boolean) {
    if (short === next) return;
    len(next);
    setActivePlatform(null);
    setMode(next ? '深度拆书' : '黄金三章');
    setDepth(0);
    setPlatform(next ? '点众' : '起点');
    show(undefined);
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
        <button onClick={() => void openBook(b)}>
          {(data?.short ?? short) ? '去拆解' : '黄金三章'}
        </button>
      </div>
    );
  }
  const history = records.filter((r) => ['作品', '选题'].includes(r.mode) === (tab === 2));
  const wsTitle = title.trim() || book?.title || '未命名作品';
  const bookTitle = title.trim() || book?.title;
  const hasReport = !!data && data.name === bookTitle;
  const showReport = !!busy || hasReport;
  const developMode = !!data && ['黄金三章', '深度拆书', '简介'].includes(data.mode);
  const wsHistory = records.filter(
    (r) =>
      ['扫榜', '简介', '黄金三章', '深度拆书'].includes(r.mode) && r.name.includes(wsTitle),
  );
  return (
    <main className="research">
      <nav>
        {tabs.map((t, i) => {
          const Icon = [Radar, BookOpen, Star, History, Library][i];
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
      {tab === 4 ? (
        <LocalLibrary
          profile={resolveRoleProfile('research_deep')}
          configure={configure}
          ask={ask}
          presets={presets}
          defaultPromptsByAction={defaultPromptsByAction}
          globalWritingPref={globalWritingPref}
          onOpenPromptManager={onOpenPromptManager}
          onImportExtractedPack={onImportExtractedPack}
          onShowToast={onShowToast}
          launch={async t => {
          if (loadWizardDraft() && !(await ask({ title: '已有建书草稿', message: '编辑新方案或完成建书将替换旧草稿。', action: '继续建书' }))) return;
          launch(seed(t, platform, channel));
        }} />
      ) : <fieldset
        disabled={!!busy}
        className={
          'rs-layout ' +
          (tab === 0 && !data ? 'rs-focus ' : '') +
          (tab === 1 ? (showReport ? 'rs-focus-two ' : 'rs-focus rs-focus-single ') : '') +
          (tab > 1 ? 'rs-library' : '')
        }
      >
        {tab === 0 && (
          <section>
            <h3>创作定位</h3>
            <textarea
              placeholder="题材方向、计划字数、擅长素材、征稿要求…"
              value={brief}
              onChange={(e) => describe(e.target.value)}
            />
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
                      add(parseRanks(raw, platform, board), scannedAt === null);
                      paste('');
                    })
                  }
                >
                  加入榜单
                </button>
                <small>支持 TXT、MD、CSV、JSON。CSV 和 JSON 请选「所有文件」。</small>
              </details>
          </section>
        )}
        {tab === 0 && (
          <section ref={listScrollRef}>
            <div className="rs-filter-row">
              {['长篇', '短篇'].map((s, i) => (
                <button
                  key={s}
                  className="rs-chip"
                  aria-pressed={short === !!i}
                  onClick={() => switchLength(!!i)}
                >
                  {s}
                </button>
              ))}
              {['全部', '男频', '女频'].map((c) => (
                <button
                  key={c}
                  className="rs-chip"
                  aria-pressed={channel === c}
                  onClick={() => setChannel(c)}
                >
                  {c}
                </button>
              ))}
              <input
                className="rs-search"
                placeholder="搜索作品"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            <div className="rs-filter-row">
              {platforms.map((p) => (
                <button
                  key={p}
                  className="rs-chip"
                  aria-pressed={currentPlatform === p}
                  onClick={() => setActivePlatform(currentPlatform === p ? null : p)}
                >
                  {p}
                </button>
              ))}
            </div>
            <div className="rs-filter-row">
              {boardNames.map((name) => {
                const keys = boardScope.filter((k) => boardName(k) === name);
                const pressed = keys.every((k) => selected.includes(k));
                return (
                  <button
                    key={name}
                    className="rs-chip"
                    aria-pressed={pressed}
                    onClick={() =>
                      updateScan({
                        selected: pressed
                          ? selected.filter((k) => !keys.includes(k))
                          : [...new Set([...selected, ...keys])],
                      })
                    }
                  >
                    {name}
                  </button>
                );
              })}
            </div>
            <div className="rs-filter-row">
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
              <span className="rs-scan-meta">
                最近更新 {scannedAt ? relativeTime(scannedAt) : '尚未扫榜'}
              </span>
            </div>
            <h3>榜单样本 · {unique(filtered).length} 本</h3>
            <table className="rs-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="全选当前列表"
                      checked={
                        filtered.length > 0 && filtered.every((b) => picked.includes(keyOf(b)))
                      }
                      onChange={() => {
                        const keys = filtered.map(keyOf);
                        setPicked((old) =>
                          keys.every((k) => old.includes(k))
                            ? old.filter((k) => !keys.includes(k))
                            : [...new Set([...old, ...keys])],
                        );
                      }}
                    />
                  </th>
                  <th
                    className={'rs-sortable' + (sort === '排名' ? ' rs-sorted' : '')}
                    onClick={() => order('排名')}
                  >
                    排名
                  </th>
                  <th>作品</th>
                  <th>作者</th>
                  <th>题材</th>
                  <th
                    className={'rs-sortable' + (sort === '字数' ? ' rs-sorted' : '')}
                    onClick={() => order('字数')}
                  >
                    字数
                  </th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((b) => {
                  const key = keyOf(b);
                  const prev = prevRanks[key];
                  const change = prev !== undefined ? prev - b.rank : 0;
                  const faved = favKeys.has(b.title);
                  return (
                    <tr key={key}>
                      <td>
                        <input
                          type="checkbox"
                          checked={picked.includes(key)}
                          onChange={() => setPicked((old) => toggle(old, key))}
                        />
                      </td>
                      <td>
                        {b.rank}
                        {prev !== undefined && change !== 0 ? (
                          <span className={change > 0 ? 'rs-rank-up' : 'rs-rank-down'}>
                            {change > 0 ? '↑' + change : '↓' + -change}
                          </span>
                        ) : prev === undefined && scannedAt !== null ? (
                          <span className="rs-rank-new">新</span>
                        ) : null}
                      </td>
                      <td>
                        <button
                          className="rs-book-title"
                          title={(b.intro || '').slice(0, 200)}
                          onClick={() => void openBook(b)}
                        >
                          {b.title}
                        </button>
                      </td>
                      <td>{b.author}</td>
                      <td>{b.genre || b.tags}</td>
                      <td>{b.words}</td>
                      <td>
                        <button
                          className="rs-fav-btn"
                          aria-label={faved ? '已收藏' : '收藏作品'}
                          title={faved ? '已收藏' : '收藏作品'}
                          onClick={() => {
                            if (faved) {
                              note('已收藏');
                              return;
                            }
                            void work('收藏', () => favorite(b));
                          }}
                        >
                          {faved ? '★' : '☆'}
                        </button>
                        <button onClick={() => void openBook(b)}>拆解</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="rs-scan-actions">
              <span>已选择 {picked.length} 本</span>
              <button
                className="rs-primary"
                disabled={!pickedBooks.length}
                onClick={() =>
                  void work('分析选中作品', (s, snap) => start(s, snap, undefined, pickedBooks), mode === '黄金三章' ? 'research_golden' : 'research_deep')
                }
              >
                分析选中作品
              </button>
              <button
                className="rs-primary"
                disabled={!filtered.length}
                onClick={() => void work('市场分析', start, 'research_deep')}
              >
                分析整个榜单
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
                    updateScan({ books: [], picked: [], prevRanks: {}, scannedAt: null });
                    show(undefined);
                  }
                }}
              >
                清空
              </button>
            </div>
          </section>
        )}
        {tab === 1 && (
          <section className="rs-workspace">
            <div className="rs-ws-head">
              <div className="rs-ws-title">
                <button
                  onClick={() => {
                    setModelMenuOpen(false);
                    go(0);
                  }}
                >
                  ← 返回榜单
                </button>
                <div>
                  <h3>《{wsTitle}》</h3>
                  {book && (
                    <small>
                      {book.platform} · {book.author} · {book.genre}
                    </small>
                  )}
                </div>
              </div>
              <div className="rs-steps">
                <span>① 选择作品</span>
                <span className={showReport ? '' : 'active'}>② 确认正文</span>
                <span className={showReport ? 'active' : ''}>③ 查看报告</span>
              </div>
            </div>
            <div className="rs-subtabs">
              {(
                [
                  ['作品简介', '简介'],
                  ['黄金三章', '黄金三章'],
                  ['深度拆书', '深度拆书'],
                ] as const
              ).map(([label, value]) => (
                <button
                  key={value}
                  className="rs-chip"
                  aria-pressed={mode === value}
                  onClick={() => {
                    setWsTab('analysis');
                    if (mode !== value) {
                      setMode(value);
                      show(undefined);
                    }
                  }}
                >
                  {label}
                </button>
              ))}
              <button
                className="rs-chip"
                aria-pressed={wsTab === 'history'}
                onClick={() => setWsTab('history')}
              >
                历史报告
              </button>
            </div>
            {researchPresets.length > 0 && wsTab === 'analysis' && (
              <div className="flow-prompt-bar rs-flow-prompt-bar">
                <span className="flow-prompt-label">拆书视角</span>
                <select
                  className="text-input-sm"
                  value={activeResearchPreset?.id ?? '__none__'}
                  onChange={(e) => setManualResearchPresetId(e.target.value)}
                  aria-label="选择拆书提示词模板"
                >
                  <option value="__none__">仅内置拆书规则</option>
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
                    onClick={onOpenPromptManager}
                    title="管理拆书与研读提示词及全局偏好"
                  >
                    管理
                  </button>
                )}
              </div>
            )}
            {!short && wsTab === 'analysis' && mode === '深度拆书' && (
              <div className="rs-ws-range">
                <label>
                  拆解范围{' '}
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
                </label>
              </div>
            )}
            <small className="rs-ws-hint">
              简介与正文分开保留。黄金三章需核对连续的第 1 至 3
              章。正文通过检查后仍请预览，避免误取。
            </small>
            <div className="rs-ws-model">
              <span>
                分析模型：{profile?.name || '未配置'}
                {profile?.model && <small>{profile.model}</small>}
              </span>
              <button
                disabled={!!busy}
                title={busy ? '拆解进行中，请先点击「暂停 / 停止」再修改模型配置' : '切换分析模型'}
                onClick={() => setModelMenuOpen((v) => !v)}
                onMouseDown={(e) => {
                  if (modelMenuOpen) e.stopPropagation();
                }}
              >
                切换
              </button>
              {modelMenuOpen && (
                <ModelSwitchPopover
                  profiles={settings.profiles}
                  activeId={settings.analysisProfileId || settings.activeProfileId}
                  needsKey={(p) => {
                    const preset = getProviderPreset(p.provider);
                    return preset.requiresApiKey && !p.apiKey.trim();
                  }}
                  onSelect={(profileId) => {
                    setModelMenuOpen(false);
                    onSelectAnalysisProfile(profileId);
                  }}
                  onManage={() => {
                    setModelMenuOpen(false);
                    configure();
                  }}
                  onClose={() => setModelMenuOpen(false)}
                />
              )}
            </div>
            <details className="rs-ws-prefs">
              <summary>分析偏好（可选）</summary>
              <textarea
                placeholder="题材方向、计划字数、擅长素材、征稿要求…"
                value={brief}
                onChange={(e) => describe(e.target.value)}
              />
            </details>
            {wsTab === 'history' ? (
              <div className="rs-ws-history">
                {wsHistory.length ? (
                  wsHistory.map((r) => (
                    <div key={r.id} className="rs-ws-history-row">
                      <span>{r.name}</span>
                      <small>
                        {r.mode} · {new Date(r.date).toLocaleString()}
                      </small>
                      <button onClick={() => void work('打开', async () => show(await load(r.id)))}>
                        打开
                      </button>
                    </div>
                  ))
                ) : (
                  <small>暂无《{wsTitle}》的分析记录</small>
                )}
              </div>
            ) : (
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
          </section>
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
        {((tab === 0 && !!data) || (tab === 1 && showReport) || tab > 1) && (
        <section>
          {tab === 3 && compare.length >= 2 ? (
            <Comparison studies={compare} />
          ) : !data ? (
            tab === 1 ? (
              <div className="rs-ws-pending">
                <h3>正在拆解</h3>
                <p>{busy || '分析进行中，完成后将在此显示报告。'}</p>
              </div>
            ) : (
              <div className="rs-empty">
                <Radar size={36} />
                <h3>{tab === 0 ? '从真实样本寻找选题' : '选择一条记录'}</h3>
                <p>
                  {tab === 0
                    ? '勾选公开榜单或导入已有资料，核对样本后开始分析。'
                    : '可查看、导出或继续分析。'}
                </p>
              </div>
            )
          ) : (
            <>
              <h3>{data.name}</h3>
              <small>
                {data.mode} · {new Date(data.date).toLocaleString()}　{data.model}
              </small>
              {!data.complete && (
                <button onClick={() => void work('继续分析', (s, snap) => start(s, snap, data), data.mode === '黄金三章' ? 'research_golden' : 'research_deep')}>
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
                  <button
                    type="button"
                    title="带着这条选题去「耍一本」一键试写开篇"
                    onClick={() =>
                      onTryInQuickPlay?.({
                        title: t.title,
                        idea: t.idea,
                        genre: t.genre,
                        tags: t.tags,
                      })
                    }
                  >
                    在耍一本里试写
                  </button>
                </div>
              ))}
              {data.complete && data.mode !== '作品' && (
                <>
                  {developMode && (
                    <div className="rs-report-next">
                      <h3>拆解完成</h3>
                      <button
                        type="button"
                        onClick={() => {
                          go(3);
                          note('报告已保存在拆书库');
                        }}
                      >
                        收藏到拆书库
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDevelop((v) => !v)}
                      >
                        借鉴写法，生成原创脑洞
                      </button>
                      <button type="button" onClick={() => setApplyOpen(true)}>
                        应用到我正在写的作品
                      </button>
                    </div>
                  )}
                  {developMode && !showDevelop && (
                    <small className="rs-report-next-hint">
                      点击「借鉴写法，生成原创脑洞」展开原创方案生成区。
                    </small>
                  )}
                  {(!developMode || showDevelop) && (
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
                      <button onClick={() => void work('生成原创方案', (s, snap) => deepen(s, snap, data), 'planning')}>
                        提取技巧并生成原创方案
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </section>
        )}
      </fieldset>}
      {data && (
        <ApplyTechniquesDialog
          open={applyOpen}
          study={data}
          projects={projects.map((p) => ({ id: p.id, title: p.title }))}
          defaultProjectId={currentProjectId}
          currentChapterId={currentChapterId}
          profile={resolveRoleProfile('planning')}
          onClose={() => setApplyOpen(false)}
          onApply={(input) => {
            void onApplyProjectPatch(
              input.targetProjectId,
              (prev) => ({
                ...prev,
                guidanceRules: [
                  ...(prev.guidanceRules ?? []),
                  {
                    ...input.rule,
                    id: 'rule-' + crypto.randomUUID().slice(0, 8),
                    enabled: true,
                    createdAt: new Date().toISOString(),
                  },
                ],
              }),
              '已添加创作指导规则'
            ).catch((err) => note('创作指导保存失败：' + String(err)));
          }}
          onShowToast={(msg) => note(msg)}
        />
      )}
    </main>
  );
}

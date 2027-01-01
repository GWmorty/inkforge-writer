import {
  getGenreOption,
  getLengthOption,
  pickRandomConcreteGenre,
  type QuickPlayBook,
  type QuickPlayChapter,
  type QuickPlayGenreId,
  type QuickPlayInspirationRef,
  type QuickPlayLengthId,
  type QuickPlayMoodId,
  type QuickPlayVariationKind,
} from '../types/quickPlay';
import { countTextWords, type ProjectData } from '../types/models';
import type { Book, Study, Summary, Topic } from '../types/research';
import { runAiStreamOnce } from './streamRunner';

const STORAGE_KEY = 'inkforge.quickplay.books.v1';
const BOARD_CACHE_KEY = 'inkforge.quickplay.boardCache.v1';
const BOARD_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_SAVED_BOOKS = 30;

interface CachedBoardEntry {
  fetchedAt: number;
  items: QuickPlayInspirationRef[];
}

const GENRE_MATCH_KEYWORDS: Record<Exclude<QuickPlayGenreId, 'random'>, string[]> = {
  xuanhuan: ['玄幻', '奇幻', '高武', '诡秘', '异世', '魔幻', '血脉', '神祇', '西幻'],
  xianxia: ['仙侠', '修真', '修仙', '洪荒', '剑修', '凡人', '长生', '道', '宗门', '灵根'],
  scifi: ['科幻', '星际', '赛博', '末世', '废土', '机甲', '时空', '未来', '进化', 'AI', '时间'],
  urban: ['都市', '异能', '高武', '职场', '商战', '系统', '神医', '娱乐', '神豪', '日常'],
  suspense: ['悬疑', '推理', '惊悚', '诡异', '灵异', '怪谈', '刑侦', '民俗', '探案', '恐怖'],
  romance_modern: ['现言', '现代言情', '豪门', '甜宠', '都市情缘', '青春', '婚恋', '职场', '破镜', '言情'],
  romance_ancient: ['古言', '古代言情', '古风', '宫斗', '宅斗', '种田', '重生', '世情', '穿书', '权谋'],
  history: ['历史', '架空', '朝堂', '争霸', '科举', '三国', '明朝', '唐朝', '宋朝', '权谋', '军事'],
  infinite: ['无限', '游戏', '副本', '求生', '网游', '卡牌', '第四天灾', '领主', '逃杀'],
  light_novel: ['轻小说', '脑洞', '同人', '吐槽', '反套路', '二次元', '学院', '日常', '治愈', '沙雕'],
  serious_lit: ['现实', '时代', '乡土', '文学', '纪实', '群像', '家族', '人生', '社会', '人性'],
};

const GENRE_BOARD_KEYS: Record<QuickPlayGenreId, string[]> = {
  random: [
    '起点 · 畅销榜',
    '起点 · 月票榜',
    '起点 · 新书榜',
    '番茄 · 男频阅读榜（西方奇幻）',
    '番茄 · 女频阅读榜（古风世情）',
    '七猫 · 排行页',
    '晋江 · 收入金榜',
    '刺猬猫 · 排行页',
  ],
  xuanhuan: ['起点 · 畅销榜', '起点 · 月票榜', '番茄 · 男频阅读榜（西方奇幻）'],
  xianxia: ['起点 · 月票榜', '起点 · 畅销榜', '起点 · 新书榜'],
  scifi: ['起点 · 畅销榜', '起点 · 新书榜', '七猫 · 排行页'],
  urban: ['起点 · 畅销榜', '七猫 · 排行页', '起点 · 新书榜'],
  suspense: ['起点 · 新书榜', '七猫 · 排行页', '起点 · 畅销榜'],
  romance_modern: ['晋江 · 收入金榜', '晋江 · 月榜', '七猫 · 排行页'],
  romance_ancient: ['番茄 · 女频阅读榜（古风世情）', '番茄 · 女频新书榜（古风世情）', '晋江 · 收入金榜'],
  history: ['起点 · 月票榜', '起点 · 畅销榜', '起点 · 新书榜'],
  infinite: ['起点 · 新书榜', '刺猬猫 · 排行页', '起点 · 畅销榜'],
  light_novel: ['刺猬猫 · 排行页', '起点 · 新书榜', '七猫 · 排行页'],
  serious_lit: ['起点 · 畅销榜', '晋江 · 收入金榜'],
};

function readBoardCache(): Record<string, CachedBoardEntry> {
  try {
    const raw = localStorage.getItem(BOARD_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedBoardEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeBoardCache(cache: Record<string, CachedBoardEntry>): void {
  try {
    localStorage.setItem(BOARD_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

function toInspirationRef(
  book: Book,
  sourceKind: QuickPlayInspirationRef['sourceKind']
): QuickPlayInspirationRef | null {
  const title = String(book?.title ?? '').replace(/[《》]/g, '').trim();
  if (!title) return null;
  return {
    title,
    platform: String(book?.platform ?? '').trim() || '公开榜单',
    genre: String(book?.genre ?? '').trim(),
    tags: String(book?.tags ?? '').trim(),
    intro: String(book?.intro ?? '').replace(/\s+/g, ' ').trim().slice(0, 260),
    sourceKind,
  };
}

function filterByGenre(
  pool: QuickPlayInspirationRef[],
  genreId: QuickPlayGenreId
): QuickPlayInspirationRef[] {
  if (genreId === 'random') return pool;
  const keywords = GENRE_MATCH_KEYWORDS[genreId];
  return pool.filter((item) => {
    const hay = `${item.genre} ${item.tags} ${item.title} ${item.intro}`;
    return keywords.some((kw) => hay.includes(kw));
  });
}

function pickRandomOne<T>(items: T[]): T | null {
  if (items.length === 0) return null;
  return items[Math.floor(Math.random() * items.length)] ?? null;
}

export function matchQuickPlayGenreId(text: string): QuickPlayGenreId {
  const hay = String(text ?? '');
  let best: QuickPlayGenreId = 'random';
  let bestScore = 0;
  for (const [genreId, keywords] of Object.entries(GENRE_MATCH_KEYWORDS) as Array<
    [Exclude<QuickPlayGenreId, 'random'>, string[]]
  >) {
    let score = 0;
    for (const kw of keywords) {
      if (hay.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = genreId;
    }
  }
  return bestScore > 0 ? best : 'random';
}

export interface PickInspirationOptions {
  genreId: QuickPlayGenreId;
  excludeTitles?: string[];
  signal?: AbortSignal;
  mode?: 'market_sample' | 'favourites';
}

export async function pickQuickPlayInspiration(
  options: PickInspirationOptions
): Promise<QuickPlayInspirationRef | null> {
  const excludeSet = new Set(
    (options.excludeTitles ?? []).map((t) => t.trim()).filter(Boolean)
  );
  const dedupe = (items: QuickPlayInspirationRef[]) => {
    const seen = new Set<string>();
    const out: QuickPlayInspirationRef[] = [];
    for (const item of items) {
      if (!item.title || excludeSet.has(item.title) || seen.has(item.title)) continue;
      seen.add(item.title);
      out.push(item);
    }
    return out;
  };

  // 从拆书模块「选题收藏」（mode 为 作品/选题）里随机抽一条选题，不联网、不走榜单
  if (options.mode === 'favourites') {
    try {
      if (!window.inkforge?.research) return null;
      if (options.signal?.aborted) return null;
      const summaries = (await window.inkforge.research('list')) as Summary[];
      if (options.signal?.aborted) return null;
      const recent = (Array.isArray(summaries) ? summaries : [])
        .filter((rec) => rec && (rec.mode === '作品' || rec.mode === '选题'))
        .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))
        .slice(0, 12);
      const topics: Topic[] = [];
      for (const rec of recent) {
        if (options.signal?.aborted) return null;
        try {
          const study = (await window.inkforge.research('load', rec.id)) as Study;
          if (Array.isArray(study?.topics)) {
            for (const t of study.topics) {
              if (t && t.title) topics.push(t);
            }
          }
        } catch {
          // Skip unreadable record
        }
      }
      if (options.signal?.aborted) return null;
      const chosen = pickRandomOne(topics);
      if (!chosen) return null;
      return {
        title: chosen.title,
        platform: '我的选题收藏',
        genre: chosen.genre,
        tags: chosen.tags,
        intro: chosen.idea,
        sourceKind: 'local_library',
      };
    } catch {
      return null;
    }
  }

  try {
    const now = Date.now();
    const cache = readBoardCache();
    const localPool: QuickPlayInspirationRef[] = [];

    // 1. Fresh cached board items (within 12 hours)
    for (const entry of Object.values(cache)) {
      if (entry && now - entry.fetchedAt < BOARD_CACHE_TTL_MS && Array.isArray(entry.items)) {
        localPool.push(...entry.items);
      }
    }

    // 2. Local research library (up to 6 most recent records, lightweight metadata only)
    if (window.inkforge?.research) {
      try {
        const summaries = (await window.inkforge.research('list')) as Summary[];
        if (options.signal?.aborted) return null;
        const recent = Array.isArray(summaries) ? summaries.slice(0, 6) : [];
        for (const rec of recent) {
          if (options.signal?.aborted) return null;
          try {
            const study = (await window.inkforge.research('load', rec.id)) as Study;
            if (Array.isArray(study?.books) && study.books.length > 0) {
              for (const b of study.books.slice(0, 20)) {
                const ref = toInspirationRef(b, 'local_library');
                if (ref) localPool.push(ref);
              }
            } else if (study?.name) {
              const introSource = (study.source || study.brief || study.report || '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 240);
              if (introSource.length >= 20) {
                localPool.push({
                  title: study.name.replace(/[《》]/g, '').trim(),
                  platform: '本地选材库',
                  genre: study.mode || '',
                  tags: '',
                  intro: introSource,
                  sourceKind: 'local_library',
                });
              }
            }
          } catch {
            // Skip unreadable record
          }
        }
      } catch {
        // Research library unavailable, continue to live board fallback
      }
    }

    const cleanedLocal = dedupe(localPool);
    const localMatched = filterByGenre(cleanedLocal, options.genreId);
    if (localMatched.length > 0) {
      return pickRandomOne(localMatched);
    }

    // 3. Collect 1 live public board if local pool has no match for this genre
    if (window.inkforge?.research && !options.signal?.aborted) {
      const boardKeys = GENRE_BOARD_KEYS[options.genreId] ?? GENRE_BOARD_KEYS.random;
      const chosenKey = pickRandomOne(boardKeys);
      if (chosenKey) {
        const cached = cache[chosenKey];
        let liveItems: QuickPlayInspirationRef[] = [];
        if (cached && now - cached.fetchedAt < BOARD_CACHE_TTL_MS && Array.isArray(cached.items)) {
          liveItems = cached.items;
        } else {
          try {
            const rows = (await window.inkforge.research('collect', chosenKey)) as Book[];
            if (options.signal?.aborted) return null;
            liveItems = (Array.isArray(rows) ? rows : [])
              .map((b) => toInspirationRef(b, 'live_board'))
              .filter((x): x is QuickPlayInspirationRef => x !== null)
              .slice(0, 40);
            if (liveItems.length > 0) {
              cache[chosenKey] = { fetchedAt: now, items: liveItems };
              writeBoardCache(cache);
            }
          } catch {
            // Network/board failure: silently fall back
          }
        }

        const cleanedLive = dedupe(liveItems);
        const liveMatched = filterByGenre(cleanedLive, options.genreId);
        if (liveMatched.length > 0) {
          return pickRandomOne(liveMatched);
        }
        // For serious literature, don't force unrelated web-novel爽文 samples
        if (options.genreId !== 'serious_lit' && cleanedLive.length > 0) {
          return pickRandomOne(cleanedLive);
        }
      }
    }

    // Fallback for non-serious genres if any local item exists
    if (options.genreId !== 'serious_lit' && cleanedLocal.length > 0) {
      return pickRandomOne(cleanedLocal);
    }
    return null;
  } catch {
    return null;
  }
}

function formatInspirationPromptBlock(ref: QuickPlayInspirationRef): string {
  const meta = [ref.platform, ref.genre, ref.tags].filter(Boolean).join(' · ');
  const introText = ref.intro ? ref.intro.slice(0, 240) : '（无简介，仅参考书名与题材方向）';
  return [
    '【轻量市场灵感参考】',
    `参考作品方向：${meta || '热门网文'}`,
    `参考看点/简介：${introText}`,
    '硬性要求：仅借鉴其抓人的核心看点结构、读者期待与开局节奏；书名、主角姓名、人物关系、世界观与具体事件必须 100% 全新原创，严禁照搬原书人物与情节。',
  ].join('\n');
}

const TERMINAL_PUNCT_RE = /[。！？!?…—」』”’》）】\]）]$/;
const TRAILING_OPEN_RE = /[，、：:,;；“‘「『（(\-]$/;

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function isLikelyCutOff(text: string, finishReason?: string): boolean {
  const trimmed = text.trimEnd();
  if (trimmed.length < 120) return false;
  if (finishReason === 'length') return true;
  if (TRAILING_OPEN_RE.test(trimmed)) return true;

  const lastPara = trimmed.split('\n').pop() ?? trimmed;
  const openQuotes = (lastPara.match(/“/g) ?? []).length;
  const closeQuotes = (lastPara.match(/”/g) ?? []).length;
  if (openQuotes > closeQuotes) return true;

  return !TERMINAL_PUNCT_RE.test(trimmed);
}

function stitchSeamlessTail(base: string, tail: string): string {
  const left = base.trimEnd();
  const right = tail.replace(/^\s+/, '');
  if (!right) return left;

  const maxCheck = Math.min(24, left.length, right.length);
  for (let len = maxCheck; len >= 2; len -= 1) {
    if (left.slice(-len) === right.slice(0, len)) {
      return `${left}${right.slice(len)}`;
    }
  }
  return `${left}${right}`;
}

export function loadQuickPlayBooks(): QuickPlayBook[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QuickPlayBook[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((b) => b && typeof b.id === 'string' && Array.isArray(b.chapters))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  } catch {
    return [];
  }
}

export function saveQuickPlayBooks(books: QuickPlayBook[]): void {
  const trimmed = books.slice(0, MAX_SAVED_BOOKS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed.slice(0, 10)));
    } catch {
      // Ignore storage quota errors
    }
  }
}

function buildCompactSummary(content: string): string {
  const cleaned = content
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (cleaned.length === 0) return '';
  const head = cleaned.slice(0, 2).join(' ').slice(0, 95);
  const tail = cleaned.slice(-2).join(' ').slice(-95);
  return head === tail ? head : `${head} …… ${tail}`;
}

function cleanTitleText(raw: string): string {
  return raw
    .replace(/^#+\s*/, '')
    .replace(/^\*+|\*+$/g, '')
    .replace(/[《》【】「」"'`]/g, '')
    .trim();
}

function cleanChapterTitle(raw: string, fallback: string): string {
  const cleaned = cleanTitleText(raw)
    .replace(/^第[一二三四五六七八九十百千万0-9]+[章节回][\s·：:、-]*/, '')
    .trim();
  return cleaned || fallback;
}

export interface CreateQuickPlayBookOptions {
  genreId: QuickPlayGenreId;
  mood: QuickPlayMoodId;
  lengthId: QuickPlayLengthId;
  seedHint?: string;
  inspirationRef?: QuickPlayInspirationRef;
  customProtagonist?: string;
  customGoldenFinger?: string;
}

export function createPendingQuickPlayBook(
  options: CreateQuickPlayBookOptions
): QuickPlayBook {
  const concreteGenre =
    options.genreId === 'random'
      ? pickRandomConcreteGenre()
      : getGenreOption(options.genreId);

  const randomSubGenre =
    concreteGenre.subGenres[
      Math.floor(Math.random() * concreteGenre.subGenres.length)
    ] ?? concreteGenre.label;

  const now = new Date().toISOString();
  return {
    id: makeId('qp'),
    title: `${randomSubGenre}·随机开卷`,
    genreId: concreteGenre.id as Exclude<QuickPlayGenreId, 'random'>,
    genreLabel: concreteGenre.label,
    subGenre: randomSubGenre,
    mood: options.mood,
    lengthId: options.lengthId,
    tagline: '',
    synopsis: '',
    protagonist: { name: '', role: '', trait: '', voice: '' },
    supportingCast: [],
    worldSetting: '',
    hiddenArc: '',
    narrativeVoice: concreteGenre.styleGuide,
    seedHint: options.seedHint?.trim() || undefined,
    inspirationRef: options.inspirationRef,
    customProtagonist: options.customProtagonist?.trim() || undefined,
    customGoldenFinger: options.customGoldenFinger?.trim() || undefined,
    chapters: [],
    createdAt: now,
    updatedAt: now,
  };
}

function extractTaggedBlock(text: string, labels: string[]): string {
  const labelPattern = labels.join('|');
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let capturing = false;
  const collected: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const match = trimmed.match(
      new RegExp(`^(?:【(?:${labelPattern})】|(?:${labelPattern})\\s*[:：])\\s*(.*)$`)
    );
    if (match) {
      capturing = true;
      if (match[1].trim()) {
        collected.push(match[1].trim());
      }
      continue;
    }
    if (capturing) {
      if (/^(?:【[^】]{1,12}】|[\u4e00-\u9fa5]{2,8}\s*[:：])/.test(trimmed)) {
        break;
      }
      if (trimmed) {
        collected.push(trimmed);
      }
    }
  }
  return collected.join('\n').trim();
}

export interface OpeningPlanResult {
  bookTitle?: string;
  synopsis?: string;
  worldSetting?: string;
  chapter1Plan?: string;
  hiddenArc?: string;
  protagonist?: { name: string; role: string; trait: string };
  goldenFinger?: string;
  openingPlan?: string;
}

function parseProtagonistBlock(
  raw: string
): { name: string; role: string; trait: string } | undefined {
  const text = raw.replace(/\r\n/g, '\n').trim();
  if (!text) return undefined;
  const match = text.match(/^([^，,、：:\s]+)(?:[，,、：:\s]+([\s\S]*))?$/);
  const name = (match?.[1] ?? '').trim();
  if (!name) return undefined;
  const rest = (match?.[2] ?? '').replace(/\s*\n\s*/g, ' ').trim();
  if (!rest) {
    return { name, role: '', trait: '' };
  }
  const firstSegment = rest.split(/[，,、；;]/)[0]?.trim() ?? '';
  return {
    name,
    role: firstSegment,
    trait: rest,
  };
}

export async function planQuickPlayOpening(options: {
  book: QuickPlayBook;
  profileId?: string | null;
  profileSnapshotId?: string;
  signal?: AbortSignal;
}): Promise<OpeningPlanResult> {
  const { book } = options;
  const genreOpt = getGenreOption(book.genreId);
  const isSeriousLit = book.genreId === 'serious_lit';
  const diversitySeed = Math.floor(1000 + Math.random() * 9000);

  const systemPrompt = [
    '你是中文小说策划编辑，请用极简纯文本为本次盲盒开书快速构思要点（总字数控制在 220 字左右）。',
    '不要输出 JSON，不要写解释，不要写长篇大纲，尽量按以下标签各写一两句话：',
    '【书名】有辨识度的书名（不带书名号）',
    '【简介】40-80字核心看点',
    '【主角】主角姓名＋身份＋一句话性格（例：沈砚，落魄账房，嘴硬心软）',
    '【金手指】主角的核心优势/系统/异能/依仗，一句话（严肃文学写「核心依仗」，禁止系统流）',
    '【背景】世界与处境一两句',
    '【第一章要点】开篇场景、核心冲突与收尾落点（3-4拍短句）',
    '【后续方向】一句话主线悬念，供后续章节参考',
    isSeriousLit
      ? '注意：本次为严肃文学，严禁系统、金手指、打脸套路，重人物处境与现实质感。'
      : '注意：拒绝“叶辰/林枫/苏清雪”等泛滥模板名，开局直接落入具体事件。',
  ].join('\n');

  const variantSource = book.variantSource;
  const originalBlock = variantSource
    ? [
        '【原作设定】',
        `书名：${variantSource.title.trim() || '无'}`,
        `简介：${variantSource.synopsis.trim() || '无'}`,
        `主角：${
          variantSource.protagonist.name.trim()
            ? `${variantSource.protagonist.name.trim()}${
                variantSource.protagonist.role.trim()
                  ? `（${variantSource.protagonist.role.trim()}）`
                  : ''
              }——${variantSource.protagonist.trait.trim() || '无'}`
            : '无'
        }`,
        `金手指：${(variantSource.goldenFinger ?? '').trim() || '无'}`,
        `世界背景：${variantSource.worldSetting.trim() || '无'}`,
      ].join('\n')
    : '';
  const variationLine = book.variationHint
    ? `【变体要求】${book.variationHint}${
        variantSource
          ? '（请严格按要求决定哪些沿用【原作设定】、哪些更换：要求保留的部分必须与原作一致，要求更换的部分必须明显不同）'
          : ''
      }`
    : '';

  const userPrompt = [
    `【随机灵感编号】#${diversitySeed}`,
    `【分类】${book.genreLabel} · ${book.subGenre}｜【风味】${book.mood}`,
    `【品类气质】${genreOpt.styleGuide}`,
    book.customProtagonist ? `【读者指定主角】${book.customProtagonist}（必须采用）` : '',
    book.customGoldenFinger ? `【读者指定金手指】${book.customGoldenFinger}（必须采用）` : '',
    originalBlock,
    variationLine,
    book.inspirationRef ? formatInspirationPromptBlock(book.inspirationRef) : '',
    book.seedHint ? `【读者脑洞彩蛋】${book.seedHint}` : '【读者脑洞】无，请自由发挥新鲜开局',
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await runAiStreamOnce({
    profileId: options.profileId,
    profileSnapshotId: options.profileSnapshotId,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: isSeriousLit ? 0.85 : 0.92,
    maxTokens: 2048,
    signal: options.signal,
  });

  if (res.aborted || !res.content.trim()) {
    return {};
  }

  const raw = res.content;
  const bookTitleRaw = extractTaggedBlock(raw, ['书名']);
  const synopsis = extractTaggedBlock(raw, ['简介', '一句话简介']);
  const protagonistRaw = extractTaggedBlock(raw, ['主角']);
  const goldenFinger = extractTaggedBlock(raw, ['金手指', '核心依仗']);
  const worldSetting = extractTaggedBlock(raw, ['背景', '主角与背景', '背景与主角', '核心设定']);
  const chapter1Plan = extractTaggedBlock(raw, ['第一章要点', '第1章要点', '开篇要点', '第一章']);
  const hiddenArc = extractTaggedBlock(raw, ['后续方向', '后续走向', '主线方向']);

  return {
    bookTitle: bookTitleRaw ? cleanTitleText(bookTitleRaw) : undefined,
    synopsis: synopsis || undefined,
    worldSetting: worldSetting || undefined,
    chapter1Plan: chapter1Plan || undefined,
    hiddenArc: hiddenArc || undefined,
    protagonist: protagonistRaw ? parseProtagonistBlock(protagonistRaw) : undefined,
    goldenFinger: goldenFinger || undefined,
    openingPlan: chapter1Plan || undefined,
  };
}

export interface NextChapterPlanResult {
  nextChapterPlan: string;
  hiddenArc?: string;
}

export async function planQuickPlayNextChapter(options: {
  book: QuickPlayBook;
  nextChapterNo: number;
  profileId?: string | null;
  profileSnapshotId?: string;
  signal?: AbortSignal;
}): Promise<NextChapterPlanResult | null> {
  const { book, nextChapterNo } = options;
  if (book.chapters.length === 0) return null;

  const genreOpt = getGenreOption(book.genreId);
  const lastChapter = book.chapters[book.chapters.length - 1];
  const historySummary = book.chapters
    .slice(-6)
    .map(
      (ch) =>
        `第${ch.chapterNo}章《${ch.title}》：${ch.summary || buildCompactSummary(ch.content)}`
    )
    .join('\n');

  const systemPrompt = [
    '你是中文小说剧情策划助手。请根据前文内容，用极简纯文本为下一章拟定剧情要点（总字数控制在 180 字以内）。',
    '不要写正文，不要输出 JSON，不要解释，按以下标签输出：',
    '【下一章要点】用 3-4 条短拍写清下一章发生什么、核心冲突/转折、章末落在哪',
    '【后续方向】一句话更新当前长线悬念或冲突方向',
  ].join('\n');

  const protagonistLine = book.protagonist.name
    ? `（主角：${book.protagonist.name}，${book.protagonist.trait}）`
    : '';

  const userParts = [
    `【书名】《${book.title}》｜【分类】${book.genreLabel} · ${book.subGenre}｜【风味】${book.mood}`,
    `【品类气质】${genreOpt.styleGuide}`,
    book.worldSetting ? `【主角与背景】${book.worldSetting}${protagonistLine}` : '',
    book.goldenFinger ? `【金手指】${book.goldenFinger}` : '',
    book.hiddenArc ? `【当前主线方向】${book.hiddenArc}` : '',
    `【前文脉络】\n${historySummary}`,
    `【上一章结尾】\n${lastChapter.content.slice(-900)}`,
    `请规划第 ${nextChapterNo} 章的剧情要点：`,
  ].filter(Boolean);

  const res = await runAiStreamOnce({
    profileId: options.profileId,
    profileSnapshotId: options.profileSnapshotId,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userParts.join('\n\n') },
    ],
    temperature: 0.72,
    maxTokens: 2048,
    signal: options.signal,
  });

  if (res.aborted || !res.content.trim()) {
    return null;
  }

  const nextChapterPlan =
    extractTaggedBlock(res.content, ['下一章要点', '本章要点', `第${nextChapterNo}章要点`]) ||
    res.content.trim();
  const hiddenArc = extractTaggedBlock(res.content, ['后续方向', '后续走向', '主线方向']);

  return {
    nextChapterPlan,
    hiddenArc: hiddenArc || undefined,
  };
}

interface RepairCutOffParams {
  currentText: string;
  finishReason?: string;
  targetWords: number;
  isSeriousLit: boolean;
  profileId?: string | null;
  profileSnapshotId?: string;
  signal?: AbortSignal;
  onUpdate: (patchedText: string) => void;
  onStageChange?: (hint: string) => void;
}

async function repairCutOffIfNeeded(params: RepairCutOffParams): Promise<string> {
  let text = params.currentText;
  let lastFinishReason = params.finishReason;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (params.signal?.aborted) return text;
    if (!isLikelyCutOff(text, lastFinishReason)) return text;

    const currentWords = countTextWords(text).total;
    const needsContinuePlot =
      lastFinishReason === 'length' && currentWords < params.targetWords * 0.75;

    params.onStageChange?.(
      needsContinuePlot
        ? `检测到输出被截断（当前 ${currentWords} 字），正在无缝补完本章剩余剧情（${attempt}/2）…`
        : `检测到句尾被截断，正在自动无缝补全收尾（${attempt}/2）…`
    );

    const tailContext = text.trimEnd().slice(-1400);
    const sysPrompt = needsContinuePlot
      ? [
          '你是中文小说无缝续补助手。上一段正文因长度限制在半途被截断。',
          '请直接从最后一个字紧接着往下写，补完本章剩余情节并自然收尾，严禁重复已写出的文字，严禁输出标题或任何解释。',
          params.isSeriousLit
            ? '保持文学质感与克制留白，不要使用网文套路化收尾。'
            : '保持原有文风节奏与人物状态，顺势收在本章落点上。',
        ].join('\n')
      : [
          '你是中文小说无痕补全助手。下面一段正文在句尾被意外截断。',
          '请严格从最后一个字紧接着补完未说完的句子和当前自然段收尾，严禁重复已写出的文字，严禁输出任何解释或标题（约 100~350 字即可）。',
        ].join('\n');

    let repairBuf = '';
    const repairRes = await runAiStreamOnce({
      profileId: params.profileId,
      profileSnapshotId: params.profileSnapshotId,
      messages: [
        { role: 'system', content: sysPrompt },
        {
          role: 'user',
          content: `【被截断的正文末尾】\n${tailContext}\n\n请紧接最后一个字无缝补全：`,
        },
      ],
      temperature: params.isSeriousLit ? 0.72 : 0.78,
      maxTokens: 3072,
      signal: params.signal,
      onChunk: (_acc, delta) => {
        if (delta) {
          repairBuf += delta;
          params.onUpdate(stitchSeamlessTail(text, repairBuf));
        }
      },
    });

    if (repairRes.aborted) {
      return repairBuf ? stitchSeamlessTail(text, repairBuf) : text;
    }

    const patch = (repairRes.content || repairBuf).trim();
    if (!patch) return text;

    text = stitchSeamlessTail(text, patch);
    lastFinishReason = repairRes.finishReason;
    params.onUpdate(text);
  }

  return text;
}

export interface ParsedFirstChapter {
  bookTitle: string;
  synopsis: string;
  chapterTitle: string;
  content: string;
}

function parseFirstChapterOutput(
  raw: string,
  fallbackBookTitle: string,
  fallbackSynopsis: string
): ParsedFirstChapter {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  let bookTitle = '';
  let synopsis = '';
  let chapterTitle = '';
  let bodyStartIdx = 0;

  const scanLimit = Math.min(lines.length, 10);
  let consumedAnyHeader = false;

  for (let i = 0; i < scanLimit; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      if (consumedAnyHeader) {
        bodyStartIdx = i + 1;
      }
      continue;
    }

    const bookMatch = trimmed.match(/^(?:【书名】|书名\s*[:：])\s*(.+)$/);
    if (bookMatch && !bookTitle) {
      bookTitle = cleanTitleText(bookMatch[1]);
      consumedAnyHeader = true;
      bodyStartIdx = i + 1;
      continue;
    }

    const synMatch = trimmed.match(/^(?:【简介】|简介\s*[:：]|一句话简介\s*[:：])\s*(.+)$/);
    if (synMatch && !synopsis) {
      synopsis = synMatch[1].trim();
      consumedAnyHeader = true;
      bodyStartIdx = i + 1;
      continue;
    }

    const chMatch = trimmed.match(
      /^(?:【章名】|章名\s*[:：]|章节名\s*[:：]|第[一1]章[\s·：:、-]+)\s*(.+)$/
    );
    if (chMatch && !chapterTitle) {
      chapterTitle = cleanChapterTitle(chMatch[1], '初入局中');
      consumedAnyHeader = true;
      bodyStartIdx = i + 1;
      continue;
    }

    break;
  }

  const content = lines.slice(bodyStartIdx).join('\n').trim();

  return {
    bookTitle: bookTitle || fallbackBookTitle,
    synopsis: synopsis || fallbackSynopsis,
    chapterTitle: chapterTitle || '初入局中',
    content: content || (consumedAnyHeader ? '' : normalized.trim()),
  };
}

function parseContinuationOutput(
  raw: string,
  fallbackTitle: string
): { title: string; content: string } {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const firstNonEmptyIdx = lines.findIndex((l) => l.trim().length > 0);
  if (firstNonEmptyIdx < 0) {
    return { title: fallbackTitle, content: '' };
  }
  const firstLine = lines[firstNonEmptyIdx].trim();
  const titleMatch = firstLine.match(
    /^(?:【章名】|章名\s*[:：]|第[一二三四五六七八九十百千万0-9]+章[\s·：:、-]+)\s*(.+)$/
  );
  if (titleMatch) {
    const parsedTitle = cleanChapterTitle(titleMatch[1], fallbackTitle);
    const body = lines
      .slice(firstNonEmptyIdx + 1)
      .join('\n')
      .trim();
    return { title: parsedTitle, content: body };
  }
  return {
    title: fallbackTitle,
    content: normalized.trim(),
  };
}

export interface StreamFirstChapterOptions {
  book: QuickPlayBook;
  chapterPlan?: string;
  profileId?: string | null;
  profileSnapshotId?: string;
  signal?: AbortSignal;
  onChunk?: (parsed: ParsedFirstChapter, reasoningDelta: string) => void;
  onStageChange?: (hint: string) => void;
}

export async function streamQuickPlayFirstChapter(
  options: StreamFirstChapterOptions
): Promise<{
  bookTitle: string;
  synopsis: string;
  chapter: QuickPlayChapter;
  aborted: boolean;
}> {
  const { book } = options;
  const genreOpt = getGenreOption(book.genreId);
  const lengthOpt = getLengthOption(book.lengthId);
  const isSeriousLit = book.genreId === 'serious_lit';
  const hasPrePlan = Boolean(options.chapterPlan?.trim());
  const diversitySeed = Math.floor(1000 + Math.random() * 9000);

  const systemPrompt = [
    isSeriousLit
      ? '你是一位兼具叙事掌控力与文学深度的中文小说家，正在为读者创作一部严肃文学小说的开篇第一章。'
      : '你是一位深谙中文网文节奏与故事张力的畅销小说作家，正在为读者“盲盒开书”，直接写出让人一眼上头的原创小说第一章。',
    '',
    hasPrePlan
      ? '【输出格式（第一行输出章名，空一行直接写正文）】\n【章名】第一章章名（4-12字，不带“第一章”前缀）\n\n（本章剧情要点已事先构思完毕，请直接专注画面、动作与对话落笔写正文，无需再长篇规划大纲。）'
      : '【开头格式（尽量按以下三行起头，然后空一行直接写正文）】\n【书名】起一个有辨识度的书名（不带书名号）\n【简介】用一两句话概括核心看点（40-90字）\n【章名】第一章章名（4-12字，不带“第一章”前缀）',
    '',
    '【写作要求】',
    `1. 严格贴合品类气质：${genreOpt.styleGuide}`,
    '2. 主角与人物名字自然有记忆点，拒绝“叶辰/林枫/苏清雪”等过度泛滥模板名。',
    '3. 拒绝高频 AI 套词（如“空气仿佛凝固”“嘴角勾起一抹弧度”“眼中闪过一丝复杂”“一股莫名的情绪涌上心头”）。',
    isSeriousLit
      ? '4. 严禁出现系统、金手指、打脸装逼等网文套路，重人物处境、时代细节、白描与文学余韵。'
      : '4. 开局直接落入具体事件、冲突或画面，拒绝大段世界观说明书；章末自然留下让人想继续看下一章的期待。',
    `5. 本章正文约 ${lengthOpt.targetWords} 字，每个自然段独立成行；写到目标字数附近稳稳收尾，不要输出任何说明或“未完待续”。`,
  ].join('\n');

  const protagonistLine = book.protagonist.name
    ? `（主角：${book.protagonist.name}，${book.protagonist.trait}）`
    : '';

  const userParts = [
    hasPrePlan ? `【书名】《${book.title}》` : `【随机灵感编号】#${diversitySeed}`,
    `【小说分类】${book.genreLabel} · ${book.subGenre}｜【阅读风味】${book.mood}`,
    book.synopsis ? `【简介】${book.synopsis}` : '',
    book.worldSetting ? `【主角与背景】${book.worldSetting}${protagonistLine}` : '',
    book.goldenFinger ? `【金手指】${book.goldenFinger}` : '',
    book.variationHint ? `【变体要求】${book.variationHint}` : '',
    book.hiddenArc ? `【后续主线参考（本章不必写完）】${book.hiddenArc}` : '',
    hasPrePlan ? `【本章已定剧情要点】\n${options.chapterPlan!.trim()}` : '',
    !hasPrePlan && book.inspirationRef
      ? formatInspirationPromptBlock(book.inspirationRef)
      : '',
    book.seedHint ? `【读者自选脑洞彩蛋】${book.seedHint}` : '',
    `请直接开始创作第一章正文（约 ${lengthOpt.targetWords} 字）：`,
  ].filter(Boolean);

  options.onStageChange?.('正在流式现写第一章正文…');

  const res = await runAiStreamOnce({
    profileId: options.profileId,
    profileSnapshotId: options.profileSnapshotId,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userParts.join('\n\n') },
    ],
    temperature: isSeriousLit ? 0.85 : 0.9,
    maxTokens: lengthOpt.maxTokens,
    signal: options.signal,
    onChunk: (acc, _delta, reasoningDelta) => {
      const parsed = parseFirstChapterOutput(acc, book.title, book.synopsis);
      options.onChunk?.(parsed, reasoningDelta);
    },
  });

  const finalParsed = parseFirstChapterOutput(res.content, book.title, book.synopsis);
  let finalContent = finalParsed.content;

  if (!res.aborted && finalContent.trim()) {
    finalContent = await repairCutOffIfNeeded({
      currentText: finalContent,
      finishReason: res.finishReason,
      targetWords: lengthOpt.targetWords,
      isSeriousLit,
      profileId: options.profileId,
      profileSnapshotId: options.profileSnapshotId,
      signal: options.signal,
      onStageChange: options.onStageChange,
      onUpdate: (patched) => {
        options.onChunk?.(
          {
            ...finalParsed,
            content: patched,
          },
          ''
        );
      },
    });
  }

  const chapter: QuickPlayChapter = {
    id: makeId('qpch'),
    chapterNo: 1,
    title: finalParsed.chapterTitle,
    content: finalContent,
    summary: buildCompactSummary(finalContent),
    createdAt: new Date().toISOString(),
  };

  return {
    bookTitle: finalParsed.bookTitle,
    synopsis: finalParsed.synopsis,
    chapter,
    aborted: res.aborted,
  };
}

export interface StreamQuickPlayChapterOptions {
  book: QuickPlayBook;
  chapterNo: number;
  chapterTitleHint?: string;
  chapterPlan?: string;
  userDirection?: string;
  previousChapters?: QuickPlayChapter[];
  profileId?: string | null;
  profileSnapshotId?: string;
  signal?: AbortSignal;
  onChunk?: (parsedTitle: string, bodyContent: string, reasoningDelta: string) => void;
  onStageChange?: (hint: string) => void;
}

export async function streamQuickPlayChapter(
  options: StreamQuickPlayChapterOptions
): Promise<{ chapter: QuickPlayChapter; aborted: boolean }> {
  const { book, chapterNo } = options;
  const genreOpt = getGenreOption(book.genreId);
  const lengthOpt = getLengthOption(book.lengthId);
  const prevChapters = options.previousChapters ?? book.chapters;
  const lastChapter = prevChapters[prevChapters.length - 1];

  const isSeriousLit = book.genreId === 'serious_lit';
  const fallbackTitle = options.chapterTitleHint?.trim() || `续篇 ${chapterNo}`;
  const hasPrePlan = Boolean(options.chapterPlan?.trim());

  const systemPrompt = [
    isSeriousLit
      ? '你是一位兼具叙事掌控力与文学深度的中文小说家，正在继续创作这部严肃文学小说的下一章。'
      : '你是一位深谙中文网文节奏与故事张力的畅销小说作家，正在连载这部让读者欲罢不能的小说。',
    '',
    '【输出格式】',
    '1. 第一行输出本章章名：',
    '【章名】此处写章名（4-12字，不要带“第X章”前缀）',
    '2. 空一行后直接输出纯正文，不要开场白、不要解释、不要“未完待续”。',
    '3. 每个自然段独立成行，保持与前文一致的人物性格、视角与叙事节奏。',
    hasPrePlan
      ? '4. 本章剧情要点已经构思完毕，请直接专注画面、动作与对话写正文，无需耗费大量篇幅重新构思大纲。'
      : '',
    '',
    '【写作要求】',
    `1. 严格贴合品类文风：${genreOpt.styleGuide}`,
    '2. 拒绝高频 AI 套词（如“空气仿佛凝固”“嘴角勾起一抹弧度”“眼中闪过一丝复杂”）。',
    isSeriousLit
      ? '3. 注重留白、心理层次与时代细节，严禁出现网文套路化爽点或刻意说教。'
      : '3. 直接承接上一章末尾场景或情绪自然推进，不要复述前文已写过的内容；章末留出继续追更的期待感。',
    `4. 本章篇幅约 ${lengthOpt.targetWords} 字，写到目标字数附近顺势自然收尾。`,
  ]
    .filter(Boolean)
    .join('\n');

  const historySummary =
    prevChapters.length > 0
      ? prevChapters
          .slice(-6)
          .map(
            (ch) =>
              `第${ch.chapterNo}章《${ch.title}》：${ch.summary || buildCompactSummary(ch.content)}`
          )
          .join('\n')
      : '（本章为第一章）';

  const lastTail = lastChapter ? lastChapter.content.slice(-1400) : '';

  const userParts: string[] = [
    `【书名】《${book.title}》｜【分类】${book.genreLabel} · ${book.subGenre}｜【风味】${book.mood}`,
  ];

  if (book.synopsis) {
    userParts.push(`【作品简介】${book.synopsis}`);
  }
  if (book.seedHint) {
    userParts.push(`【初始脑洞】${book.seedHint}`);
  }
  if (book.worldSetting) {
    userParts.push(`【主角与背景】${book.worldSetting}`);
  }
  if (book.hiddenArc) {
    userParts.push(`【当前主线方向】${book.hiddenArc}`);
  }

  userParts.push(`【前文脉络】\n${historySummary}`);

  if (lastTail) {
    userParts.push(
      `【上一章结尾原文（请直接无缝承接，不要重复已写情节）】\n${lastTail}`
    );
  }

  if (options.userDirection?.trim()) {
    userParts.push(
      `【读者点播的本章剧情走向（必须落实）】${options.userDirection.trim()}`
    );
  } else if (hasPrePlan) {
    userParts.push(
      `【本章已定剧情要点（请直接照此落笔展开）】\n${options.chapterPlan!.trim()}`
    );
  }

  userParts.push(
    `【本次任务】请接着写第 ${chapterNo} 章完整正文（约 ${lengthOpt.targetWords} 字）。第一行写“【章名】xxx”，空一行直接写正文。`
  );

  options.onStageChange?.(`正在流式现写第 ${chapterNo} 章…`);

  const res = await runAiStreamOnce({
    profileId: options.profileId,
    profileSnapshotId: options.profileSnapshotId,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userParts.join('\n\n') },
    ],
    temperature: isSeriousLit ? 0.8 : 0.86,
    maxTokens: lengthOpt.maxTokens,
    signal: options.signal,
    onChunk: (acc, _delta, reasoningDelta) => {
      const parsed = parseContinuationOutput(acc, fallbackTitle);
      options.onChunk?.(parsed.title, parsed.content, reasoningDelta);
    },
  });

  const finalParsed = parseContinuationOutput(res.content, fallbackTitle);
  let finalContent = finalParsed.content;

  if (!res.aborted && finalContent.trim()) {
    finalContent = await repairCutOffIfNeeded({
      currentText: finalContent,
      finishReason: res.finishReason,
      targetWords: lengthOpt.targetWords,
      isSeriousLit,
      profileId: options.profileId,
      profileSnapshotId: options.profileSnapshotId,
      signal: options.signal,
      onStageChange: options.onStageChange,
      onUpdate: (patched) => {
        options.onChunk?.(finalParsed.title, patched, '');
      },
    });
  }

  const chapter: QuickPlayChapter = {
    id: makeId('qpch'),
    chapterNo,
    title: finalParsed.title,
    content: finalContent,
    summary: buildCompactSummary(finalContent),
    directionUsed: options.userDirection?.trim() || undefined,
    createdAt: new Date().toISOString(),
  };

  return { chapter, aborted: res.aborted };
}

export function formatQuickPlayBookAsTxt(book: QuickPlayBook): string {
  const headerLines = [
    `《${book.title}》`,
    `分类：${book.genreLabel} · ${book.subGenre}｜风味：${book.mood}`,
  ];
  if (book.synopsis) {
    headerLines.push('', '【简介】', book.synopsis);
  }
  headerLines.push('', '========================================', '');

  const body = book.chapters
    .map((ch) => `第${ch.chapterNo}章 ${ch.title}\n\n${ch.content}`)
    .join('\n\n\n');

  return `${headerLines.join('\n')}${body}\n`;
}

export function applyQuickPlayBookToProject(
  baseProject: ProjectData,
  book: QuickPlayBook
): ProjectData {
  const now = new Date().toISOString();
  const volId = baseProject.volumes[0]?.id ?? makeId('vol');

  const chapters =
    book.chapters.length > 0
      ? book.chapters.map((ch, idx) => ({
          id:
            idx === 0 && baseProject.chapters[0]?.id
              ? baseProject.chapters[0].id
              : makeId('ch'),
          volumeId: volId,
          title: `第${ch.chapterNo}章 ${ch.title}`,
          content: ch.content,
          summary: ch.summary,
          notes: ch.directionUsed ? `【耍一本点播方向】${ch.directionUsed}` : '',
          order: idx,
          createdAt: ch.createdAt || now,
          updatedAt: now,
        }))
      : baseProject.chapters;

  const lore = [];
  if (book.protagonist.name) {
    const baseDesc = `${book.protagonist.role}。${book.protagonist.trait}${book.protagonist.voice ? `\n说话腔调：${book.protagonist.voice}` : ''}`;
    lore.push({
      id: makeId('lore'),
      category: 'character' as const,
      name: book.protagonist.name,
      description: book.goldenFinger
        ? `${baseDesc}\n金手指：${book.goldenFinger}`
        : baseDesc,
      tags: ['主角', book.genreLabel],
      pinned: true,
      updatedAt: now,
    });
  }
  for (const c of book.supportingCast) {
    if (!c.name) continue;
    lore.push({
      id: makeId('lore'),
      category: 'character' as const,
      name: c.name,
      description: `${c.role}。${c.trait}${c.voice ? `\n说话腔调：${c.voice}` : ''}`,
      tags: ['配角', book.subGenre],
      pinned: false,
      updatedAt: now,
    });
  }
  if (book.worldSetting) {
    lore.push({
      id: makeId('lore'),
      category: 'world' as const,
      name: `${book.title} · 世界背景`,
      description: book.worldSetting,
      tags: [book.genreLabel, book.subGenre],
      pinned: true,
      updatedAt: now,
    });
  }

  return {
    ...baseProject,
    title: book.title,
    kind: 'novel',
    description:
      book.synopsis ||
      `${book.genreLabel} · ${book.subGenre}（由「耍一本」盲盒模式转入）`,
    volumes: [
      {
        id: volId,
        title: '第一卷 · 正文',
        order: 0,
        collapsed: false,
      },
    ],
    chapters,
    lore,
    storyBrief: book.synopsis
      ? {
          overview: book.synopsis,
          currentPath: book.hiddenArc || '',
          keyConflicts: book.tagline || '',
          latestChapterNum: chapters.length,
          updatedAt: now,
        }
      : undefined,
    activeChapterId: chapters[chapters.length - 1]?.id ?? chapters[0]?.id,
    updatedAt: now,
  };
}

export const QUICK_PLAY_VARIATION_LABELS: Record<QuickPlayVariationKind, string> = {
  protagonist: '换主角',
  golden_finger: '换金手指',
  world: '换世界',
  reopen: '重新生成开篇',
  branch: '平行剧情分支',
};

export function createQuickPlayVariantBook(
  source: QuickPlayBook,
  kind: QuickPlayVariationKind,
  atChapterIndex: number
): QuickPlayBook {
  const now = new Date().toISOString();
  const label = QUICK_PLAY_VARIATION_LABELS[kind];
  const base: QuickPlayBook = {
    id: makeId('qp'),
    title: source.title,
    genreId: source.genreId,
    genreLabel: source.genreLabel,
    subGenre: source.subGenre,
    mood: source.mood,
    lengthId: source.lengthId,
    tagline: source.tagline,
    synopsis: source.synopsis,
    protagonist: { ...source.protagonist },
    supportingCast: source.supportingCast.map((c) => ({ ...c })),
    worldSetting: source.worldSetting,
    hiddenArc: source.hiddenArc,
    narrativeVoice: source.narrativeVoice,
    seedHint: source.seedHint,
    inspirationRef: source.inspirationRef,
    goldenFinger: source.goldenFinger,
    openingPlan: source.openingPlan,
    customProtagonist: source.customProtagonist,
    customGoldenFinger: source.customGoldenFinger,
    chapters: [],
    promotedProjectId: undefined,
    nextChapterPlan: undefined,
    nextChapterPlanForNo: undefined,
    variantOf: source.id,
    variationLabel: label,
    createdAt: now,
    updatedAt: now,
  };

  if (kind === 'branch') {
    const branchFromChapterNo = atChapterIndex + 1;
    return {
      ...base,
      chapters: source.chapters.slice(0, atChapterIndex + 1),
      branchFromChapterNo,
      title: source.title,
      synopsis: source.synopsis,
      protagonist: { ...source.protagonist },
      goldenFinger: source.goldenFinger,
      worldSetting: source.worldSetting,
      hiddenArc: source.hiddenArc,
      openingPlan: source.openingPlan,
      supportingCast: source.supportingCast.map((c) => ({ ...c })),
      variationHint: `这是《${source.title}》的平行剧情分支：从第 ${branchFromChapterNo} 章之后走与原作截然不同的走向（改变关键事件或人物立场），人物性格与世界设定保持一致`,
    };
  }

  if (kind === 'reopen') {
    return {
      ...base,
      chapters: [],
      title: source.title,
      synopsis: source.synopsis,
      protagonist: { ...source.protagonist },
      goldenFinger: source.goldenFinger,
      worldSetting: source.worldSetting,
      hiddenArc: source.hiddenArc,
      openingPlan: source.openingPlan,
      supportingCast: source.supportingCast.map((c) => ({ ...c })),
      variationHint:
        '保持书名、主角、金手指、世界观、简介不变，只重新构思一个完全不同的第一章开局',
    };
  }

  const variationHint =
    kind === 'protagonist'
      ? `必须更换主角：与原作《${source.title}》的主角相比，身份、性别、性格至少两项不同；世界与品类保持一致`
      : kind === 'golden_finger'
        ? `保留原作《${source.title}》的主角与世界观，但把金手指换成完全不同类型的一种`
        : `保留原作《${source.title}》的主角与金手指类型，把世界背景换成另一种截然不同的世界观`;

  return {
    ...base,
    title: `${source.title}·${label}`,
    tagline: '',
    synopsis: '',
    protagonist: { name: '', role: '', trait: '', voice: '' },
    supportingCast: [],
    worldSetting: '',
    hiddenArc: '',
    openingPlan: undefined,
    goldenFinger: undefined,
    chapters: [],
    variationHint,
    variantSource: {
      title: source.title,
      synopsis: source.synopsis,
      protagonist: {
        name: source.protagonist.name,
        role: source.protagonist.role,
        trait: source.protagonist.trait,
      },
      goldenFinger: source.goldenFinger,
      worldSetting: source.worldSetting,
    },
    customProtagonist: kind === 'world' ? base.customProtagonist : undefined,
    customGoldenFinger: kind === 'world' ? base.customGoldenFinger : undefined,
  };
}

/**
 * 查找某本书所在家族：沿 variantOf 链向上找根书，返回根书 + 所有以它为根的作品（含多级嵌套变体）。
 * 按 createdAt 升序排列，根书始终排在最前；根书不在 books 中时返回空数组。
 */
export function getQuickPlayFamily(
  books: QuickPlayBook[],
  bookId: string
): QuickPlayBook[] {
  const byId = new Map<string, QuickPlayBook>();
  for (const book of books) byId.set(book.id, book);
  if (!byId.has(bookId)) return [];

  // 沿 variantOf 链向上找根书（最多 10 层防环，链断裂时把 bookId 自己当根）
  let rootId = bookId;
  let cursor: QuickPlayBook | undefined = byId.get(bookId);
  const visited = new Set<string>([bookId]);
  let broken = false;
  for (let depth = 0; depth < 10; depth += 1) {
    const parentId = cursor?.variantOf;
    if (!parentId) break;
    if (visited.has(parentId)) break;
    const parent = byId.get(parentId);
    if (!parent) {
      broken = true;
      break;
    }
    visited.add(parentId);
    rootId = parentId;
    cursor = parent;
  }
  if (broken) rootId = bookId;

  const root = byId.get(rootId);
  if (!root) return [];

  const isFromRoot = (book: QuickPlayBook): boolean => {
    if (book.id === rootId) return true;
    let cur: QuickPlayBook | undefined = book;
    const seen = new Set<string>([book.id]);
    while (cur?.variantOf) {
      const parentId = cur.variantOf;
      if (parentId === rootId) return true;
      if (seen.has(parentId)) return false;
      seen.add(parentId);
      cur = byId.get(parentId);
    }
    return false;
  };

  const rest = books
    .filter((b) => b.id !== rootId && isFromRoot(b))
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  return [root, ...rest];
}

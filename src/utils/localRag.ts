import type { ProjectData } from '../types/models';
import { splitTextIntoChapters } from './bookAnalyzer';

export interface RagPassage {
  id: string;
  sourceKind: 'chapter' | 'reference';
  chapterId?: string;
  title: string;
  excerpt: string;
  charOffset: number;
  tf: Map<string, number>;
  length: number;
}

export interface RagSearchHit {
  passage: RagPassage;
  score: number;
  matchedTerms: string[];
}

interface CachedRagIndex {
  signature: string;
  passages: RagPassage[];
  df: Map<string, number>;
  avgLen: number;
}

const STOP_WORDS = new Set([
  '的', '了', '在', '是', '我', '有', '和', '就', '不', '人', '都', '一', '一个',
  '上', '也', '很', '到', '说', '要', '去', '你', '会', '着', '没有', '看', '好',
  '自己', '这', '那', '他', '她', '它', '们', '什么', '怎么', '因为', '所以',
  '但是', '如果', '已经', '可以', '还是', '不是', '这个', '那个', '于是', '然后',
  '突然', '此刻', '如今', '此时', '这里', '那里', '只是', '便是', '却是', '道',
]);

const indexCache = new Map<string, CachedRagIndex>();

/**
 * Pure offline Chinese + alphanumeric tokenizer using bigrams + domain keywords.
 * Gives fast, accurate fuzzy phrase & semantic-neighbor matching for 500k–2M char novels
 * with zero external API latency or native binary dependencies.
 */
export function tokenizeChineseText(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\u4e00-\u9fff0-9a-z]+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const tokens: string[] = [];
  const segments = cleaned.split(/\s+/);

  for (const seg of segments) {
    if (!seg) continue;
    // Alphanumeric words
    if (/^[0-9a-z]+$/.test(seg)) {
      if (seg.length >= 2) tokens.push(seg);
      continue;
    }

    // Chinese character bigrams + trigrams (strong semantic precision for names, items, places, idioms)
    if (seg.length === 1) {
      if (!STOP_WORDS.has(seg)) tokens.push(seg);
      continue;
    }

    for (let i = 0; i < seg.length - 1; i++) {
      const bi = seg.slice(i, i + 2);
      if (!STOP_WORDS.has(bi)) {
        tokens.push(bi);
      }
      if (i + 2 < seg.length) {
        tokens.push(seg.slice(i, i + 3));
      }
    }
  }

  return tokens;
}

function buildPassagesFromText(
  sourceKind: 'chapter' | 'reference',
  title: string,
  text: string,
  chapterId?: string,
  chunkSize = 460,
  overlap = 80
): RagPassage[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (clean.length < 30) return [];

  const out: RagPassage[] = [];
  let offset = 0;
  let seq = 0;

  while (offset < clean.length) {
    let end = Math.min(offset + chunkSize, clean.length);
    if (end < clean.length) {
      const nl = clean.lastIndexOf('\n', end);
      if (nl > offset + chunkSize * 0.55) {
        end = nl;
      } else {
        const period = clean.lastIndexOf('。', end);
        if (period > offset + chunkSize * 0.55) {
          end = period + 1;
        }
      }
    }

    const excerpt = clean.slice(offset, end).trim();
    if (excerpt.length >= 24) {
      const tokens = tokenizeChineseText(`${title} ${excerpt}`);
      const tf = new Map<string, number>();
      for (const tok of tokens) {
        tf.set(tok, (tf.get(tok) ?? 0) + 1);
      }
      out.push({
        id: `${sourceKind}-${chapterId ?? title}-${seq}`,
        sourceKind,
        chapterId,
        title,
        excerpt,
        charOffset: offset,
        tf,
        length: Math.max(1, tokens.length),
      });
      seq += 1;
    }

    if (end >= clean.length) break;
    offset = Math.max(end - overlap, offset + 120);
  }

  return out;
}

function computeProjectSignature(project: ProjectData): string {
  const chSig = project.chapters
    .map((c) => `${c.id}:${c.content.length}:${c.updatedAt}`)
    .join('|');
  const refSig = project.references
    .map((r) => `${r.id}:${r.content.length}:${r.updatedAt}`)
    .join('|');
  return `${project.id}#${chSig}#${refSig}`;
}

export function getOrBuildProjectRagIndex(project: ProjectData): CachedRagIndex {
  const signature = computeProjectSignature(project);
  const cached = indexCache.get(project.id);
  if (cached && cached.signature === signature) {
    return cached;
  }

  const passages: RagPassage[] = [];
  const totalChapterChars = project.chapters.reduce((s, c) => s + c.content.length, 0);

  for (const ch of project.chapters) {
    if (ch.content.trim().length < 30) continue;
    passages.push(...buildPassagesFromText('chapter', ch.title, ch.content, ch.id));
  }

  // Only index raw reference texts if workspace chapters don't already cover the novel
  if (totalChapterChars < 2000 && project.references.length > 0) {
    for (const ref of project.references) {
      const split = splitTextIntoChapters(ref.content);
      if (split.length >= 2) {
        for (const s of split) {
          passages.push(...buildPassagesFromText('reference', s.title, s.content));
        }
      } else {
        passages.push(...buildPassagesFromText('reference', ref.title, ref.content));
      }
    }
  }

  const df = new Map<string, number>();
  let totalLen = 0;

  for (const p of passages) {
    totalLen += p.length;
    for (const term of p.tf.keys()) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const built: CachedRagIndex = {
    signature,
    passages,
    df,
    avgLen: passages.length > 0 ? totalLen / passages.length : 1,
  };

  // Keep cache bounded to 5 projects max
  if (indexCache.size >= 5) {
    const firstKey = indexCache.keys().next().value;
    if (firstKey) indexCache.delete(firstKey);
  }
  indexCache.set(project.id, built);
  return built;
}

export function searchLocalKnowledgeBase(
  project: ProjectData,
  query: string,
  options?: {
    topK?: number;
    excludeChapterId?: string;
    boostEntities?: string[];
  }
): RagSearchHit[] {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const index = getOrBuildProjectRagIndex(project);
  if (index.passages.length === 0) return [];

  const topK = options?.topK ?? 5;
  const excludeId = options?.excludeChapterId;

  // Deduplicate query terms while preserving exact phrase boosts
  const rawTokens = tokenizeChineseText(cleanQuery);
  const queryTermWeights = new Map<string, number>();
  for (const tok of rawTokens) {
    queryTermWeights.set(tok, Math.min(3, (queryTermWeights.get(tok) ?? 0) + 1));
  }

  // Exact entity matches (character names, items, locations from lore) get extra weight
  const entityPhrases = Array.from(
    new Set(
      [
        ...(options?.boostEntities ?? []),
        ...project.lore.map((l) => l.name.trim()),
      ].filter((e) => e.length >= 2 && cleanQuery.includes(e))
    )
  );

  // Also capture explicit short query phrases (2-8 chars) if user typed a manual search
  const manualPhrases = cleanQuery
    .split(/[\s,，。！？、；;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 12);

  const N = index.passages.length;
  const k1 = 1.4;
  const b = 0.65;

  const scored: RagSearchHit[] = [];

  for (const passage of index.passages) {
    if (excludeId && passage.chapterId === excludeId) continue;

    let score = 0;
    const matchedTerms: string[] = [];

    for (const [term, qWeight] of queryTermWeights.entries()) {
      const freq = passage.tf.get(term);
      if (!freq) continue;
      const docFreq = index.df.get(term) ?? 1;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const tfNorm =
        (freq * (k1 + 1)) / (freq + k1 * (1 - b + b * (passage.length / index.avgLen)));
      score += idf * tfNorm * (term.length >= 3 ? 1.35 : 1) * qWeight;
      if (matchedTerms.length < 6) matchedTerms.push(term);
    }

    // Exact phrase & entity boosts
    for (const phrase of manualPhrases) {
      if (passage.excerpt.includes(phrase) || passage.title.includes(phrase)) {
        score += 4.5;
        if (!matchedTerms.includes(phrase)) matchedTerms.unshift(phrase);
      }
    }
    for (const ent of entityPhrases) {
      if (passage.excerpt.includes(ent)) {
        score += 2.2;
      }
    }

    if (score > 0.6) {
      scored.push({
        passage,
        score,
        matchedTerms: matchedTerms.slice(0, 5),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Diversify results: avoid returning 3 adjacent chunks from the exact same chapter unless manual query
  const picked: RagSearchHit[] = [];
  const perChapterCount = new Map<string, number>();
  const maxPerChapter = topK <= 4 ? 1 : 2;

  for (const hit of scored) {
    const chKey = hit.passage.chapterId ?? hit.passage.title;
    const used = perChapterCount.get(chKey) ?? 0;
    if (used >= maxPerChapter && scored.length > topK * 2) continue;
    picked.push(hit);
    perChapterCount.set(chKey, used + 1);
    if (picked.length >= topK) break;
  }

  return picked;
}

export function getRagIndexStats(project: ProjectData): {
  passageCount: number;
  indexedChapters: number;
} {
  const idx = getOrBuildProjectRagIndex(project);
  const chapters = new Set(idx.passages.map((p) => p.chapterId ?? p.title));
  return {
    passageCount: idx.passages.length,
    indexedChapters: chapters.size,
  };
}

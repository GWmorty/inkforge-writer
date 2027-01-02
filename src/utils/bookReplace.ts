import type { ProjectData } from '../types/models';

export interface BookReplaceOptions {
  scope: 'chapter' | 'book';
  caseSensitive: boolean;
  includeLore: boolean;
  includeOutline: boolean;
  includeForeshadows: boolean;
}

export interface ChapterMatchItem {
  chapterId: string;
  chapterTitle: string;
  count: number;
  snippet: string;
}

export interface BookMatchSummary {
  totalMatches: number;
  chapterMatches: number;
  chapterItems: ChapterMatchItem[];
  loreMatches: number;
  outlineMatches: number;
  foreshadowMatches: number;
}

export interface BookReplaceResult {
  nextProject: ProjectData;
  stats: {
    chaptersChanged: number;
    chapterReplacements: number;
    loreReplacements: number;
    outlineReplacements: number;
    foreshadowReplacements: number;
    totalReplacements: number;
  };
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function makeMatcher(query: string, caseSensitive: boolean): RegExp {
  return new RegExp(escapeRegExp(query), caseSensitive ? 'g' : 'gi');
}

function countOccurrences(text: string, matcher: RegExp): number {
  if (!text) return 0;
  matcher.lastIndex = 0;
  let count = 0;
  while (matcher.exec(text) !== null) {
    count += 1;
  }
  return count;
}

function replaceLiteral(
  text: string,
  matcher: RegExp,
  replacement: string
): { text: string; count: number } {
  if (!text) return { text, count: 0 };
  matcher.lastIndex = 0;
  let count = 0;
  const next = text.replace(matcher, () => {
    count += 1;
    return replacement;
  });
  return { text: next, count };
}

function extractSnippet(text: string, matcher: RegExp): string {
  matcher.lastIndex = 0;
  const match = matcher.exec(text);
  if (!match) return '';
  const start = Math.max(0, match.index - 22);
  const end = Math.min(text.length, match.index + match[0].length + 28);
  const raw = text.slice(start, end).replace(/\s+/g, ' ');
  return `${start > 0 ? '…' : ''}${raw}${end < text.length ? '…' : ''}`;
}

export function scanBookMatches(
  project: ProjectData,
  activeChapterId: string | null,
  query: string,
  options: BookReplaceOptions
): BookMatchSummary {
  if (!query) {
    return {
      totalMatches: 0,
      chapterMatches: 0,
      chapterItems: [],
      loreMatches: 0,
      outlineMatches: 0,
      foreshadowMatches: 0,
    };
  }

  const matcher = makeMatcher(query, options.caseSensitive);
  const targetChapters =
    options.scope === 'chapter'
      ? project.chapters.filter((ch) => ch.id === activeChapterId)
      : project.chapters;

  let chapterMatches = 0;
  const chapterItems: ChapterMatchItem[] = [];
  for (const ch of targetChapters) {
    const content = ch.content ?? '';
    const count = countOccurrences(content, matcher);
    if (count > 0) {
      chapterMatches += count;
      chapterItems.push({
        chapterId: ch.id,
        chapterTitle: ch.title,
        count,
        snippet: extractSnippet(content, matcher),
      });
    }
  }

  let loreMatches = 0;
  if (options.includeLore) {
    for (const entry of project.lore) {
      loreMatches += countOccurrences(entry.name, matcher);
      loreMatches += countOccurrences(entry.description, matcher);
      for (const tag of entry.tags ?? []) {
        loreMatches += countOccurrences(tag, matcher);
      }
    }
  }

  let outlineMatches = 0;
  if (options.includeOutline) {
    for (const beat of project.outline) {
      outlineMatches += countOccurrences(beat.title, matcher);
      outlineMatches += countOccurrences(beat.goal, matcher);
    }
  }

  let foreshadowMatches = 0;
  if (options.includeForeshadows) {
    for (const item of project.foreshadows) {
      foreshadowMatches += countOccurrences(item.title, matcher);
      foreshadowMatches += countOccurrences(item.detail, matcher);
      if (item.resolvedNote) {
        foreshadowMatches += countOccurrences(item.resolvedNote, matcher);
      }
    }
  }

  return {
    totalMatches: chapterMatches + loreMatches + outlineMatches + foreshadowMatches,
    chapterMatches,
    chapterItems,
    loreMatches,
    outlineMatches,
    foreshadowMatches,
  };
}

export function applyBookReplace(
  project: ProjectData,
  activeChapterId: string | null,
  query: string,
  replacement: string,
  options: BookReplaceOptions
): BookReplaceResult {
  if (!query) {
    return {
      nextProject: project,
      stats: {
        chaptersChanged: 0,
        chapterReplacements: 0,
        loreReplacements: 0,
        outlineReplacements: 0,
        foreshadowReplacements: 0,
        totalReplacements: 0,
      },
    };
  }

  const matcher = makeMatcher(query, options.caseSensitive);
  const now = new Date().toISOString();

  let chaptersChanged = 0;
  let chapterReplacements = 0;
  const nextChapters = project.chapters.map((ch) => {
    if (options.scope === 'chapter' && ch.id !== activeChapterId) {
      return ch;
    }
    const res = replaceLiteral(ch.content ?? '', matcher, replacement);
    if (res.count === 0) return ch;
    chaptersChanged += 1;
    chapterReplacements += res.count;
    return { ...ch, content: res.text, updatedAt: now };
  });

  let loreReplacements = 0;
  const nextLore = options.includeLore
    ? project.lore.map((entry) => {
        const nameRes = replaceLiteral(entry.name, matcher, replacement);
        const descRes = replaceLiteral(entry.description, matcher, replacement);
        let tagCount = 0;
        const nextTags = (entry.tags ?? []).map((tag) => {
          const r = replaceLiteral(tag, matcher, replacement);
          tagCount += r.count;
          return r.text;
        });
        const total = nameRes.count + descRes.count + tagCount;
        if (total === 0) return entry;
        loreReplacements += total;
        return {
          ...entry,
          name: nameRes.text,
          description: descRes.text,
          tags: nextTags,
          updatedAt: now,
        };
      })
    : project.lore;

  let outlineReplacements = 0;
  const nextOutline = options.includeOutline
    ? project.outline.map((beat) => {
        const titleRes = replaceLiteral(beat.title, matcher, replacement);
        const goalRes = replaceLiteral(beat.goal, matcher, replacement);
        const total = titleRes.count + goalRes.count;
        if (total === 0) return beat;
        outlineReplacements += total;
        return {
          ...beat,
          title: titleRes.text,
          goal: goalRes.text,
          updatedAt: now,
        };
      })
    : project.outline;

  let foreshadowReplacements = 0;
  const nextForeshadows = options.includeForeshadows
    ? project.foreshadows.map((item) => {
        const titleRes = replaceLiteral(item.title, matcher, replacement);
        const detailRes = replaceLiteral(item.detail, matcher, replacement);
        const noteRes = item.resolvedNote
          ? replaceLiteral(item.resolvedNote, matcher, replacement)
          : { text: item.resolvedNote, count: 0 };
        const total = titleRes.count + detailRes.count + noteRes.count;
        if (total === 0) return item;
        foreshadowReplacements += total;
        return {
          ...item,
          title: titleRes.text,
          detail: detailRes.text,
          ...(item.resolvedNote !== undefined ? { resolvedNote: noteRes.text } : {}),
          updatedAt: now,
        };
      })
    : project.foreshadows;

  const totalReplacements =
    chapterReplacements + loreReplacements + outlineReplacements + foreshadowReplacements;

  if (totalReplacements === 0) {
    return {
      nextProject: project,
      stats: {
        chaptersChanged: 0,
        chapterReplacements: 0,
        loreReplacements: 0,
        outlineReplacements: 0,
        foreshadowReplacements: 0,
        totalReplacements: 0,
      },
    };
  }

  return {
    nextProject: {
      ...project,
      chapters: nextChapters,
      lore: nextLore,
      outline: nextOutline,
      foreshadows: nextForeshadows,
      updatedAt: now,
    },
    stats: {
      chaptersChanged,
      chapterReplacements,
      loreReplacements,
      outlineReplacements,
      foreshadowReplacements,
      totalReplacements,
    },
  };
}

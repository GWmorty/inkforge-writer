import type { Book } from '../../types/research';
export const identity = (b: Book) => JSON.stringify([b.platform, b.title, b.author]);
export const unique = (books: Book[]) =>
  Array.from(new Map(books.map((b) => [identity(b), b])).values());
export function numberOf(s: string) {
  const n = s.replaceAll(',', '').match(/[\d.]+/);
  return n ? Number(n[0]) * (s.includes('亿') ? 1e8 : s.includes('万') ? 1e4 : 1) : NaN;
}
function median(nums: number[]) {
  const a = nums.filter(Number.isFinite).sort((a, b) => a - b);
  return a.length
    ? Number(((a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2).toFixed(2))
    : '—';
}
export function stats(rows: Book[]) {
  const books = unique(rows);
  const groups = new Map<string, Book[]>();
  for (const b of books) {
    const unit = b.heat.replace(/[\d.,万亿\s人]/g, '');
    const key = [b.platform, b.genre || '未分类', unit || '未标口径'].join(' · ');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(b);
  }
  return [...groups]
    .map(([key, a]) => ({
      key,
      count: a.length,
      percent: Math.round((100 * a.length) / books.length),
      median: key.endsWith('未标口径') ? '—' : median(a.map((b) => numberOf(b.heat))),
      words: median(a.map((b) => numberOf(b.words))),
      sample: a
        .slice(0, 3)
        .map((b) => b.title)
        .join('、'),
    }))
    .sort((a, b) => b.count - a.count);
}
export function summary(rows: Book[], prev?: Book[]) {
  const old = stats(prev || []);
  const current = stats(rows);
  const lines = current.map((g) => {
    const before = old.find((x) => x.key === g.key);
    return (
      g.key +
      ' ' +
      g.count +
      '本，占总样本' +
      g.percent +
      '%，指标中位 ' +
      g.median +
      '，字数中位 ' +
      g.words +
      '，代表 ' +
      g.sample +
      (prev ? '，上期 ' + (before?.count || 0) + '本 / ' + (before?.median ?? '—') : '')
    );
  });
  if (prev)
    for (const g of old)
      if (!current.some((x) => x.key === g.key))
        lines.push(g.key + ' 上期 ' + g.count + '本，本期未收录');
  if (prev) {
    const ranks = new Map(prev.map((b) => [identity(b) + b.board, b.rank]));
    const movement = rows.flatMap((b) => {
      const before = ranks.get(identity(b) + b.board);
      if (!before || before === b.rank || /书库|排行页/.test(b.board)) return [];
      return [b.platform + ' ' + b.board + '《' + b.title + '》 ' + before + ' → ' + b.rank];
    });
    if (movement.length) lines.push('同榜位次变化', ...movement);
  }
  const seen = new Map<string, Set<string>>();
  for (const b of rows) {
    const k = identity(b);
    if (!seen.has(k)) seen.set(k, new Set());
    seen.get(k)!.add(b.board);
  }
  return [
    '去重 ' + seen.size + ' 本',
    '多榜重合 ' +
      unique(rows)
        .filter((b) => seen.get(identity(b))!.size > 1)
        .map((b) => b.title)
        .join('、'),
    ...lines,
  ].join('\n');
}

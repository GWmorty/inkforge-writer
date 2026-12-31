import { parseChapters } from './opening';
import { splitTextIntoChapters } from '../bookAnalyzer';
import type { Study } from '../../types/research';
export function metrics(s: string) {
  const chars = s.replace(/\s/g, '').length;
  const paragraphs = s.split(/\n+/).filter((x) => x.trim()).length;
  const dialogue = (s.match(/“[^”]*”|「[^」]*」|"[^"]*"/g) || [])
    .join('')
    .replace(/\s/g, '').length;
  return (
    '非空白字数 ' +
    chars +
    ' · ' +
    paragraphs +
    ' 段 · 平均段长 ' +
    Math.round(chars / Math.max(1, paragraphs)) +
    ' · 引号内对白估算 ' +
    Math.round((100 * dialogue) / Math.max(chars, 1)) +
    '%'
  );
}
export function chunks(d: Study) {
  const chapters = d.chapterCount
    ? parseChapters(d.source).map((c) => ({ title: c.title, content: c.body }))
    : d.short
      ? []
      : splitTextIntoChapters(d.source);
  const shortSize =
    d.short && d.mode === '深度拆书'
      ? Math.min(9000, Math.max(800, Math.ceil(d.source.length / 6)))
      : 9000;
  const items = chapters.length ? chapters : [{ title: d.name, content: d.source }];
  if (!d.chapterCount && chapters.length) {
    const pre = d.source.slice(0, d.source.indexOf(chapters[0].title)).trim();
    if (pre) items.unshift({ title: '序文', content: pre });
  }
  return (
    d.mode === '黄金三章' ? items.slice(0, items[0].title === '序文' ? 4 : 3) : items
  ).flatMap((c) => {
    const out: { title: string; text: string }[] = [];
    let s = c.content;
    while (s) {
      let end = s.length > shortSize ? s.lastIndexOf('\n', shortSize) : s.length;
      if (end < shortSize / 2) end = Math.min(shortSize, s.length);
      out.push({
        title: c.title + (out.length ? ' · 续' + out.length : ''),
        text: s.slice(0, end),
      });
      s = s.slice(end);
    }
    return out;
  });
}

import { parseChineseOrArabicNumber } from '../bookAnalyzer';
export type Chapter = { no: number; title: string; body: string };
export type TrialResult = { chapters: Chapter[]; reason: string };
export function cleanBody(body: string) {
  return body
    .replace(/\r/g, '')
    .split('\n')
    .filter(
      (l) =>
        !/^\s*(上一章|下一章|返回目录|加入书架|章节目录|手机阅读|投推荐票|收藏本书|本章完|[（(]本章完[）)])\s*$/.test(
          l,
        ),
    )
    .join('\n')
    .trim();
}
export function quality(body: string, expected = 0) {
  const s = body.replace(/\s/g, '');
  if (!s) return '缺少正文';
  if (/请输入验证码|安全验证后|请完成验证|访问过于频繁|人机验证/.test(s)) return '页面需要验证';
  if (/请先登录|登录后阅读|登录后继续/.test(s)) return '需要登录';
  if (/购买本章|订阅本章|付费解锁|订阅后阅读|本章节为VIP|VIP章节需/i.test(s))
    return '受限或付费章节';
  if (/下载.{0,8}(?:APP|客户端)继续阅读|本章未完|剩余.{0,6}未读|展开剩余|点击下一页继续/i.test(s))
    return '疑似截断';
  if (
    /[\ue000-\uf8ff\ufffd]{2}/.test(s) ||
    (s.match(/[\ue000-\uf8ff\ufffd]/g) || []).length > 2 ||
    s.includes('\x00')
  )
    return '文字乱码';
  if (s.length < 150 || s.length < expected * 0.78) return '正文过短或不完整';
  return '';
}
export function parseChapters(source: string): Chapter[] {
  const s = source.replace(/\r/g, '');
  const headings = Array.from(
    s.matchAll(
      /^[ \t]*(?:#{1,5}[ \t]*)?(?:第[ \t]*([\d一二两三四五六七八九十百千万零〇]+)[ \t]*[章回话]|chapter[ \t]+(\d+))[^\n]{0,72}$/gim,
    ),
  );
  const result = headings.map((m, i) => ({
    no: parseChineseOrArabicNumber(m[1] || m[2]) ?? 0,
    title: m[0].trim().replace(/^#+\s*/, ''),
    body: cleanBody(s.slice(m.index! + m[0].length, headings[i + 1]?.index ?? s.length)),
  }));
  // A table of contents repeats the chapter numbering before the actual novel.
  const first = result.findIndex((c) => c.no === 1 && c.body.length >= 100);
  return first > 0 && result.slice(0, first).every((c) => c.body.length < 100)
    ? result.slice(first)
    : result;
}
export function serialize(chapters: Chapter[]) {
  return chapters.map((c) => c.title + '\n' + c.body).join('\n\n');
}
export function inspect(source: string, count: number) {
  const all = parseChapters(source);
  const chapters = all.slice(0, count);
  const seen = new Set<string>();
  const rows = Array.from({ length: count }, (_, i) => {
    const c = chapters[i];
    if (!c) return { chapter: c, error: '缺少第' + (i + 1) + '章' };
    const key = c.body.replace(/\s/g, '');
    const error =
      c.no !== i + 1
        ? '章号不符，应为第' + (i + 1) + '章'
        : seen.has(key)
          ? '正文重复'
          : quality(c.body);
    seen.add(key);
    return { chapter: c, error };
  });
  return { rows, chapters, error: rows.find((r) => r.error)?.error, total: all.length };
}
export function selectedSource(source: string, count: number) {
  if (!count) return source.trim();
  const checked = inspect(source, count);
  if (checked.error) throw Error(checked.error + '，请核对章节后再拆解。');
  return serialize(checked.chapters);
}
export function decodeDrop(buffer: ArrayBuffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('gb18030').decode(buffer);
  }
}

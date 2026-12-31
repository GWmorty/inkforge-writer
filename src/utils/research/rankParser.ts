import type { Book } from '../../types/research';
const aliases = {
  title: '书名|作品名|标题',
  author: '作者',
  genre: '题材|分类',
  tags: '标签',
  intro: '简介|desc',
  heat: '热度|在读|收藏|月票|评分',
  words: '字数',
  rank: '排名|序号',
  platform: '平台',
  board: '榜单',
  url: '链接',
  status: '状态',
};
function csv(text: string, sep: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === sep || c === '\n')) {
      row.push(field.trim());
      field = '';
      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else field += c;
  }
  if (quoted) throw Error('CSV 引号未闭合');
  rows.push([...row, field.trim()]);
  return rows;
}
export function parseRanks(raw: string, platform: string, board: string): Book[] {
  const text = raw.trim().replace(/\r/g, '');
  let list: Record<string, unknown>[] = [];
  if (/^[{[]/.test(text) && !text.startsWith('[作品页]')) {
    const value = JSON.parse(text);
    list = Array.isArray(value) ? value : value.books || [value];
  } else if (/^###\s*#?\d+/m.test(text)) {
    const header = text.match(/^# (.+?) · (.+)$/m);
    if (header) {
      platform = header[1];
      board = header[2];
    }
    list = text
      .split(/^###\s*#?/m)
      .slice(1)
      .map((block) => {
        const [head, meta = '', ...rest] = block.trim().split('\n');
        const [author, genre, status, words, heat] = meta.replaceAll('*', '').split(/\s*·\s*/);
        return {
          title: head.replace(/^\d+[.、\s]+/, ''),
          rank: parseInt(head),
          author,
          genre,
          status,
          words,
          heat,
          intro: rest.join('\n'),
        };
      });
  } else {
    const sep = text.includes('\t') ? '\t' : text.split('\n')[0].includes('|') ? '|' : ',';
    const rows = csv(text, sep);
    const header = rows[0].some((s) => /^(title|书名|作品名|标题)$/i.test(s));
    const keys = header
      ? rows.shift()!
      : ['title', 'author', 'genre', 'heat', 'intro', 'words', 'tags'];
    list = rows
      .filter((r) => !/^[-:| ]+$/.test(r.join('')))
      .map((r) => {
        const obj = Object.fromEntries(keys.map((k, i) => [k, r[i]]));
        const title = String(obj.title || '');
        const match = title.match(/^#?(\d+)[.、\s]+(.+)/);
        if (match) {
          obj.rank = match[1];
          obj.title = match[2];
        }
        return obj;
      });
  }
  const result = list
    .filter(Boolean)
    .map((item, i) => {
      const row = {} as Record<string, string>;
      for (const [key, names] of Object.entries(aliases)) {
        const name = [key, ...names.split('|')].find((k) => item[k] != null);
        row[key] = name ? String(item[name]).trim() : '';
        if (
          key === 'heat' &&
          name &&
          row[key] &&
          /^(在读|月票|评分|收藏)$/.test(name) &&
          !row[key].includes(name)
        )
          row[key] += name;
      }
      return {
        ...row,
        rank: Number(row.rank) || i + 1,
        platform: row.platform || platform || '自定义',
        board: row.board || board || '手动导入',
      } as Book;
    })
    .filter((b) => b.title);
  if (!result.length) throw Error('未找到书名，请检查格式');
  return result;
}

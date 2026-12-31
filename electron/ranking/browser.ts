// Executed in an isolated Chromium world. Keep this function self-contained.
export function extract(platform: string) {
  const doc = (globalThis as any).document;
  const rules: Record<string, string> = {
    起点: '.book-img-text li h2 a[href*="/book/"],.book-img-text li h4 a[href*="/book/"]',
    晋江: 'a[href*="onebook.php?novelid="]',
    七猫: 'a[href*="/shuku/"]',
    番茄: 'a[href*="/page/"]',
    刺猬猫: 'a[href*="/book/"]',
    点众: 'a[href*="/book/"]',
  };
  const seen = new Set<string>();
  const rows = [];
  for (const a of doc.querySelectorAll(rules[platform])) {
    const url = String(a.href);
    const id = url.match(/(?:novelid=|\/(?:book|page|shuku)\/)(\d+)/)?.[1];
    const lines = a.innerText.trim().split(/\n+/);
    let title = (
      a.querySelector('h2,h3,h4,.title,.book-name')?.innerText ||
      lines.find((l: string) => l.length > 1 && !/^\d+$/.test(l)) ||
      a.title ||
      ''
    )
      .trim()
      .replace(/最新章节在线阅读$/, '');
    if (platform === '刺猬猫') title = a.title || title.replace(/^\d*\[[^\]]+\]/, '');
    if (!id || seen.has(id) || !title || title.length > 80 || /投了|立即阅读|查看详情/.test(title))
      continue;
    seen.add(id);
    const box =
      a.closest(
        'li,tr,.book-item,.rank-item,.book-item-text,[class*="BrowseList_bookInfo"],.book-info,.book-mid-info',
      ) || a;
    const field = (selector: string) =>
      box.querySelector(selector)?.innerText.trim().slice(0, 350) || '';
    const text = box.innerText.slice(0, 1200);
    if (platform === '点众' && !a.className.includes('bookName')) {
      seen.delete(id);
      continue;
    }
    rows.push({
      title,
      url,
      rank: rows.length + 1,
      author: field('.author a,.author-name,.book-author,a[href*="author"]'),
      genre:
        (platform === '刺猬猫' ? a.innerText.match(/\[([^\]]+)\]/)?.[1] : '') ||
        field('.author a:nth-of-type(2),.category,.book-category'),
      tags: field('.tags,.tag'),
      intro: field('.intro,.desc,.description,.book-desc,.book-intro,[class*="bookIntro"]'),
      status: text.match(/连载中?|已完结|完本/)?.[0] || '',
      words: text.match(/[\d.]+万?字/)?.[0] || '',
      heat: text.match(/[\d.]+[万亿]?(?:人在读|在读|月票|收藏|推荐票|热度|点击|分)/)?.[0] || '',
    });
    if (rows.length >= 200) break;
  }
  return rows;
}

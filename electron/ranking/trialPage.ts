// This function is serialized into a separate Chromium world without preload access.
export function readTrialPage(action: string) {
  const doc = (globalThis as any).document;
  const host = doc.location.hostname;
  const page = doc.body?.innerText || '';
  if (
    /验证码|安全验证|访问受限|人机验证|访问异常/.test(doc.title) ||
    /请输入验证码|请完成安全验证/.test(page.slice(0, 300))
  )
    return { reason: '平台要求验证，请在官方阅读页处理。' };
  if (/登录|登入/.test(doc.title)) return { reason: '平台需要登录，请使用官方阅读页。' };
  if (action === 'catalog') {
    if (host === 'www.qimao.com' && !doc.querySelector('.qm-book-catalog-list')) {
      const tab = Array.from<any>(doc.querySelectorAll('span,li,a,div')).find(
        (e) => e.innerText?.trim() === '作品目录',
      );
      tab?.click();
    }
    const entries = [];
    for (const a of doc.links) {
      const url = new URL(a.href, doc.location.href);
      if (url.hostname !== host || !/^https?:$/.test(url.protocol)) continue;
      const label = a.innerText.trim();
      const jj = host === 'www.jjwxc.net';
      const n = jj
        ? Number(url.searchParams.get('chapterid'))
        : ['', '一', '二', '三'].findIndex(
            (ch, i) => i && new RegExp('^第\\s*(?:0*' + i + '|' + ch + ')\\s*[章回]').test(label),
          );
      if (n < 1 || n > 3 || !label) continue;
      if (jj && url.pathname !== '/onebook.php') continue;
      const container = a.closest('tr,li,.chapter-item') || a;
      const paid =
        /VIP|订阅|付费|解锁/i.test(label + ' ' + container.className) ||
        !!container.querySelector('[class*="lock-icon"],[class*="icon-lock"],img[alt*="VIP"]');
      const expected = jj ? Number(container.cells?.[3]?.innerText.trim()) || 0 : 0;
      entries.push({
        no: n,
        url: url.href,
        title: jj ? '第' + n + '章 ' + label : label,
        paid,
        expected,
      });
    }
    return { entries };
  }
  const selectors: Record<string, string> = {
    'www.qidian.com': '#reader-content .chapter-wrapper:first-of-type .print p .content-text',
    'www.qimao.com': '.article p,.chapter-content p,.read-content p',
    'www.jjwxc.net': '#paragraph_comment_content .onebook_paragraph_comment_anchor',
    'fanqienovel.com': '.muye-reader-content p',
    'www.ciweimao.com': '#J_BookCnt .chapter,p.chapter',
  };
  if (/购买本章|订阅本章|订阅后阅读|付费解锁|本章节为VIP|请先登录|登录后阅读|登录后继续/.test(page))
    return { reason: '平台要求登录、订阅或付费，已停止。' };
  const paragraphs = Array.from<any>(doc.querySelectorAll(selectors[host])).filter(
    (e) => e.getClientRects().length,
  );
  const body = paragraphs
    .map((e) => e.innerText.trim())
    .filter(Boolean)
    .join('\n');
  return {
    body: body.slice(0, 80000),
    title: doc.title,
    expected: Number(page.match(/(?:本章字数|字数)[：: ]*(\d{3,6})/)?.[1]) || 0,
  };
}

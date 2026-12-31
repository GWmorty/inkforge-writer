import { BrowserWindow, session } from 'electron';
import { quality, cleanBody, type TrialResult } from '../../src/utils/research/opening';
import { readTrialPage } from './trialPage';
const rules: Record<string, RegExp> = {
  'www.qidian.com': /^\/book\/(\d+)\/?$/,
  'www.qimao.com': /^\/shuku\/(\d+)\/?$/,
  'www.jjwxc.net': /^\/onebook\.php$/,
  'fanqienovel.com': /^\/page\/(\d+)\/?$/,
  'www.ciweimao.com': /^\/book\/(\d+)\/?$/,
  'www.ishugui.com': /^\/book\/(\d+)\/?$/,
};
export function bookPage(value: string) {
  const url = new URL(value);
  const host = url.hostname;
  const match = rules[host]?.exec(url.pathname);
  const id = match?.[1] || url.searchParams.get('novelid') || '';
  if (
    !match ||
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    !/^\d+$/.test(id)
  )
    throw Error('请使用支持平台的官方作品详情链接');
  url.protocol = 'https:';
  url.search = host === 'www.jjwxc.net' ? '?novelid=' + id : '';
  url.hash = '';
  return { url, id, host };
}
function chapterURL(book: ReturnType<typeof bookPage>, entry: Entry) {
  const u = new URL(entry.url);
  const { host, id } = book;
  if (u.hostname !== host || u.username || u.password || u.port || !/^https?:$/.test(u.protocol))
    return;
  const paths: Record<string, RegExp> = {
    'www.qidian.com': new RegExp('^/chapter/' + id + '/\\d+/?$'),
    'www.qimao.com': new RegExp('^/shuku/' + id + '-\\d+/?$'),
    'www.ciweimao.com': /^\/chapter\/\d+\/?$/,
    'fanqienovel.com': /^\/reader\/\d+\/?$/,
  };
  if (
    host === 'www.jjwxc.net' &&
    u.pathname === '/onebook.php' &&
    u.searchParams.get('novelid') === id &&
    u.searchParams.get('chapterid') === String(entry.no)
  )
    return book.url.href + '&chapterid=' + entry.no;
  if (paths[host]?.test(u.pathname)) return book.url.origin + u.pathname;
}
type Entry = { url: string; title: string; no: number; expected: number; paid: boolean };
type Page = {
  reason?: string;
  entries?: Entry[];
  title?: string;
  expected?: number;
  body?: string;
};
let trial: BrowserWindow | undefined;
let reader: BrowserWindow | undefined;
export function stopTrial() {
  if (trial && !trial.isDestroyed()) trial.destroy();
}
export function closeReading() {
  stopTrial();
  if (reader && !reader.isDestroyed()) reader.destroy();
}
function windowFor(origin: string, visible: boolean) {
  const partition = visible ? 'official-reader' : 'trial-public';
  const ses = session.fromPartition(partition);
  ses.setPermissionRequestHandler((_w, _p, done) => done(false));
  ses.setPermissionCheckHandler(() => false);
  const win = new BrowserWindow({
    show: visible,
    width: 890,
    height: 820,
    autoHideMenuBar: true,
    webPreferences: {
      session: ses,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  const allowed = (value: string) => {
    try {
      return new URL(value).origin === origin && value.startsWith('https://');
    } catch {
      return false;
    }
  };
  const block = (event: Electron.Event, target: string) => {
    if (!allowed(target)) event.preventDefault();
  };
  wc.on('will-navigate', block);
  wc.on('will-redirect', block);
  wc.setWindowOpenHandler(({ url }) => {
    if (visible && allowed(url)) void win.loadURL(url).catch(() => {});
    return { action: 'deny' };
  });
  const prevent = (e: Electron.Event) => e.preventDefault();
  ses.on('will-download', prevent);
  win.once('closed', () => ses.removeListener('will-download', prevent));
  if (visible) {
    wc.on('page-title-updated', (e) => e.preventDefault());
    win.setTitle('墨枢 · 官方阅读  |  ' + origin + '  ·  Alt + ← 返回');
    wc.on('before-input-event', (e, k) => {
      if (
        k.alt &&
        k.key === 'ArrowLeft' &&
        k.type === 'keyDown' &&
        wc.navigationHistory.canGoBack()
      ) {
        e.preventDefault();
        wc.navigationHistory.goBack();
      }
    });
  }
  return win;
}
export async function openReader(value: string) {
  const { url } = bookPage(value);
  if (reader && !reader.isDestroyed()) reader.destroy();
  reader = windowFor(url.origin, true);
  await reader.loadURL(url.href);
}
export async function readOpening(value: string): Promise<TrialResult> {
  const book = bookPage(value);
  if (trial) throw Error('正在获取其他作品');
  const win = windowFor(book.url.origin, false);
  trial = win;
  const chapters: TrialResult['chapters'] = [];
  let timeout = false;
  async function read(url: string, action: string) {
    const timer = setTimeout(() => {
      timeout = true;
      stopTrial();
    }, 18000);
    try {
      await win.loadURL(url);
      let page: Page = {};
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => setTimeout(r, 800));
        if (win.isDestroyed()) throw Error('已停止');
        const actual = new URL(win.webContents.getURL());
        if (actual.origin !== book.url.origin || actual.pathname !== new URL(url).pathname)
          throw Error('页面跳转，可能需要登录或验证');
        page = await win.webContents.executeJavaScriptInIsolatedWorld(999, [
          { code: '(' + readTrialPage.toString() + ')(' + JSON.stringify(action) + ')' },
        ]);
        if (page.reason) throw Error(page.reason);
        if ((page.entries?.length || 0) >= 3 || (page.body?.length || 0) > 150) break;
      }
      return page;
    } finally {
      clearTimeout(timer);
    }
  }
  try {
    const catalog = await read(book.url.href, 'catalog');
    for (let n = 1; n <= 3; n++) {
      const entry = catalog.entries?.find((e) => e.no === n && chapterURL(book, e));
      if (!entry) throw Error('未找到第' + n + '章公开目录链接');
      if (entry.paid) throw Error('第' + n + '章显示为付费或锁定');
      const page = await read(chapterURL(book, entry)!, 'chapter');
      const body = cleanBody(page.body || '');
      const issue = quality(body, entry.expected || page.expected);
      if (issue) throw Error('第' + n + '章' + issue);
      if (
        !new RegExp('第\\s*(?:0*' + n + '|' + ['', '一', '二', '三'][n] + ')\\s*[章回]').test(
          page.title || '',
        )
      )
        throw Error('阅读页章号无法核实');
      if (chapters.some((c) => c.body === body)) throw Error('发现重复正文');
      chapters.push({ no: n, title: entry.title.replace(/\s+/g, ' ').slice(0, 65), body });
    }
    return { chapters, reason: '' };
  } catch (e) {
    return {
      chapters,
      reason: timeout ? '公开页面加载超时' : e instanceof Error ? e.message : String(e),
    };
  } finally {
    if (!win.isDestroyed()) win.destroy();
    trial = undefined;
  }
}

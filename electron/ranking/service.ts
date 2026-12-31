import { BrowserWindow, session } from 'electron';
import { boards, type Book } from '../../src/types/research';
import { extract } from './browser';
let active: BrowserWindow | null = null;
export function stopCollection() {
  active?.destroy();
  active = null;
}
export async function collect(key: string): Promise<Book[]> {
  if (!Object.hasOwn(boards, key) || active) throw Error('榜单无效或正在采集');
  const url = boards[key];
  const isolated = session.fromPartition('research-public');
  isolated.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  isolated.setPermissionCheckHandler(() => false);
  isolated.on('will-download', preventDownload);
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      session: isolated,
      nodeIntegration: false,
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  active = win;
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  const guard = (e: Electron.Event, target: string) => {
    if (new URL(target).origin !== new URL(url).origin) e.preventDefault();
  };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);
  const timer = setTimeout(() => {
    if (!win.isDestroyed()) win.destroy();
  }, 22000);
  try {
    await win.loadURL(url);
    const [platform, board] = key.split(' · ');
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 900));
      if (win.isDestroyed() || new URL(wc.getURL()).origin !== new URL(url).origin) break;
      const rows: Book[] = await wc.executeJavaScriptInIsolatedWorld(999, [
        { code: '(' + extract.toString() + ')(' + JSON.stringify(platform) + ')' },
      ]);
      if (rows.length) {
        const clean: Book[] = [];
        for (const b of rows) {
          if (platform === '番茄') {
            b.genre = board.split('（')[1]?.replace('）', '') || '';
            if (!/^https:\/\/fanqienovel\.com\/page\/\d+$/.test(b.url)) continue;
            if (/[\ue000-\uf8ff]/.test(b.title)) {
              if (win.isDestroyed()) break;
              const meta = await wc.executeJavaScriptInIsolatedWorld(999, [
                { code: '(' + readPublicMetadata.toString() + ')(' + JSON.stringify(b.url) + ')' },
              ]);
              if (!meta.title) continue;
              Object.assign(b, meta);
            }
          }
          if (/[\ue000-\uf8ff]/.test(b.title)) continue;
          for (const field of ['intro', 'author', 'heat', 'words'] as const)
            if (/[\ue000-\uf8ff]/.test(b[field])) b[field] = '';
          clean.push({ ...b, platform, board });
        }
        if (!clean.length) throw Error('页面书名无法识别，请手动导入');
        return clean;
      }
    }
    throw Error('未识别作品，请检查页面或手动导入');
  } finally {
    clearTimeout(timer);
    isolated.removeListener('will-download', preventDownload);
    if (!win.isDestroyed()) win.destroy();
    if (active === win) active = null;
  }
}
function preventDownload(e: Electron.Event) {
  e.preventDefault();
}

async function readPublicMetadata(url: string) {
  const w = globalThis as any;
  try {
    const response = await w.fetch(url, {
      credentials: 'omit',
      redirect: 'error',
      signal: w.AbortSignal.timeout(1800),
    });
    if (!response.ok) return {};
    const doc = new w.DOMParser().parseFromString(await response.text(), 'text/html');
    const field = (key: string) =>
      doc.querySelector('meta[property="' + key + '"],meta[name="' + key + '"]')?.content || '';
    return {
      title:
        field('og:novel:book_name') ||
        field('og:title') ||
        doc.title.split(/完整版|免费阅读|全文阅读/)[0].trim(),
      author: field('og:novel:author'),
      intro: (field('og:description') || field('description')).slice(0, 350),
    };
  } catch {
    return {};
  }
}

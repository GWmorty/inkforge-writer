import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

export class LocalLibraryStore {
  private root: string;
  private booksDir: string;
  private indexPath: string;

  constructor(dataDir: string) {
    this.root = join(dataDir, 'local-library');
    this.booksDir = join(this.root, 'books');
    this.indexPath = join(this.root, 'index.json');
    mkdirSync(this.booksDir, { recursive: true });
  }

  private bookPath(id: string): string {
    if (typeof id !== 'string' || !/^[a-f0-9]{16,128}$/i.test(id)) {
      throw Error('书籍编号无效');
    }
    return join(this.booksDir, `${id}.txt`);
  }

  private writeAtomic(targetPath: string, content: string): void {
    const tmpPath = `${targetPath}.tmp`;
    writeFileSync(tmpPath, content, 'utf8');
    renameSync(tmpPath, targetPath);
  }

  loadIndex(): unknown | null {
    if (!existsSync(this.indexPath)) return null;
    try {
      const raw = readFileSync(this.indexPath, 'utf8');
      if (!raw.trim()) return null;
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  saveIndex(index: unknown): void {
    if (!index || typeof index !== 'object' || Array.isArray(index)) {
      throw Error('书库索引格式错误');
    }
    mkdirSync(this.root, { recursive: true });
    this.writeAtomic(this.indexPath, JSON.stringify(index));
  }

  putBook(id: string, text: string): void {
    if (typeof text !== 'string') {
      throw Error('书籍内容必须是文本');
    }
    mkdirSync(this.booksDir, { recursive: true });
    this.writeAtomic(this.bookPath(id), text);
  }

  getBook(id: string): string | null {
    const p = this.bookPath(id);
    if (!existsSync(p)) return null;
    try {
      return readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  }

  deleteBook(id: string): void {
    const p = this.bookPath(id);
    if (existsSync(p)) {
      unlinkSync(p);
    }
  }
}

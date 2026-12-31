import { join } from 'node:path';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs';
import type { Study, Summary } from '../src/types/research';
export class ResearchStore {
  private root: string;
  constructor(dir: string) {
    this.root = join(dir, 'research');
    for (const sub of ['index', 'records', 'sources'])
      mkdirSync(join(this.root, sub), { recursive: true });
  }
  private path(sub: string, id: string) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw Error('资料编号无效');
    return join(this.root, sub, id + '.json');
  }
  private write(sub: string, id: string, data: unknown) {
    const path = this.path(sub, id);
    writeFileSync(path + '.tmp', JSON.stringify(data), 'utf8');
    renameSync(path + '.tmp', path);
  }
  list(): Summary[] {
    return readdirSync(join(this.root, 'index'))
      .filter((f) => f.endsWith('.json'))
      .flatMap((f) => {
        try {
          return [JSON.parse(readFileSync(this.path('index', f.slice(0, -5)), 'utf8')) as Summary];
        } catch {
          return [];
        }
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }
  save(data: Study) {
    const { id, name, date, mode, short, complete, source, ...rest } = data;
    const meta = { id, name, date, mode, short, complete };
    if (typeof source !== 'string' || !Array.isArray(rest.books) || !Array.isArray(rest.parts))
      throw Error('资料格式错误');
    if (source && !this.hasSource(id)) this.write('sources', id, source);
    this.write('records', id, { ...meta, ...rest, hasSource: !!source || this.hasSource(id) });
    this.write('index', id, meta);
  }
  private hasSource(id: string) {
    return existsSync(this.path('sources', id));
  }
  load(id: string): Study {
    const { hasSource, ...record } = JSON.parse(readFileSync(this.path('records', id), 'utf8'));
    return {
      ...record,
      source: hasSource ? JSON.parse(readFileSync(this.path('sources', id), 'utf8')) : '',
    };
  }
  delete(id: string) {
    for (const sub of ['sources', 'records', 'index']) {
      const path = this.path(sub, id);
      if (existsSync(path)) unlinkSync(path);
    }
  }
}

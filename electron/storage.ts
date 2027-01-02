import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import {
  mkdir,
  readdir,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type {
  AiDraft,
  Chapter,
  ChapterSnapshot,
  CreateProjectInput,
  ProjectData,
  ProjectSummary,
  ReferenceText,
} from '../src/types/models';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const SAFE_ITEM_ID_RE = /^[a-zA-Z0-9_-]{1,120}$/;

interface ProjectManifest extends Omit<ProjectData, 'chapters' | 'references'> {
  formatVersion: 2;
  chapterIds: string[];
  referenceIds: string[];
  chapterCount: number;
  wordCount: number;
  referenceCount: number;
}

function countNonWhitespace(text: string): number {
  return text.replace(/\s+/g, '').length;
}

function assertValidId(id: string): void {
  if (!SAFE_ID_RE.test(id)) {
    throw new Error(`Invalid project ID: ${id}`);
  }
}

function toSafeFileId(id: string): string {
  if (!SAFE_ITEM_ID_RE.test(id)) {
    throw new Error(`Invalid item ID: ${id}`);
  }
  return id;
}

function normalizeProjectData(parsed: ProjectData): ProjectData {
  return {
    ...parsed,
    volumes: Array.isArray(parsed.volumes) ? parsed.volumes : [],
    chapters: Array.isArray(parsed.chapters) ? parsed.chapters : [],
    deletedChapters: Array.isArray(parsed.deletedChapters) ? parsed.deletedChapters : [],
    references: Array.isArray(parsed.references) ? parsed.references : [],
    lore: Array.isArray(parsed.lore) ? parsed.lore : [],
    foreshadows: Array.isArray(parsed.foreshadows) ? parsed.foreshadows : [],
    outline: Array.isArray(parsed.outline) ? parsed.outline : [],
    storyArcs: Array.isArray(parsed.storyArcs) ? parsed.storyArcs : [],
    relations: Array.isArray(parsed.relations) ? parsed.relations : [],
    stateTimeline: Array.isArray(parsed.stateTimeline) ? parsed.stateTimeline : [],
    guidanceRules: Array.isArray(parsed.guidanceRules) ? parsed.guidanceRules : [],
    styleGuard: parsed.styleGuard,
    storyBrief: parsed.storyBrief,
  };
}

export function decodeTextBuffer(buf: Buffer): string {
  // Strip UTF-8 BOM if present
  const cleaned =
    buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
      ? buf.subarray(3)
      : buf;

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(cleaned);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(cleaned);
    } catch {
      return cleaned.toString('utf8');
    }
  }
}

export class LocalStorageService {
  private readonly dataDir: string;
  private readonly projectsDir: string;
  private readonly snapshotsDir: string;
  private readonly draftsDir: string;
  private readonly chapterCache = new Map<string, Map<string, string>>();
  private readonly referenceCache = new Map<string, Map<string, string>>();
  private readonly saveQueues = new Map<string, Promise<unknown>>();

  constructor(baseUserDataPath: string) {
    this.dataDir = join(baseUserDataPath, 'inkforge-data');
    this.projectsDir = join(this.dataDir, 'projects');
    this.snapshotsDir = join(this.dataDir, 'snapshots');
    this.draftsDir = join(this.dataDir, 'drafts');
    this.ensureDirs();
    this.seedIfEmpty();
  }

  getDataDir(): string {
    return this.dataDir;
  }

  private ensureDirs(): void {
    mkdirSync(this.projectsDir, { recursive: true });
    mkdirSync(this.snapshotsDir, { recursive: true });
    mkdirSync(this.draftsDir, { recursive: true });
  }

  private getProjectPath(id: string): string {
    assertValidId(id);
    return join(this.projectsDir, `${id}.json`);
  }

  private getProjectDir(id: string): string {
    assertValidId(id);
    return join(this.projectsDir, id);
  }

  private getProjectManifestPath(id: string): string {
    return join(this.getProjectDir(id), 'project.json');
  }

  private getChaptersDir(id: string): string {
    return join(this.getProjectDir(id), 'chapters');
  }

  private getReferencesDir(id: string): string {
    return join(this.getProjectDir(id), 'references');
  }

  private writeAtomicJson(filePath: string, data: unknown): void {
    const tmpPath = `${filePath}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    renameSync(tmpPath, filePath);
  }

  private writeAtomicString(filePath: string, serialized: string): void {
    const tmpPath = `${filePath}.tmp`;
    writeFileSync(tmpPath, serialized, 'utf-8');
    renameSync(tmpPath, filePath);
  }

  private async writeAtomicStringAsync(filePath: string, serialized: string): Promise<void> {
    const tmpPath = `${filePath}.tmp`;
    await writeFile(tmpPath, serialized, 'utf-8');
    await rename(tmpPath, filePath);
  }

  private buildManifest(project: ProjectData): { manifest: ProjectManifest; summary: ProjectSummary } {
    const summary = this.summarize(project);
    const { chapters, references, ...rest } = project;
    const manifest: ProjectManifest = {
      ...rest,
      formatVersion: 2,
      chapterIds: chapters.map((ch) => toSafeFileId(ch.id)),
      referenceIds: references.map((ref) => toSafeFileId(ref.id)),
      chapterCount: summary.chapterCount,
      wordCount: summary.wordCount,
      referenceCount: summary.referenceCount,
    };
    return { manifest, summary };
  }

  private seedIfEmpty(): void {
    const entries = readdirSync(this.projectsDir, { withFileTypes: true });
    const hasProject = entries.some((entry) => {
      if (entry.isFile() && entry.name.endsWith('.json')) return true;
      if (entry.isDirectory() && SAFE_ID_RE.test(entry.name)) {
        return existsSync(join(this.projectsDir, entry.name, 'project.json'));
      }
      return false;
    });
    if (hasProject) return;

    const now = new Date().toISOString();
    const volId = `vol-${randomUUID().slice(0, 8)}`;
    const ch1Id = `ch-${randomUUID().slice(0, 8)}`;
    const ch2Id = `ch-${randomUUID().slice(0, 8)}`;
    const refId = `ref-${randomUUID().slice(0, 8)}`;

    const starterProject: ProjectData = {
      id: `proj-${randomUUID().slice(0, 8)}`,
      title: '雾夜残卷（示例作品）',
      kind: 'novel',
      description: '可自由修改或新建原创网文、续写/同人文、通用文章项目。所有数据均保存在本地硬盘。',
      volumes: [
        {
          id: volId,
          title: '第一卷 · 风起青萍',
          order: 0,
          collapsed: false,
        },
      ],
      chapters: [
        {
          id: ch1Id,
          volumeId: volId,
          title: '第一章 雾夜来客',
          content:
            '秋雨刚停，青石巷里的灯笼被晚风吹得微微摇晃。\n\n林砚推开书肆后门时，檐角最后一滴雨水正巧砸在他手背上，凉得让人瞬间清醒。院中并无他人，只有石桌上多了一封未落款的火漆信。\n\n他缓步走近，指腹轻轻擦过冰凉的蜡印——那上面刻着的，是一枚早已失传三十年的断剑纹章。',
          summary: '秋雨夜，林砚在书肆后院发现一封盖有失传断剑纹章的匿名火漆信。',
          notes: '开篇建立悬疑氛围，引出断剑纹章线索。',
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: ch2Id,
          volumeId: volId,
          title: '第二章 残卷密约',
          content:
            '信纸展开时带着淡淡的松烟味。上面的字迹锋利而克制，只写了两句话与一个时辰。\n\n“子时三刻，城南渡口。带那半页《青冥录》。”\n\n林砚盯着落款处的空白，呼吸微微一滞。那半页残卷他藏了整整七年，连书肆里的伙计都从未见过。',
          summary: '来信约林砚子时三刻携半页《青冥录》赴城南渡口。',
          notes: '交代核心物件《青冥录》，制造人物危机感。',
          order: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      references: [
        {
          id: refId,
          title: '示例参考片段（续写/同人投喂区）',
          content:
            '在这里可以粘贴或导入你想续写/仿写的原著文章（支持 TXT / Markdown 导入，自动兼容 UTF-8 与 GBK 编码）。\n后续接入大模型后，系统将自动分析此处的文风特点、角色设定与剧情脉络，供续写与同人创作调用。',
          createdAt: now,
          updatedAt: now,
        },
      ],
      lore: [],
      foreshadows: [],
      outline: [],
      storyArcs: [],
      relations: [],
      stateTimeline: [],
      deletedChapters: [],
      activeChapterId: ch1Id,
      createdAt: now,
      updatedAt: now,
    };

    this.saveProject(starterProject);
  }

  private summarize(project: ProjectData): ProjectSummary {
    const wordCount = project.chapters.reduce(
      (sum, ch) => sum + countNonWhitespace(ch.content),
      0
    );
    return {
      id: project.id,
      title: project.title,
      kind: project.kind,
      description: project.description,
      chapterCount: project.chapters.length,
      wordCount,
      referenceCount: project.references.length,
      updatedAt: project.updatedAt,
    };
  }

  listProjects(): ProjectSummary[] {
    this.ensureDirs();
    const entries = readdirSync(this.projectsDir, { withFileTypes: true });
    const summaries: ProjectSummary[] = [];
    const seenIds = new Set<string>();

    // Prefer v2 directory manifests (only reads metadata, never opens chapter files)
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
      const manifestPath = join(this.projectsDir, entry.name, 'project.json');
      if (!existsSync(manifestPath)) continue;
      try {
        const raw = readFileSync(manifestPath, 'utf-8');
        const parsed = JSON.parse(raw) as ProjectManifest;
        if (parsed && parsed.id) {
          seenIds.add(parsed.id);
          summaries.push({
            id: parsed.id,
            title: parsed.title,
            kind: parsed.kind,
            description: parsed.description ?? '',
            chapterCount:
              typeof parsed.chapterCount === 'number'
                ? parsed.chapterCount
                : Array.isArray(parsed.chapterIds)
                  ? parsed.chapterIds.length
                  : 0,
            wordCount: typeof parsed.wordCount === 'number' ? parsed.wordCount : 0,
            referenceCount:
              typeof parsed.referenceCount === 'number'
                ? parsed.referenceCount
                : Array.isArray(parsed.referenceIds)
                  ? parsed.referenceIds.length
                  : 0,
            updatedAt: parsed.updatedAt,
          });
        }
      } catch {
        // Ignore corrupted or unrelated manifest files
      }
    }

    // Backward-compatibility: read unmigrated v1 single-file JSON projects
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      try {
        const raw = readFileSync(join(this.projectsDir, entry.name), 'utf-8');
        const parsed = JSON.parse(raw) as ProjectData;
        if (parsed && parsed.id && !seenIds.has(parsed.id) && Array.isArray(parsed.chapters)) {
          seenIds.add(parsed.id);
          summaries.push(this.summarize(parsed));
        }
      } catch {
        // Ignore corrupted or unrelated JSON files
      }
    }

    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  loadProject(id: string): ProjectData {
    const manifestPath = this.getProjectManifestPath(id);
    if (existsSync(manifestPath)) {
      const rawManifest = readFileSync(manifestPath, 'utf-8');
      const manifest = JSON.parse(rawManifest) as ProjectManifest;
      const chaptersDir = this.getChaptersDir(id);
      const refsDir = this.getReferencesDir(id);
      const chCache = new Map<string, string>();
      const refCache = new Map<string, string>();

      const chapters: Chapter[] = [];
      const chapterIds = Array.isArray(manifest.chapterIds) ? manifest.chapterIds : [];
      for (const chId of chapterIds) {
        const safeId = toSafeFileId(chId);
        const chPath = join(chaptersDir, `${safeId}.json`);
        if (!existsSync(chPath)) continue;
        try {
          const chRaw = readFileSync(chPath, 'utf-8');
          const ch = JSON.parse(chRaw) as Chapter;
          if (ch && ch.id) {
            chapters.push(ch);
            chCache.set(ch.id, chRaw);
          }
        } catch {
          // Ignore single corrupted chapter file so other chapters remain accessible
        }
      }

      const references: ReferenceText[] = [];
      const referenceIds = Array.isArray(manifest.referenceIds) ? manifest.referenceIds : [];
      for (const refId of referenceIds) {
        const safeId = toSafeFileId(refId);
        const refPath = join(refsDir, `${safeId}.json`);
        if (!existsSync(refPath)) continue;
        try {
          const refRaw = readFileSync(refPath, 'utf-8');
          const ref = JSON.parse(refRaw) as ReferenceText;
          if (ref && ref.id) {
            references.push(ref);
            refCache.set(ref.id, refRaw);
          }
        } catch {
          // Ignore single corrupted reference file
        }
      }

      this.chapterCache.set(id, chCache);
      this.referenceCache.set(id, refCache);

      const {
        formatVersion: _fv,
        chapterIds: _cIds,
        referenceIds: _rIds,
        chapterCount: _cc,
        wordCount: _wc,
        referenceCount: _rc,
        ...rest
      } = manifest;

      return normalizeProjectData({
        ...rest,
        chapters,
        references,
      } as ProjectData);
    }

    const legacyPath = this.getProjectPath(id);
    if (!existsSync(legacyPath)) {
      throw new Error(`Project not found: ${id}`);
    }
    const raw = readFileSync(legacyPath, 'utf-8');
    const loaded = normalizeProjectData(JSON.parse(raw) as ProjectData);
    // Auto-migrate legacy v1 single-file project to v2 directory layout losslessly
    this.saveProject(loaded, { preserveUpdatedAt: true });
    return loaded;
  }

  createProject(input: CreateProjectInput): ProjectData {
    const now = new Date().toISOString();
    const id = `proj-${randomUUID().slice(0, 8)}`;
    const volId = `vol-${randomUUID().slice(0, 8)}`;
    const chId = `ch-${randomUUID().slice(0, 8)}`;

    const defaultVolTitle =
      input.kind === 'article'
        ? '默认文集'
        : input.kind === 'fanfic'
          ? '第一卷 · 续篇'
          : '第一卷 · 正文';

    const defaultChapterTitle =
      input.kind === 'article' ? '未命名文章' : '第一章 新的开始';

    const project: ProjectData = {
      id,
      title: input.title.trim() || '未命名作品',
      kind: input.kind,
      description: (input.description ?? '').trim(),
      volumes: [{ id: volId, title: defaultVolTitle, order: 0, collapsed: false }],
      chapters: [
        {
          id: chId,
          volumeId: volId,
          title: defaultChapterTitle,
          content: '',
          summary: '',
          notes: '',
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
      ],
      references: [],
      lore: [],
      foreshadows: [],
      outline: [],
      storyArcs: [],
      relations: [],
      stateTimeline: [],
      deletedChapters: [],
      activeChapterId: chId,
      createdAt: now,
      updatedAt: now,
    };

    this.saveProject(project);
    return project;
  }

  saveProject(
    project: ProjectData,
    options?: { preserveUpdatedAt?: boolean }
  ): ProjectSummary {
    const id = project.id;
    const projectDir = this.getProjectDir(id);
    const chaptersDir = this.getChaptersDir(id);
    const refsDir = this.getReferencesDir(id);
    const manifestPath = this.getProjectManifestPath(id);
    const legacyPath = this.getProjectPath(id);

    mkdirSync(chaptersDir, { recursive: true });
    mkdirSync(refsDir, { recursive: true });

    const updated: ProjectData = {
      ...project,
      updatedAt: options?.preserveUpdatedAt ? project.updatedAt : new Date().toISOString(),
    };

    const prevChCache = this.chapterCache.get(id) ?? new Map<string, string>();
    const nextChCache = new Map<string, string>();
    const activeChFiles = new Set<string>();
    for (const ch of updated.chapters) {
      const safeId = toSafeFileId(ch.id);
      const fileName = `${safeId}.json`;
      activeChFiles.add(fileName);
      const serialized = JSON.stringify(ch);
      const targetPath = join(chaptersDir, fileName);
      if (prevChCache.get(ch.id) !== serialized || !existsSync(targetPath)) {
        this.writeAtomicString(targetPath, serialized);
      }
      nextChCache.set(ch.id, serialized);
    }
    for (const fileName of readdirSync(chaptersDir)) {
      if (fileName.endsWith('.json') && !activeChFiles.has(fileName)) {
        try {
          unlinkSync(join(chaptersDir, fileName));
        } catch {
          // Ignore cleanup errors for removed chapters
        }
      }
    }

    const prevRefCache = this.referenceCache.get(id) ?? new Map<string, string>();
    const nextRefCache = new Map<string, string>();
    const activeRefFiles = new Set<string>();
    for (const ref of updated.references) {
      const safeId = toSafeFileId(ref.id);
      const fileName = `${safeId}.json`;
      activeRefFiles.add(fileName);
      const serialized = JSON.stringify(ref);
      const targetPath = join(refsDir, fileName);
      if (prevRefCache.get(ref.id) !== serialized || !existsSync(targetPath)) {
        this.writeAtomicString(targetPath, serialized);
      }
      nextRefCache.set(ref.id, serialized);
    }
    for (const fileName of readdirSync(refsDir)) {
      if (fileName.endsWith('.json') && !activeRefFiles.has(fileName)) {
        try {
          unlinkSync(join(refsDir, fileName));
        } catch {
          // Ignore cleanup errors for removed references
        }
      }
    }

    const { manifest, summary } = this.buildManifest(updated);
    this.writeAtomicJson(manifestPath, manifest);
    this.chapterCache.set(id, nextChCache);
    this.referenceCache.set(id, nextRefCache);

    // Clean up legacy v1 single-file JSON only after v2 manifest is safely committed
    if (existsSync(projectDir) && existsSync(manifestPath) && existsSync(legacyPath)) {
      try {
        unlinkSync(legacyPath);
      } catch {
        // Ignore if legacy file cannot be removed right now
      }
    }

    return summary;
  }

  saveProjectAsync(project: ProjectData): Promise<ProjectSummary> {
    const id = project.id;
    assertValidId(id);
    const prev = this.saveQueues.get(id) ?? Promise.resolve();
    const task = prev
      .catch(() => undefined)
      .then(() => this.performSaveProjectAsync(project));
    this.saveQueues.set(id, task);
    task.finally(() => {
      if (this.saveQueues.get(id) === task) {
        this.saveQueues.delete(id);
      }
    });
    return task;
  }

  private async performSaveProjectAsync(project: ProjectData): Promise<ProjectSummary> {
    const id = project.id;
    const chaptersDir = this.getChaptersDir(id);
    const refsDir = this.getReferencesDir(id);
    const manifestPath = this.getProjectManifestPath(id);
    const legacyPath = this.getProjectPath(id);

    await mkdir(chaptersDir, { recursive: true });
    await mkdir(refsDir, { recursive: true });

    const updated: ProjectData = {
      ...project,
      updatedAt: new Date().toISOString(),
    };

    const prevChCache = this.chapterCache.get(id) ?? new Map<string, string>();
    const nextChCache = new Map<string, string>();
    const activeChFiles = new Set<string>();
    const writeTasks: Promise<void>[] = [];

    for (const ch of updated.chapters) {
      const safeId = toSafeFileId(ch.id);
      const fileName = `${safeId}.json`;
      activeChFiles.add(fileName);
      const serialized = JSON.stringify(ch);
      const targetPath = join(chaptersDir, fileName);
      if (prevChCache.get(ch.id) !== serialized || !existsSync(targetPath)) {
        writeTasks.push(this.writeAtomicStringAsync(targetPath, serialized));
      }
      nextChCache.set(ch.id, serialized);
    }

    const prevRefCache = this.referenceCache.get(id) ?? new Map<string, string>();
    const nextRefCache = new Map<string, string>();
    const activeRefFiles = new Set<string>();

    for (const ref of updated.references) {
      const safeId = toSafeFileId(ref.id);
      const fileName = `${safeId}.json`;
      activeRefFiles.add(fileName);
      const serialized = JSON.stringify(ref);
      const targetPath = join(refsDir, fileName);
      if (prevRefCache.get(ref.id) !== serialized || !existsSync(targetPath)) {
        writeTasks.push(this.writeAtomicStringAsync(targetPath, serialized));
      }
      nextRefCache.set(ref.id, serialized);
    }

    if (writeTasks.length > 0) {
      await Promise.all(writeTasks);
    }

    const cleanupTasks: Promise<void>[] = [];
    for (const fileName of await readdir(chaptersDir)) {
      if (fileName.endsWith('.json') && !activeChFiles.has(fileName)) {
        cleanupTasks.push(unlink(join(chaptersDir, fileName)).catch(() => undefined));
      }
    }
    for (const fileName of await readdir(refsDir)) {
      if (fileName.endsWith('.json') && !activeRefFiles.has(fileName)) {
        cleanupTasks.push(unlink(join(refsDir, fileName)).catch(() => undefined));
      }
    }
    if (cleanupTasks.length > 0) {
      await Promise.all(cleanupTasks);
    }

    const { manifest, summary } = this.buildManifest(updated);
    await this.writeAtomicStringAsync(manifestPath, JSON.stringify(manifest, null, 2));
    this.chapterCache.set(id, nextChCache);
    this.referenceCache.set(id, nextRefCache);

    if (existsSync(manifestPath) && existsSync(legacyPath)) {
      await unlink(legacyPath).catch(() => undefined);
    }

    return summary;
  }

  deleteProject(id: string): void {
    const projectDir = this.getProjectDir(id);
    if (existsSync(projectDir)) {
      rmSync(projectDir, { recursive: true, force: true });
    }
    const legacyPath = this.getProjectPath(id);
    if (existsSync(legacyPath)) {
      unlinkSync(legacyPath);
    }
    this.chapterCache.delete(id);
    this.referenceCache.delete(id);
  }

  readTextFileFromPath(filePath: string): { fileName: string; title: string; content: string } {
    const buf = readFileSync(filePath);
    const content = decodeTextBuffer(buf).replace(/\r\n/g, '\n');
    const fileName = basename(filePath);
    const title = basename(filePath, extname(filePath)) || '导入文稿';
    return { fileName, title, content };
  }

  private getSnapshotPath(projectId: string, chapterId: string): string {
    assertValidId(projectId);
    assertValidId(chapterId);
    const dir = join(this.snapshotsDir, projectId);
    mkdirSync(dir, { recursive: true });
    return join(dir, `${chapterId}.json`);
  }

  listSnapshots(projectId: string, chapterId: string): ChapterSnapshot[] {
    const filePath = this.getSnapshotPath(projectId, chapterId);
    if (!existsSync(filePath)) return [];
    try {
      const raw = readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as ChapterSnapshot[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  createSnapshot(input: {
    projectId: string;
    chapterId: string;
    title: string;
    note: string;
    content: string;
  }): ChapterSnapshot[] {
    const existing = this.listSnapshots(input.projectId, input.chapterId);
    const entry: ChapterSnapshot = {
      id: `snap-${randomUUID().slice(0, 8)}`,
      projectId: input.projectId,
      chapterId: input.chapterId,
      title: input.title,
      note: input.note.trim() || '手动快照',
      content: input.content,
      wordCount: countNonWhitespace(input.content),
      createdAt: new Date().toISOString(),
    };
    const next = [entry, ...existing].slice(0, 30);
    this.writeAtomicJson(this.getSnapshotPath(input.projectId, input.chapterId), next);
    return next;
  }

  deleteSnapshot(projectId: string, chapterId: string, snapshotId: string): ChapterSnapshot[] {
    const existing = this.listSnapshots(projectId, chapterId);
    const next = existing.filter((s) => s.id !== snapshotId);
    this.writeAtomicJson(this.getSnapshotPath(projectId, chapterId), next);
    return next;
  }

  private getDraftPath(projectId: string, chapterId: string): string {
    assertValidId(projectId);
    assertValidId(chapterId);
    const dir = join(this.draftsDir, projectId);
    mkdirSync(dir, { recursive: true });
    return join(dir, `${chapterId}.json`);
  }

  listAiDrafts(projectId: string, chapterId: string): AiDraft[] {
    const filePath = this.getDraftPath(projectId, chapterId);
    if (!existsSync(filePath)) return [];
    try {
      const raw = readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as AiDraft[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  saveAiDrafts(projectId: string, chapterId: string, drafts: AiDraft[]): AiDraft[] {
    const sorted = [...drafts].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const next = sorted.slice(0, 20);
    this.writeAtomicJson(this.getDraftPath(projectId, chapterId), next);
    return next;
  }
}

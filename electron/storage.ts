import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, extname, join } from 'node:path';
import type {
  AiDraft,
  ChapterSnapshot,
  CreateProjectInput,
  ProjectData,
  ProjectSummary,
} from '../src/types/models';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

function countNonWhitespace(text: string): number {
  return text.replace(/\s+/g, '').length;
}

function assertValidId(id: string): void {
  if (!SAFE_ID_RE.test(id)) {
    throw new Error(`Invalid project ID: ${id}`);
  }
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

  private writeAtomicJson(filePath: string, data: unknown): void {
    const tmpPath = `${filePath}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    renameSync(tmpPath, filePath);
  }

  private seedIfEmpty(): void {
    const files = readdirSync(this.projectsDir).filter((f) => f.endsWith('.json'));
    if (files.length > 0) return;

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
    const files = readdirSync(this.projectsDir).filter((f) => f.endsWith('.json'));
    const summaries: ProjectSummary[] = [];

    for (const file of files) {
      try {
        const raw = readFileSync(join(this.projectsDir, file), 'utf-8');
        const parsed = JSON.parse(raw) as ProjectData;
        if (parsed && parsed.id && Array.isArray(parsed.chapters)) {
          summaries.push(this.summarize(parsed));
        }
      } catch {
        // Ignore corrupted or unrelated JSON files
      }
    }

    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  loadProject(id: string): ProjectData {
    const filePath = this.getProjectPath(id);
    if (!existsSync(filePath)) {
      throw new Error(`Project not found: ${id}`);
    }
    const raw = readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as ProjectData;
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

  saveProject(project: ProjectData): ProjectSummary {
    const filePath = this.getProjectPath(project.id);
    const updated: ProjectData = {
      ...project,
      updatedAt: new Date().toISOString(),
    };
    this.writeAtomicJson(filePath, updated);
    return this.summarize(updated);
  }

  deleteProject(id: string): void {
    const filePath = this.getProjectPath(id);
    if (existsSync(filePath)) {
      unlinkSync(filePath);
    }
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

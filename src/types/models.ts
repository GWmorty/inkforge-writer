import type { BookBible, StoryFact } from './bookCreation';
import type { DeslopMode } from './ai';

export type ProjectKind = 'novel' | 'fanfic' | 'article';

export interface Chapter {
  beatsDraft?: { content: string; mode: 'from_scratch' | 'continue_draft' | 'rewrite' | 'minimal_revise' };
  id: string;
  volumeId: string;
  title: string;
  content: string;
  summary: string;
  notes: string;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface DeletedChapter extends Chapter {
  deletedAt: string;
}

export interface Volume {
  id: string;
  title: string;
  order: number;
  collapsed?: boolean;
}

export interface ReferenceText {
  id: string;
  title: string;
  sourceFileName?: string;
  content: string;
  analysis?: {
    styleNotes: string;
    summary: string;
    extractedAt: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface LoreEntry {
  id: string;
  category: 'character' | 'world' | 'faction' | 'item' | 'style';
  name: string;
  description: string;
  tags: string[];
  pinned: boolean;
  mentions?: number;
  sourceRefId?: string;
  updatedAt: string;
}

export interface ForeshadowItem {
  id: string;
  title: string;
  detail: string;
  chapterId?: string;
  resolved: boolean;
  resolvedNote?: string;
  updatedAt: string;
}

export interface StoryBrief {
  overview: string;
  currentPath: string;
  keyConflicts: string;
  latestChapterNum: number;
  updatedAt: string;
}

export interface OutlineBeat {
  id: string;
  chapterNum: number;
  title: string;
  goal: string;
  status: 'pending' | 'written';
  linkedChapterId?: string;
  updatedAt: string;
}

export interface StoryArcNode {
  id: string;
  title: string;
  chapterRange: string;
  startChapter?: number;
  endChapter?: number;
  summary: string;
  keyCharacters: string[];
  hooks: string[];
  updatedAt: string;
}

export type RelationAttitude = 'ally' | 'hostile' | 'neutral' | 'romantic' | 'complex';

export interface CharacterRelation {
  id: string;
  source: string;
  target: string;
  label: string;
  attitude: RelationAttitude;
  chapterRange?: string;
  detail: string;
  updatedAt: string;
}

export interface CharacterStateMilestone {
  id: string;
  characterName: string;
  chapterRange: string;
  chapterNum?: number;
  location?: string;
  status: string;
  inventory?: string;
  goalOrMental?: string;
  updatedAt: string;
}

export type AntiAiStrength = 'light' | 'standard' | 'strict';

export type GenreStylePreset =
  | 'general'
  | 'xuanhuan'
  | 'urban'
  | 'ancient'
  | 'period'
  | 'suspense'
  | 'romance';

export interface CoreWritingRules {
  showDontTell: boolean;
  rhythmVariation: boolean;
  noMoralEnding: boolean;
  noForcedHook: boolean;
}

export interface StyleGuardConfig {
  enabled: boolean;
  strength: AntiAiStrength;
  useFewShotSamples: boolean;
  bannedPhrases: string[];
  styleSamples: string[];
  customRules: string;
  coreRules?: CoreWritingRules;
  genrePreset?: GenreStylePreset;
  deslopMode?: DeslopMode;
  whitelist?: string[];
}

export type GuidanceScope = 'once' | 'chapter' | 'project';

export interface GuidanceRule {
  id: string; // 'rule-' + uuid 前 8 位
  title: string; // 如「借鉴《玄鉴仙族》的开篇切入」
  sourceStudyId?: string;
  sourceBook?: string;
  techniques: string[];
  scope: GuidanceScope;
  scopeChapterId?: string; // scope === 'chapter' 时
  content: string; // 注入生成的规则文本（≤ 600 字）
  enabled: boolean;
  createdAt: string;
  usedAt?: string; // once 规则被消费后记录
}

export interface ProjectData {
  id: string;
  title: string;
  kind: ProjectKind;
  description: string;
  volumes: Volume[];
  chapters: Chapter[];
  deletedChapters?: DeletedChapter[];
  references: ReferenceText[];
  lore: LoreEntry[];
  foreshadows: ForeshadowItem[];
  storyBrief?: StoryBrief;
  outline: OutlineBeat[];
  storyArcs?: StoryArcNode[];
  relations?: CharacterRelation[];
  stateTimeline?: CharacterStateMilestone[];
  styleGuard?: StyleGuardConfig;
  bookBible?: BookBible;
  storyFacts?: StoryFact[];
  guidanceRules?: GuidanceRule[];
  activeChapterId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSummary {
  id: string;
  title: string;
  kind: ProjectKind;
  description: string;
  chapterCount: number;
  wordCount: number;
  referenceCount: number;
  updatedAt: string;
}

export interface CreateProjectInput {
  title: string;
  kind: ProjectKind;
  description?: string;
}

export interface ImportedTextFile {
  fileName: string;
  title: string;
  content: string;
}

export interface ExportFileInput {
  defaultFileName: string;
  content: string;
  format: 'txt' | 'md';
}

export interface ExportFileResult {
  canceled: boolean;
  filePath?: string;
}

export interface ChapterSnapshot {
  id: string;
  projectId: string;
  chapterId: string;
  title: string;
  note: string;
  content: string;
  wordCount: number;
  createdAt: string;
}

export type AiDraftMode = 'append' | 'next_chapter';

export interface AiDraft {
  id: string; // 'draft-' + uuid 前 8 位
  projectId: string;
  chapterId: string; // 生成时正在查看的章节（锚点）
  action: 'continue' | 'expand' | 'rewrite' | 'outline' | 'custom';
  mode: AiDraftMode;
  targetChapterNum: number;
  title: string; // next_chapter 时的草稿新章标题，其他为 ''
  content: string;
  selection?: { start: number; end: number; text: string }; // rewrite 时的选中原文
  beatId?: string;
  instruction: string;
  modelName: string;
  profileName: string;
  wordCount: number;
  durationMs: number;
  adopted: boolean;
  branch?: boolean; // 分支草稿：基于当前章正文生成的另一种写法
  createdAt: string; // ISO
}

export function countTextWords(text: string): { cjk: number; total: number } {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const total = text.replace(/\s+/g, '').length;
  return { cjk, total };
}

export const PROJECT_KIND_LABELS: Record<ProjectKind, string> = {
  novel: '原创网文',
  fanfic: '续写 / 同人',
  article: '通用文章',
};

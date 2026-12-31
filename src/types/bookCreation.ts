export type NarrativePerspective = 'third_limited' | 'first_person' | 'third_omniscient';

export type TargetPlatform = 'qidian' | 'fanqie' | 'qimao' | 'jjwxc' | 'custom';

export interface BookProfile {
  title: string;
  intro: string;
  category: string;
  tags: string[];
  platform: TargetPlatform;
  platformCustomName?: string;
  audience: string;
  perspective: NarrativePerspective;
  voice: string;
  storyHook: string;
  worldItems: string[];
  hardRules: string[];
}

export interface VolumeStage {
  id: string;
  title: string;
  goal: string;
  startState: string;
  endState: string;
  mustHappen: string[];
  forbidden: string[];
  allowedNewElements: string[];
}

export interface VolumePlan {
  id: string;
  order: number;
  title: string;
  summary: string;
  chapterCount: number;
  chapterCountMode: 'fixed' | 'dynamic';
  chapterRange?: { min: number; max: number };
  stages: VolumeStage[];
}

export interface ChapterPlan {
  chapterId: string;
  volumeId: string;
  stageId?: string;
  chapterNo: number;
  title: string;
  summary: string;
  beats: string[];
  endHook: string;
  characterIds: string[];
  storylineIds: string[];
  targetWords: number;
  maxWords: number;
}

export type CharacterRole = 'protagonist' | 'supporting' | 'antagonist' | 'extra';

export interface CharacterCard {
  id: string;
  name: string;
  aliases: string[];
  role: CharacterRole;
  gender: string;
  age: string;
  identity: string;
  appearance: string;
  personality: string;
  background: string;
  ability: string;
  motivation: string;
  voice: string;
  keywords: string[];
}

export type BibleRelationType = 'family' | 'love' | 'friend' | 'enemy' | 'mentor' | 'other';

export interface BibleCharacterRelation {
  id: string;
  fromId: string;
  toId: string;
  relationType: BibleRelationType;
  label: string;
}

export type WorldCardCategory = 'location' | 'faction' | 'skill' | 'item' | 'system' | 'other';

export interface WorldCard {
  id: string;
  category: WorldCardCategory;
  title: string;
  content: string;
  bullets: string[];
  tags: string[];
}

export interface CoreSystem {
  cultivation?: {
    intro: string;
    realms: Array<{ name: string; desc: string }>;
    more?: string;
  };
  ability?: {
    intro: string;
    innate?: { title: string; desc: string };
    acquired?: { title: string; desc: string };
    dimensions: string[];
  };
  mechanics?: {
    intro: string;
    items: Array<{ title: string; desc: string }>;
  };
  resources?: {
    intro: string;
    items: Array<{ title: string; desc: string }>;
  };
}

export type StorylineType = 'main' | 'branch' | 'character' | 'emotion' | 'foreshadow';
export type StorylineStatus = 'active' | 'pending' | 'closed';

export interface Storyline {
  id: string;
  title: string;
  lineType: StorylineType;
  status: StorylineStatus;
  importance: 1 | 2 | 3 | 4 | 5;
  goal: string;
  conflict: string;
  summary: string;
  keyEvent: string;
}

export type StoryFactKind = 'state' | 'event' | 'relation' | 'foreshadow' | 'payoff';

export interface StoryFact {
  id: string;
  chapterId: string;
  chapterNo: number;
  kind: StoryFactKind;
  subject: string;
  predicate: string;
  object: string;
  text: string;
  quote: string;
  confidence: number;
  refId?: string | null;
  resolved?: boolean;
  createdAt: number;
}

export interface BookBible {
  version: 1;
  profile: BookProfile;
  volumes: VolumePlan[];
  chapterPlans: Record<string, ChapterPlan>;
  worldCards: WorldCard[];
  coreSystem: CoreSystem;
  characters: CharacterCard[];
  relations: BibleCharacterRelation[];
  storylines: Storyline[];
  updatedAt: number;
}

export interface IdeaCandidate {
  title: string;
  ideaText: string;
  readerHook: string;
}

export interface WizardTitleOption {
  id: string;
  name: string;
  direction?: string;
  reason?: string;
}

export interface WizardInitialChapter {
  id: string;
  volumeId: string;
  stageId?: string;
  chapterNo: number;
  title: string;
  summary: string;
}

export interface WizardDraftState {
  step: 1 | 2 | 3 | 4;
  entryMode: 'no_idea' | 'rough_idea' | 'full_idea';
  ideaText: string;
  ideaCandidates: IdeaCandidate[];
  platform: TargetPlatform;
  platformCustomName?: string;
  audience: string;
  category: string;
  tags: string[];
  taste: string;
  perspective: NarrativePerspective;
  voice: string;
  initialChapterCount: number;
  titleOptions: WizardTitleOption[];
  selectedTitleId: string;
  intro: string;
  storyHook: string;
  worldItems: string[];
  hardRules: string[];
  volumes: VolumePlan[];
  initialChapters: WizardInitialChapter[];
  worldCards: WorldCard[];
  coreSystem: CoreSystem;
  characters: CharacterCard[];
  relations: BibleCharacterRelation[];
  storylines: Storyline[];
  updatedAt: number;
}

export type ConflictIssueType = 'name' | 'state' | 'timeline' | 'logic' | 'rule' | 'other';
export type ConflictSeverity = 'high' | 'medium' | 'low';

export interface ConflictIssue {
  id: string;
  type: ConflictIssueType;
  severity: ConflictSeverity;
  text: string;
  quote: string;
  suggestion: string;
  selected?: boolean;
}

export type ProseExampleKey = 'subtext' | 'daily_detail' | 'action_consequence' | 'reveal_tension';

export const PERSPECTIVE_LABELS: Record<NarrativePerspective, string> = {
  third_limited: '第三人称限知',
  first_person: '第一人称（我）',
  third_omniscient: '第三人称全知',
};

export const PLATFORM_LABELS: Record<TargetPlatform, string> = {
  qidian: '起点读书',
  fanqie: '番茄小说',
  qimao: '七猫小说',
  jjwxc: '晋江文学城',
  custom: '自定义平台',
};

export const CHARACTER_ROLE_LABELS: Record<CharacterRole, string> = {
  protagonist: '主角',
  supporting: '主要配角',
  antagonist: '对手/反派',
  extra: '次要角色',
};

export const RELATION_TYPE_LABELS: Record<BibleRelationType, string> = {
  family: '亲属',
  love: '感情',
  friend: '朋友/同盟',
  enemy: '敌对',
  mentor: '师徒/上下级',
  other: '其他',
};

export const WORLD_CARD_CATEGORY_LABELS: Record<WorldCardCategory, string> = {
  location: '地理/场所',
  faction: '势力/组织',
  skill: '功法/技艺',
  item: '器物/道具',
  system: '规则/体系',
  other: '其他设定',
};

export const STORYLINE_TYPE_LABELS: Record<StorylineType, string> = {
  main: '主线',
  branch: '支线',
  character: '人物线',
  emotion: '感情线',
  foreshadow: '伏笔线',
};

export const STORYLINE_STATUS_LABELS: Record<StorylineStatus, string> = {
  active: '进行中',
  pending: '待展开',
  closed: '已收束',
};

export const STORY_FACT_KIND_LABELS: Record<StoryFactKind, string> = {
  state: '状态变化',
  event: '关键事件',
  relation: '关系变化',
  foreshadow: '新埋伏笔',
  payoff: '伏笔回收',
};

export const CONFLICT_TYPE_LABELS: Record<ConflictIssueType, string> = {
  name: '人名称呼',
  state: '人物状态',
  timeline: '时间线',
  logic: '章内逻辑',
  rule: '本书硬规则',
  other: '其他冲突',
};

export const VOICE_PRESETS: Array<{ id: string; label: string; desc: string; sample: string }> = [
  {
    id: 'cool',
    label: '克制冷峻',
    desc: '克制冷峻、少抒情、多动作与留白',
    sample: '门开了半寸，他没先看人，先看地上有没有第二双湿脚印。',
  },
  {
    id: 'witty',
    label: '口语自嘲',
    desc: '口语化、带点自嘲与冷幽默、节奏利落',
    sample: '别人穿越送系统，我穿越送了一张三天后到期的催债单。',
  },
  {
    id: 'punchy',
    label: '紧凑爽感',
    desc: '短句推进、矛盾直给、转折干脆利落',
    sample: '众人还在等他求饶，下一秒，考核碑直接炸出三道金纹。',
  },
  {
    id: 'immersive',
    label: '细腻沉浸',
    desc: '感官细腻、生活实感强、情绪暗涌不直白说破',
    sample: '灶火将熄未熄，瓷碗边沿还留着昨夜没擦干净的桂花糖渍。',
  },
];

export const CATEGORY_PRESETS = [
  '玄幻修仙',
  '都市异能',
  '悬疑诡异',
  '历史权谋',
  '科幻末世',
  '古代言情',
  '现代言情',
  '轻小说/奇幻',
];

export const TASTE_PRESETS = [
  '爽感翻盘',
  '智斗悬疑',
  '升级探索',
  '情感张力',
  '轻松日常',
];

export function createEmptyWizardDraft(): WizardDraftState {
  return {
    step: 1,
    entryMode: 'rough_idea',
    ideaText: '',
    ideaCandidates: [],
    platform: 'qidian',
    platformCustomName: '',
    audience: '男频',
    category: '玄幻修仙',
    tags: [],
    taste: '升级探索',
    perspective: 'third_limited',
    voice: VOICE_PRESETS[0].desc,
    initialChapterCount: 8,
    titleOptions: [],
    selectedTitleId: '',
    intro: '',
    storyHook: '',
    worldItems: [],
    hardRules: [],
    volumes: [],
    initialChapters: [],
    worldCards: [],
    coreSystem: {},
    characters: [],
    relations: [],
    storylines: [],
    updatedAt: Date.now(),
  };
}

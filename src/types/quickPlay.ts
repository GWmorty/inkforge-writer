export type QuickPlayGenreId =
  | 'random'
  | 'xuanhuan'
  | 'xianxia'
  | 'scifi'
  | 'urban'
  | 'suspense'
  | 'romance_modern'
  | 'romance_ancient'
  | 'history'
  | 'infinite'
  | 'light_novel'
  | 'serious_lit';

export type QuickPlayMoodId =
  | '爽快上头'
  | '慢热沉浸'
  | '悬疑烧脑'
  | '轻松沙雕'
  | '深沉克制';

export type QuickPlayLengthId = 'short' | 'standard' | 'long';

export type QuickPlayInspirationMode =
  | 'market_sample'
  | 'pure_ai'
  | 'favourites'
  | 'custom';

export type QuickPlayVariationKind =
  | 'protagonist'
  | 'golden_finger'
  | 'world'
  | 'reopen'
  | 'branch';

export interface QuickPlayInspirationRef {
  title: string;
  platform: string;
  genre: string;
  tags: string;
  intro: string;
  sourceKind: 'local_library' | 'live_board';
}

export interface QuickPlayGenreOption {
  id: QuickPlayGenreId;
  label: string;
  tagline: string;
  subGenres: string[];
  defaultMood: QuickPlayMoodId;
  styleGuide: string;
  hookExamples: string[];
}

export interface QuickPlayLengthOption {
  id: QuickPlayLengthId;
  label: string;
  targetWords: number;
  maxTokens: number;
  desc: string;
}

export interface QuickPlayCharacter {
  name: string;
  role: string;
  trait: string;
  voice: string;
}

export interface QuickPlayChapter {
  id: string;
  chapterNo: number;
  title: string;
  content: string;
  summary: string;
  directionUsed?: string;
  createdAt: string;
}

export interface QuickPlayBook {
  id: string;
  title: string;
  genreId: Exclude<QuickPlayGenreId, 'random'>;
  genreLabel: string;
  subGenre: string;
  mood: QuickPlayMoodId;
  lengthId: QuickPlayLengthId;
  tagline: string;
  synopsis: string;
  protagonist: QuickPlayCharacter;
  supportingCast: QuickPlayCharacter[];
  worldSetting: string;
  hiddenArc: string;
  narrativeVoice: string;
  seedHint?: string;
  inspirationRef?: QuickPlayInspirationRef;
  goldenFinger?: string;
  openingPlan?: string;
  customProtagonist?: string;
  customGoldenFinger?: string;
  variationHint?: string;
  variantOf?: string;
  variationLabel?: string;
  branchFromChapterNo?: number;
  variantSource?: {
    title: string;
    synopsis: string;
    protagonist: { name: string; role: string; trait: string };
    goldenFinger?: string;
    worldSetting: string;
  };
  nextChapterPlan?: string;
  nextChapterPlanForNo?: number;
  chapters: QuickPlayChapter[];
  promotedProjectId?: string;
  createdAt: string;
  updatedAt: string;
}

export const QUICK_PLAY_LENGTH_OPTIONS: QuickPlayLengthOption[] = [
  {
    id: 'short',
    label: '短篇快看',
    targetWords: 1500,
    maxTokens: 6144,
    desc: '约 1500 字/章，节奏飞快',
  },
  {
    id: 'standard',
    label: '标准网文',
    targetWords: 2400,
    maxTokens: 8192,
    desc: '约 2400 字/章，酣畅正好',
  },
  {
    id: 'long',
    label: '大章过瘾',
    targetWords: 3400,
    maxTokens: 8192,
    desc: '约 3400 字/章，沉浸阅读',
  },
];

export const QUICK_PLAY_MOOD_OPTIONS: Array<{ id: QuickPlayMoodId; desc: string }> = [
  { id: '爽快上头', desc: '冲突直给、反转干脆、读着解压' },
  { id: '慢热沉浸', desc: '世界扎实、细节丰满、后劲十足' },
  { id: '悬疑烧脑', desc: '线索密布、层层揭秘、逻辑拉满' },
  { id: '轻松沙雕', desc: '吐槽密集、反套路、笑点不断' },
  { id: '深沉克制', desc: '白描克制、人物立体、余韵悠长' },
];

export const QUICK_PLAY_GENRES: QuickPlayGenreOption[] = [
  {
    id: 'random',
    label: '手气不错 · 全随机',
    tagline: '盲盒模式，随机抽取热门题材与脑洞开局',
    subGenres: ['随机盲盒'],
    defaultMood: '爽快上头',
    styleGuide: '根据随机抽中的题材精准贴合该品类的顶尖文风与阅读节奏。',
    hookExamples: [],
  },
  {
    id: 'xuanhuan',
    label: '玄幻奇幻',
    tagline: '高武世界、异世大陆、诡秘克苏鲁、血脉觉醒',
    subGenres: ['东方玄幻', '高武世界', '诡秘神秘学', '异世大陆', '剑与魔法'],
    defaultMood: '爽快上头',
    styleGuide:
      '注重宏大世界观的局部具象切入、清晰的力量差距与压迫感，开篇即见非凡世界规则与主角破局手段，画面感强、动作利落。',
    hookExamples: ['古老碑林中苏醒的禁忌序列', '底层杂役意外继承失落纪元的残缺法则'],
  },
  {
    id: 'xianxia',
    label: '仙侠修真',
    tagline: '凡人流、苟道长生、剑道宗门、古典仙侠',
    subGenres: ['凡人修仙', '苟道长生', '剑修宗门', '古典仙侠', '修真百艺'],
    defaultMood: '慢热沉浸',
    styleGuide:
      '兼具古典韵味与残酷修真法则，讲究机缘、心性、资源博弈与境界压迫；语言清雅利落，不堆砌廉价古风辞藻，注重修行细节与因果。',
    hookExamples: ['灵根残缺的坊市修器匠', '能看见万物寿元与死劫的边陲散修'],
  },
  {
    id: 'scifi',
    label: '科幻未来',
    tagline: '硬核星际、赛博朋克、末世废土、时间循环',
    subGenres: ['赛博朋克', '硬核星际', '末世废土', '时间循环', '人工智能觉醒'],
    defaultMood: '悬疑烧脑',
    styleGuide:
      '用具体可感的科技细节、社会结构异化或物理规则构建真实感，将宏大科幻设定落到小人物的生死抉择与惊奇发现上。',
    hookExamples: ['深空殖民船上提前醒来十年的维修员', '霓虹雨夜里专门打捞死人记忆的义体医生'],
  },
  {
    id: 'urban',
    label: '都市异能',
    tagline: '灵气复苏、都市脑洞、职场逆袭、幕后黑手',
    subGenres: ['都市脑洞', '灵气复苏', '都市高武', '幕后黑手', '行业传奇'],
    defaultMood: '爽快上头',
    styleGuide:
      '贴近当代生活烟火气，在熟悉的日常场景里撕开超凡裂缝或信息差，对比反差强烈、对话接地气、爽点兑现干脆。',
    hookExamples: ['老旧当铺里只收时间与遗憾的老板', '普通加班族突然能听见城市建筑的记忆'],
  },
  {
    id: 'suspense',
    label: '悬疑推理',
    tagline: '规则怪谈、民俗灵异、刑侦破案、密室心理',
    subGenres: ['规则怪谈', '民俗诡异', '刑侦推理', '密室暴风雪山庄', '心理惊悚'],
    defaultMood: '悬疑烧脑',
    styleGuide:
      '氛围幽微克制，细节草蛇灰线；通过异常感、信息差与精准的感官描写制造窒息张力，不靠廉价一惊一乍，重推理与人心幽暗。',
    hookExamples: ['午夜末班车上多出的一条乘客守则', '深山老宅里每隔七年响起一次的铜铃'],
  },
  {
    id: 'romance_modern',
    label: '现代言情',
    tagline: '破镜重圆、职场双强、双向救赎、都市拉扯',
    subGenres: ['职场双强', '破镜重圆', '双向救赎', '都市甜虐', '娱乐圈'],
    defaultMood: '慢热沉浸',
    styleGuide:
      '重人物张力、微表情与对话潜台词，感情推进自然有拉扯感，男女主各自有独立事业线与人格魅力，拒绝降智工业糖精。',
    hookExamples: ['分手五年后在竞标现场重逢的建筑师与甲方总监', '合租屋里同为社恐的深夜电台主播与插画师'],
  },
  {
    id: 'romance_ancient',
    label: '古代言情',
    tagline: '权谋宅斗、重生复仇、市井种田、江湖情缘',
    subGenres: ['权谋宅斗', '重生改命', '市井种田', '江湖侠情', '朝堂女官'],
    defaultMood: '慢热沉浸',
    styleGuide:
      '古韵自然克制，注重礼制细节、家族利益纠葛与人物智谋交锋；情感藏在克制的试探与并肩同行中，有烟火气也有格局。',
    hookExamples: ['重生回退婚前夜的落魄世家嫡女', '靠一手失传食谱在京城立稳脚跟的厨娘'],
  },
  {
    id: 'history',
    label: '历史权谋',
    tagline: '架空争霸、朝堂博弈、寒门科举、乱世枭雄',
    subGenres: ['架空历史', '朝堂权谋', '寒门科举', '乱世争霸', '大明/盛唐风华'],
    defaultMood: '慢热沉浸',
    styleGuide:
      '注重时代质感、制度逻辑、财政军政与人性博弈，人物有风骨亦有算计，对话考究但不晦涩，用扎实细节还原历史现场感。',
    hookExamples: ['边关小县令靠账本与水利撬动一方时局', '科举落榜的寒门书生被迫卷入盐铁大案'],
  },
  {
    id: 'infinite',
    label: '无限流 / 游戏',
    tagline: '副本求生、全息网游、规则逃杀、第四天灾',
    subGenres: ['无限流副本', '全息网游', '第四天灾', '卡牌构筑', '领主经营'],
    defaultMood: '爽快上头',
    styleGuide:
      '副本规则清晰有博弈空间，主角善于观察漏洞、利用机制破局；节奏明快，有探索惊喜感与团队配合张力。',
    hookExamples: ['每次进入恐怖副本都被系统判定为 NPC 的玩家', '用生活技能通关 S 级生存游戏的诡异天才'],
  },
  {
    id: 'light_novel',
    label: '轻小说 / 脑洞',
    tagline: '反套路吐槽、异世界日常、奇幻冒险、脑洞喜剧',
    subGenres: ['反套路喜剧', '异世界日常', '学院奇幻', '吐槽脑洞', '治愈物语'],
    defaultMood: '轻松沙雕',
    styleGuide:
      '轻快灵动、对话节奏极佳，善用反差萌、精准吐槽与出人意料的脑洞展开，角色性格鲜明有记忆点，读起来轻松上头。',
    hookExamples: ['魔王退休后在人类新手村开了一家奶茶店', '明明想当反派却每次阴差阳错成了大英雄'],
  },
  {
    id: 'serious_lit',
    label: '严肃文学',
    tagline: '现实乡土、时代家族、城市孤独、心理剖析',
    subGenres: ['时代与家族变迁', '当代都市孤独', '乡土与县城纪事', '心理剖析', '现代寓言'],
    defaultMood: '深沉克制',
    styleGuide:
      '追求纯文学的质感与洞察力：克制白描、精准意象、留白与潜台词；拒绝套路化爽点与廉价说教，直面人物内心褶皱、时代洪流与命运的无常，字句有温度与重量。',
    hookExamples: ['北方老工业厂区拆迁前最后一个冬天的三代人', '南方梅雨季里一家即将歇业的旧书店与过客'],
  },
];

export const QUICK_PLAY_PLOT_TWISTS: Array<{
  id: string;
  label: string;
  prompt: string;
}> = [
  {
    id: 'twist',
    label: '来个大反转',
    prompt: '本章安排一个意料之外但合乎情理的剧情大反转，打破主角或读者此前的认知。',
  },
  {
    id: 'escalate',
    label: '冲突升级',
    prompt: '本章把矛盾与对手压力直接拉满，正面交锋，主角展现关键手段或硬刚破局。',
  },
  {
    id: 'slow',
    label: '放慢/感情升温',
    prompt: '本章适当放缓节奏，深入刻画人物相处、关系升温、秘密交心或日常烟火细节。',
  },
];

export function getGenreOption(id: QuickPlayGenreId): QuickPlayGenreOption {
  return QUICK_PLAY_GENRES.find((g) => g.id === id) ?? QUICK_PLAY_GENRES[0];
}

export function getLengthOption(id: QuickPlayLengthId): QuickPlayLengthOption {
  return (
    QUICK_PLAY_LENGTH_OPTIONS.find((l) => l.id === id) ??
    QUICK_PLAY_LENGTH_OPTIONS[1]
  );
}

export function pickRandomConcreteGenre(): QuickPlayGenreOption {
  const concrete = QUICK_PLAY_GENRES.filter((g) => g.id !== 'random');
  return concrete[Math.floor(Math.random() * concrete.length)] ?? concrete[0];
}

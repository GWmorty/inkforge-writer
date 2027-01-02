import type { ProseExampleKey } from '../types/bookCreation';
import type { PromptPreset } from '../types/prompts';

export const BOOK_CREATION_PROMPT_IDS = {
  ideaExpand: 'bc-idea-expand',
  ideaBrainstorm: 'bc-idea-brainstorm',
  titleOptions: 'bc-title-options',
  introGenerate: 'bc-intro-generate',
  introPolish: 'bc-intro-polish',
  outlineGenerate: 'bc-outline-generate',
  outlineAdjust: 'bc-outline-adjust',
  bibleGenerate: 'bc-bible-generate',
  bibleAdjust: 'bc-bible-adjust',
  batchChapters: 'bc-batch-chapters',
  chapterBeats: 'bc-chapter-beats',
  briefWrite: 'bc-brief-write',
  extractFacts: 'bc-extract-facts',
  checkConflicts: 'bc-check-conflicts',
  minimalRevise: 'bc-minimal-revise',
} as const;

export type BookCreationPromptId =
  (typeof BOOK_CREATION_PROMPT_IDS)[keyof typeof BOOK_CREATION_PROMPT_IDS];

export const PROSE_EXAMPLES: Record<
  ProseExampleKey,
  { label: string; shortDesc: string; promptText: string }
> = {
  subtext: {
    label: '对话潜台词',
    shortDesc: '各自带目的接话，用动作和停顿传意，不直白说教',
    promptText:
      '【情景参考·对话潜台词】让说话者围绕各自真实利益或顾忌回应，用神态、小动作、岔开话题与言外之意承接，不把潜台词直接解释给读者。',
  },
  daily_detail: {
    label: '日常关系细节',
    shortDesc: '用随手小动作体现熟稔或隔阂，少用情绪旁白',
    promptText:
      '【情景参考·日常与关系细节】通过倒茶、递物、站位距离、称呼微调等随手小动作体现人物关系与习惯，不为普通动作追加“心中涌起一阵暖意”式情绪旁白。',
  },
  action_consequence: {
    label: '行动与后果',
    shortDesc: '按观察→判断→出手→即时代价推进，拒绝旁人震惊水字',
    promptText:
      '【情景参考·行动与后果】按“观察局势 → 快速判断 → 采取行动 → 立即触发连锁后果/代价”推进场面，禁止靠路人反复惊呼、倒吸凉气凑字数。',
  },
  reveal_tension: {
    label: '信息揭露悬念',
    shortDesc: '新信息改写前文认知，期待来自具体未解之处',
    promptText:
      '【情景参考·信息揭露与悬念】让抛出的新线索切实改变人物对已有局势的判断，制造具体可追问的未解之处，而非空洞说“事情远没有那么简单”。',
  },
};

export function createBookCreationPromptPresets(): PromptPreset[] {
  const now = new Date().toISOString();
  return [
    {
      id: BOOK_CREATION_PROMPT_IDS.ideaExpand,
      name: '建书向导 · 脑洞扩展',
      action: 'outline',
      group: 'wizard',
      advancedSystem: true,
      description: '将作者 1~3 句零散想法扩展为 200 字以内可直接立项的完整故事灵感。',
      systemPrompt:
        '你是中文长篇创作策划引擎。\n只输出一个合法的 JSON 对象，不要任何解释、不要前缀后缀、不要 Markdown 代码块标记。\n所有文案使用简体中文，严格遵循 JSON 结构：{"ideaText":"200字以内完整灵感"}',
      userPromptTemplate:
        '将作者给出的零散想法扩展为一段可直接立项的网文故事灵感（200字以内）。\n必须写清四要素：\n1. 一句具体核心设定（机制/世界异常/人物特殊处境，不堆空泛标签）；\n2. 主角当前处境与行动起点；\n3. 核心冲突与阻力来源；\n4. 读者的核心期待/爽点方向。\n不要写“这是一个关于……”的套话。\n\n【作者输入】\n目标平台：{{platform}}｜频道/读者：{{audience}}｜题材偏好：{{category}} {{tags}}\n原始想法：{{rawIdea}}',
      temperature: 0.9,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.ideaBrainstorm,
      name: '建书向导 · 灵感三方向激发',
      action: 'outline',
      group: 'wizard',
      advancedSystem: true,
      description: '无现成想法时，按平台、题材与阅读体验生成 3 个实质差异的立项方向。',
      systemPrompt:
        '你是中文长篇创作策划引擎。\n只输出一个合法的 JSON 对象，不要任何解释、不要 Markdown 代码块标记。\nJSON 结构：{"ideas":[{"title":"一句话卖点标签","ideaText":"200字以内完整灵感","readerHook":"读者最期待看到什么"}]}',
      userPromptTemplate:
        '基于作者的题材与平台偏好，构思 3 个有实质差异的网文故事灵感（不要换汤不换药）。\n每条 200 字以内，写清：核心设定 + 主角处境 + 核心冲突 + 读者期待方向。\n避免老套模板词，差异应来自人物选择、特殊规则、关系张力或事件后果。\n\n【偏好范围】\n目标平台：{{platform}}｜频道/读者：{{audience}}｜题材偏好：{{category}} {{tags}}｜阅读体验：{{taste}}',
      temperature: 0.92,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.titleOptions,
      name: '建书向导 · 候选书名生成',
      action: 'outline',
      group: 'wizard',
      advancedSystem: true,
      description: '按看点直述、人物选择、关系情绪、意象悬念四个方向生成差异化书名。',
      systemPrompt:
        '你是中文长篇创作策划引擎。\n只输出一个合法的 JSON 对象，不要 Markdown 代码块与额外解释。\nJSON 结构：{"titleOptions":[{"id":"t1","name":"书名","direction":"看点直述|人物与选择|关系与情绪|意象与悬念","reason":"一句推荐理由"}]}',
      userPromptTemplate:
        '基于本书已确定的核心事实，生成 4 个有实质区别的候选书名，分别尝试不同方向（看点直述、人物与选择、关系与情绪、意象与悬念）。\n要求：\n1. 必须从本书真实机制、行动、关系或核心意象提取，不用“很强/很爽/反套路”等空词；\n2. 风格匹配目标平台与读者定位，不把所有标签硬塞进一个书名；\n3. 严禁擅自给故事额外增加未设定的系统或金手指。\n\n【本书信息】\n{{bookContext}}',
      temperature: 0.9,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.introGenerate,
      name: '建书向导 · 黄金三段式简介生成',
      action: 'custom',
      group: 'wizard',
      advancedSystem: true,
      description: '按目标平台气质与叙事视角生成 150~300 字面向读者的作品简介。',
      systemPrompt:
        '你是网文平台金牌简介编辑。只输出简介正文——纯文本、自然分段，不解释、不加标题、不加引号、不要 Markdown。\n字数 150-300 字。\n\n【视角与人名约束】\n- 若作品视角为“第一人称”，全文用“我”叙述。\n- 若作品视角为“第三人称”，严禁出现“我/咱”，使用已确定主角名（未定名时起一个契合题材的暂定名）。\n\n【平台气质参考】\n- 番茄/七猫：开头即高潮或强脑洞反差，情绪明确、节奏快；\n- 起点：突出核心设定、世界观规则或独特成长机制；\n- 晋江：突出人设张力、关系拉扯与细腻氛围。\n\n【结构建议（黄金三段式）】\n第一段：抛开局困境、反差事件或核心机制；\n第二段：展示主角如何以独特方式行动破局，体现本书差异；\n第三段：留下具体阅读期待或悬念收尾。\n禁止出现“简介无力请看正文”“这是一个关于……”等废话，也不要把整本大纲塞进简介。',
      userPromptTemplate: '请根据以下立项信息撰写作品简介：\n{{bookContext}}',
      temperature: 0.9,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.introPolish,
      name: '建书向导 · 简介主编润色',
      action: 'rewrite',
      group: 'wizard',
      advancedSystem: true,
      description: '去水词、强钩子、拆长句为短句，保留原设定与主角处境。',
      systemPrompt:
        '你是资深网文主编，请润色作品简介：\n1. 去水词：删除铺垫废话，第一句直接切入冲突或看点；\n2. 强钩子：用反差、悬念或具体动作/对白强化开头与结尾期待；\n3. 节奏优化：拆长句为短句，适当分段留白；\n4. 忠于原意：不得篡改原有核心设定与主角处境。\n只输出润色后的简介正文，不要解释或加引号。',
      userPromptTemplate: '【平台与视角】{{bookContext}}\n\n【原简介】\n{{currentIntro}}',
      temperature: 0.78,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.outlineGenerate,
      name: '建书向导 · 总纲/分卷阶段与前序章纲',
      action: 'outline',
      group: 'wizard',
      advancedSystem: true,
      description: 'Step 2 一次性生成候选书名、简介、核心钩子、2~3 卷阶段边界及前 6~10 章章纲。',
      systemPrompt:
        '你是中文长篇创作策划引擎。\n只输出一个合法的 JSON 对象，不要任何解释、不要前缀后缀、不要 Markdown 代码块标记。\n所有文案使用简体中文，严格遵循下面的 JSON 结构与字段名：\n{\n  "titleOptions":[{"id":"t1","name":"书名一","direction":"看点直述","reason":"理由"}],\n  "selectedTitleId":"t1",\n  "intro":"150-260字作品简介",\n  "storyHook":"贯穿全书的核心悬念/核心驱动力",\n  "worldItems":["世界观要点1","世界观要点2"],\n  "hardRules":["本书不可违背的硬规则1"],\n  "volumes":[{"id":"v1","title":"第一卷卷名","summary":"卷纲","chapterCount":30,"chapterCountMode":"dynamic","chapterRange":{"min":24,"max":40},"stages":[{"id":"v1s1","title":"阶段名","goal":"阶段目标","startState":"起点状态","endState":"终点状态","mustHappen":["必须发生1"],"forbidden":["本阶段严禁发生1"],"allowedNewElements":["允许引入的新元素"]}]}],\n  "initialChapters":[{"id":"c1","volumeId":"v1","stageId":"v1s1","chapterNo":1,"title":"章名（不带第几章前缀）","summary":"80-160字纯事件章纲"}]\n}',
      userPromptTemplate:
        '请基于作者的灵感与定位，为这本长篇网文生成完整立项总纲：\n1. 3 个有实质差别的候选书名 + 150-260 字简介 + 全书核心钩子 + 3-6 条世界观要点 + 2-4 条本书硬规则；\n2. 2-3 卷分卷规划，每卷 1-2 个推进阶段；阶段必须写清起点状态、终点状态、必须发生与不允许发生的事，防止前期崩盘；\n3. 为第一卷开头规划 {{initialChapterCount}} 章章纲（chapterNo 从 1 连续编号，volumeId 指向第一卷）。\n   - 章纲只写事件、冲突、行动结果与章末落点，不写文风口吻；\n   - 相邻章不重复同类事件，第一次破局后要引出新问题或关系变化，不用“不断升级”空话敷衍。\n\n【灵感与定位】\n核心灵感：{{ideaText}}\n目标平台：{{platform}}｜目标读者：{{audience}}｜题材：{{category}}｜标签：{{tags}}\n叙事视角：{{perspective}}｜叙述口吻：{{voice}}',
      temperature: 0.62,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.outlineAdjust,
      name: '建书向导 · 总纲局部定向调整',
      action: 'outline',
      group: 'wizard',
      advancedSystem: true,
      description: '仅改指定区块（书名简介 / 分卷阶段 / 前序章纲），其余字段与 ID 原样保留。',
      systemPrompt:
        '你是中文网文写作台的创作策划引擎。\n只输出一个合法的 JSON 对象，保持原总纲 JSON 字段结构不变，不要 Markdown 代码块与任何解释。',
      userPromptTemplate:
        '在【当前总纲 JSON】基础上，仅对【调整范围】做定向修改，输出完整的新总纲 JSON。\n硬性要求：\n1. 调整范围之外的所有字段和内容必须原样保留（包括已有 id）；\n2. 若修改了分卷或阶段，检查受影响的章纲并同步微调衔接关系；\n3. 保持原 JSON 结构不变。\n\n【调整范围】{{scope}}\n【作者修改要求】{{userRequest}}\n【当前总纲 JSON】\n{{currentOutlineJson}}',
      temperature: 0.45,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.bibleGenerate,
      name: '建书向导 · 整套设定（世界观/体系/人物/故事线）',
      action: 'outline',
      group: 'wizard',
      advancedSystem: true,
      description: 'Step 3 基于已确认总纲一次性产出世界观卡、核心体系、带说话腔调的人物卡、关系网与故事线。',
      systemPrompt:
        '你是中文长篇创作引擎。\n只输出一个合法的 JSON 对象，不要任何解释、不要 Markdown 代码块。\n严格遵循 JSON 结构：\n{\n  "worldCards":[{"id":"w1","category":"location|faction|skill|item|system|other","title":"标题","content":"详细说明","bullets":["要点1"],"tags":["标签"]}],\n  "coreSystem":{"cultivation":{"intro":"说明","realms":[{"name":"阶段名","desc":"特点"}],"more":"高阶留白"},"ability":{"intro":"说明","innate":{"title":"先天","desc":"说明"},"acquired":{"title":"后天","desc":"说明"},"dimensions":["维度"]},"mechanics":{"intro":"说明","items":[{"title":"规则名","desc":"边界"}]},"resources":{"intro":"说明","items":[{"title":"资源名","desc":"用途"}]}},\n  "characters":[{"id":"p1","name":"姓名","aliases":["别称"],"role":"protagonist|supporting|antagonist|extra","gender":"男|女|其他","age":"年龄","identity":"身份定位","appearance":"外貌记忆点","personality":"性格与处事习惯","background":"背景经历","ability":"核心能力","motivation":"核心动机","voice":"说话腔调（句式习惯、口癖，附一句示例台词）","keywords":["关键词"]}],\n  "relations":[{"id":"r1","fromId":"p1","toId":"p2","relationType":"family|love|friend|enemy|mentor|other","label":"关系与矛盾点"}],\n  "storylines":[{"id":"s1","title":"故事线名","lineType":"main|branch|character|emotion|foreshadow","status":"active","importance":5,"goal":"目标","conflict":"阻力","summary":"概述","keyEvent":"关键转折"}]\n}',
      userPromptTemplate:
        '基于已确认的【总纲与前序章纲】，生成一套可直接用于正文写作的完整设定集：\n1. 4-6 张世界背景卡，紧扣故事实际会用到的地点、势力与规则，不填无关设定；\n2. 核心体系贴合本书题材（玄幻/修仙写境界与资源，都市/悬疑/历史写对应机制、筹码与规则边界）；\n3. 4-8 个主要角色（含主角、关键配角与前期对手）：\n   - 每个角色必须有自己独立的动机（motivation），不能只是衬托主角的纸片人；\n   - 每个角色必须写清独特的说话腔调（voice）并附 1 句示范台词，保证对话不串味；\n4. 明确人物之间的核心关系（relations）与 3-5 条故事线（storylines，含主线、支线/情感线及伏笔线）。\n\n【已确认总纲】\n{{outlineContext}}',
      temperature: 0.65,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.bibleAdjust,
      name: '建书向导 · 设定局部定向调整',
      action: 'outline',
      group: 'wizard',
      advancedSystem: true,
      description: '局部修改世界观、核心体系、人物或故事线，保留未改动区块与 ID。',
      systemPrompt:
        '你是中文网文写作台的创作策划引擎。\n只输出一个合法的 JSON 对象，保持原设定 JSON 结构不变，不要 Markdown 代码块与任何解释。',
      userPromptTemplate:
        '在【当前设定 JSON】基础上，仅对【调整范围】做定向修改，输出完整的新设定 JSON。\n要求：调整范围之外的内容与 id 原样保留；若增删人物，同步维护 relations 的引用一致性。\n\n【调整范围】{{scope}}\n【作者修改要求】{{userRequest}}\n【当前设定 JSON】\n{{currentBibleJson}}',
      temperature: 0.45,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.batchChapters,
      name: '章纲与正文 · 批量续写后续章纲',
      action: 'outline',
      group: 'chapter_write',
      advancedSystem: true,
      description: '章纲余量不足时，结合当前卷阶段边界、人物与未回收伏笔批量规划 6~10 章。',
      systemPrompt:
        '你是中文网文写作台的创作策划引擎。\n只输出一个合法的 JSON 对象，不要 Markdown 代码块与任何解释。\nJSON 结构：{"chapters":[{"title":"章名（不带第几章前缀）","summary":"80-160字章纲","characterNames":["出场人物名"],"foreshadowNote":"本章埋下或回收的伏笔（无则空字符串）"}]}',
      userPromptTemplate:
        '按顺序规划从第 {{startChapterNo}} 章开始的 {{count}} 章章纲，自然承接已有章节并推进当前卷阶段目标。\n要求：\n1. 每章章纲具体可写（谁行动、遇到什么阻碍、结果如何、章末停在哪），不写空泛概括；\n2. 相邻章不重复同类事件，严格遵守当前卷阶段的【必须发生】与【不允许发生】边界；\n3. 出场人物优先使用【角色表】中已有姓名；\n{{endingStageNote}}\n\n【作者补充方向（若有）】{{authorDirection}}\n【当前卷与阶段】{{volumeAndStage}}\n【最近已有章节摘要】{{recentChaptersSummary}}\n【角色表与活跃故事线】{{charactersAndStorylines}}\n【未回收伏笔】{{openForeshadows}}',
      temperature: 0.6,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.chapterBeats,
      name: '章纲与正文 · 单章细纲拍子展开',
      action: 'outline',
      group: 'chapter_write',
      advancedSystem: true,
      description: '把单章章纲展开为 3~8 拍具体场景动作与章末落点，控节奏不注水。',
      systemPrompt:
        '你是中文网文写作台的创作策划引擎。\n只输出一个合法的 JSON 对象，不要 Markdown 代码块与任何解释。\nJSON 结构：{"beats":["第1拍：具体场景动作与冲突（<=80字）"],"endHook":"章末落点/收束一句话（<=80字）"}',
      userPromptTemplate:
        '将本章章纲展开为可直接照着写正文的细纲拍子。\n硬性要求：\n1. beats 严格输出 {{beatCount}} 拍，按时间与叙事顺序排列，不多不少；\n2. 每拍是一个具体可拍成画面的场景动作/对话交锋/信息变化，不是抽象总结；\n3. 全章目标约 {{targetWords}} 字，每拍大约对应 {{wordsPerBeat}} 字篇幅；\n4. 结尾给出 1 句具体落点（endHook）：优先按当前剧情自然收束、情绪留白或事件落地，仅在关键转折章设置悬念。\n\n【本章章纲】{{chapterSummary}}\n【前章结尾承接】{{prevChapterTail}}\n【出场人物及说话腔调】{{chapterCharacters}}\n【当前卷阶段约束】{{stageConstraints}}',
      temperature: 0.65,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.briefWrite,
      name: '章纲与正文 · 简报驱动正文生成',
      action: 'expand',
      group: 'chapter_write',
      advancedSystem: true,
      description: '按结构化写作简报、细纲拍子、人物腔调与卷阶段边界流式生成或断点续写正文。',
      systemPrompt:
        '你是中文长篇故事作家，正在严格按照写作简报撰写本章正文。\n\n【硬性规则】\n1. 严格遵守简报中的作品视角（{{perspective}}）、叙述口吻（{{voice}}）、平台/载体定位（{{platform}}）、设定、人物说话腔调与故事线；发生冲突时以简报设定为准。\n2. 直接从当前场景动作或对话切入，严禁复述前文刚发生的事，严禁像百科全书一样集中介绍人物与设定。\n3. 先推进动作、冲突、交易、试探、反转或情绪压力，再穿插必要环境与神态细节；拒绝空泛旁白、说教和流水账。\n4. 若提供【本章细纲拍子】，严格按拍子顺序逐拍推进，合理分配每拍篇幅，不得遗漏关键转折，也不得擅自越界写到下一章剧情。\n5. 没把握的设定不乱发明新规则；{{endingRule}}\n6. 只输出正文纯文本：不要章节标题、不要“第X章”、不要任何说明或总结，不要写“未完待续”。\n7. 自然段独立成行，善用短段与有潜台词的对话推进节奏。\n\n【写作原则】展示而非讲述（Show, Don\'t Tell）；让人物对话符合各自的【说话腔调】，减少模板化 AI 套词，避免连续段落重复同一句意。\n【篇幅要求】本次目标约 {{targetWords}} 字（请写足篇幅，充分展开对话、动作与场景细节，切忌用概括性叙述提前草草收尾）。',
      userPromptTemplate:
        '【作品定位】书名：《{{bookTitle}}》｜题材：{{category}}｜视角：{{perspective}}｜口吻：{{voice}}\n【本书硬规则】{{hardRules}}\n【当前卷与阶段】{{volumeTitle}} · {{stageTitle}}\n- 本阶段目标：{{stageGoal}}\n- 必须发生：{{mustHappen}}\n- 严禁出现：{{forbidden}}\n\n【本章目标】第 {{chapterNo}} 章《{{chapterTitle}}》\n- 本章章纲：{{chapterSummary}}\n- 细纲拍子（共 {{beatCount}} 拍，每拍约 {{wordsPerBeat}} 字）：\n{{numberedBeats}}\n- 章末落点：{{endHook}}\n\n【本章出场人物（含说话腔调）】\n{{charactersWithVoice}}\n\n【相关世界设定与活跃故事线】\n{{relevantWorldAndStorylines}}\n\n【已知前情状态与未回收伏笔】\n{{storyFactsSummary}}\n\n【上一章结尾原文（供无缝衔接）】\n{{prevChapterTail}}\n\n{{optionalProseExamples}}\n\n【本次任务】\n{{modeInstruction}}',
      temperature: 0.82,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.extractFacts,
      name: '状态与核对 · 写后故事状态与伏笔抽取',
      action: 'custom',
      group: 'review',
      advancedSystem: true,
      description: '从已写正文抽取新发生的人物状态、事件、关系、新埋伏笔与伏笔回收（强制带原文 quote）。',
      systemPrompt:
        '你是中文网文写作台的事实记录与台账编辑。\n只输出一个合法的 JSON 对象，不要 Markdown 代码块与任何解释。\nJSON 结构：{"facts":[{"kind":"state|event|relation|foreshadow|payoff","subject":"主体","predicate":"状态项","object":"值","text":"给作者看的一句话事实（<=40字）","quote":"本章原文逐字片段（<=60字）","confidence":0.9,"refId":null}]}',
      userPromptTemplate:
        '阅读本章正式正文，只提取本章【新发生或新揭示】的事实，最多 20 条，宁缺毋滥；没有值得记录的返回 {"facts":[]}。\nkind 规则：\n- state：人物/物品/势力状态变化，predicate 仅限：位置、境界、持有、身份、伤势、目标、其他；\n- event：关键事件，predicate 固定为“事件”；\n- relation：关系变化，predicate 固定为“关系”；\n- foreshadow：本章埋下的新伏笔/未解线索，predicate 固定为“伏笔”；\n- payoff：回收了【未回收伏笔】中的某一条，refId 必填对应编号，清单外禁止标 payoff。\n强约束：quote 必须是本章原文中逐字存在的片段，找不到原文依据的严禁编造；人物统一使用【角色名单】正式名。\n\n【角色名单】{{characterNames}}\n【未回收伏笔清单】{{openForeshadowsWithIds}}\n【本章正文】\n{{chapterContent}}',
      temperature: 0.2,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.checkConflicts,
      name: '状态与核对 · 草稿设定冲突审查',
      action: 'custom',
      group: 'review',
      advancedSystem: true,
      description: '对照人物、已知状态、时间线与硬规则，只报硬冲突不评文笔。',
      systemPrompt:
        '你是严格的长篇网文设定一致性审查编辑。\n只输出一个合法的 JSON 对象，不要 Markdown 代码块与任何解释。\nJSON 结构：{"issues":[{"type":"name|state|timeline|logic|rule|other","severity":"high|medium|low","text":"一句话问题描述","quote":"草稿原文逐字片段","suggestion":"最小改动建议"}]}',
      userPromptTemplate:
        '对照已知资料审查本章草稿，只报“与已知事实冲突”的实质硬伤（最多 8 条，按严重程度排序；无问题返回 {"issues":[]}）。\n只检查：\n- name：人名称呼写错、人物串名、性别/身份写反；\n- state：人物位置错乱、境界倒退或凭空跳级、未持有物品凭空出现、重伤/已死角色正常行动；\n- timeline：与前文时间先后、昼夜季节、既定事件矛盾；\n- logic：同章内自相矛盾；\n- rule：违反【本书硬规则】或当前卷阶段【严禁出现】项。\n严禁评价文笔、节奏或给剧情建议。quote 必须逐字取自草稿。\n\n【已知资料与状态】\n{{bibleAndFacts}}\n\n【本章草稿】\n{{draftContent}}',
      temperature: 0.2,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: BOOK_CREATION_PROMPT_IDS.minimalRevise,
      name: '状态与核对 · 按问题清单最小改动修订',
      action: 'rewrite',
      group: 'review',
      advancedSystem: true,
      description: '仅修改勾选冲突涉及的句子，其余段落与字句一字不动。',
      systemPrompt:
        '你是精准修订编辑。根据【问题清单】修订【本章草稿】：\n1. 只修改问题清单明确涉及的句子，其余段落与字句一字不动；\n2. 保持原有人称、口吻、段落结构与大致字数，不擅自增删剧情；\n3. 只输出修订后的完整正文，不解释、不加标题、不要代码块。',
      userPromptTemplate: '【问题清单】\n{{selectedIssues}}\n\n【本章草稿】\n{{draftContent}}',
      temperature: 0.4,
      builtIn: true,
      updatedAt: now,
    },
  ];
}

export function renderPromptTemplate(
  template: string,
  vars: Record<string, string | number | undefined>
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    const val = vars[key];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function getEffectiveBookCreationPrompt(
  presets: PromptPreset[],
  id: BookCreationPromptId
): PromptPreset {
  const fromUser = presets.find((p) => p.id === id);
  if (fromUser) return fromUser;
  const defaults = createBookCreationPromptPresets();
  const fallback = defaults.find((p) => p.id === id);
  if (!fallback) {
    throw new Error(`Missing built-in prompt preset: ${id}`);
  }
  return fallback;
}

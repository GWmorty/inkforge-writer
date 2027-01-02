import type { ChatMessage, DeslopReport } from '../types/ai';
import type {
  CoreWritingRules,
  GenreStylePreset,
  ProjectData,
  StyleGuardConfig,
} from '../types/models';

export interface GenreStylePresetMeta {
  id: GenreStylePreset;
  label: string;
  desc: string;
  guidance: string;
}

/**
 * 墨枢原创分题材语感预设：仅校准该题材最易出戏的 AI 腔与叙事重心，不强加机械硬指标。
 */
export const GENRE_STYLE_PRESETS: GenreStylePresetMeta[] = [
  {
    id: 'general',
    label: '通用网文',
    desc: '均衡自然，适合多数长篇题材',
    guidance: '',
  },
  {
    id: 'xuanhuan',
    label: '玄幻爽文',
    desc: '保住冲突力度与压迫感，少抒情多兑现',
    guidance:
      '冲突与交锋靠实力差距、代价交换和干脆结果推进；切勿为了去 AI 味把主角语气改软、改犹豫或写过多心理自我检讨。动作和招式交锋多用短促动词与具体物件损毁呈现，减少空洞威压形容与旁观者轮流惊叹。',
  },
  {
    id: 'urban',
    label: '现代都市',
    desc: '接地气与现实流程感，拒演播腔',
    guidance:
      '人物处事、职场沟通与日常花销贴合真实生活常识，不要把所有人写成一个腔调的冷面精英。对话允许抢话、省略主语、发微信或被打断，避免书面化长句讲道理和整齐划一的问答节奏。',
  },
  {
    id: 'ancient',
    label: '古言权谋',
    desc: '守住礼法分寸，戒成语堆砌与现代词',
    guidance:
      '称谓、尊卑次序与席面规矩合乎古代语境，严禁混入现代网络热词或心理学分析词；同时避免为了古风堆砌生僻骈句和四字成语，以平实克制的白描、账目往来和言外之意写出城府与拉扯。',
  },
  {
    id: 'period',
    label: '年代现实',
    desc: '重生活细节与时代常识，拒滤镜模板',
    guidance:
      '靠具体物资、称呼习惯、邻里人情和当时办事流程立住年代感，不要反复依赖空泛的泛黄破旧意象词。严禁把当代价值观或心理术语强行塞进角色口吻里，保留乡土/工厂/院落里自然的生活摩擦与烟火气。',
  },
  {
    id: 'suspense',
    label: '悬疑推理',
    desc: '线索与信息来源严谨，拒虚张声势',
    guidance:
      '用可核对的物证、时间差、动作破绽和推理链条制造压迫感，少用空泛阴森形容词代替真实危险。严格区分“角色亲眼看到/听到的事实”与“主观猜测”，避免让角色在没有线索来源时突然灵光一闪猜中真相。',
  },
  {
    id: 'romance',
    label: '言情拉扯',
    desc: '重言外之意与动作反差，戒甜腻套话',
    guidance:
      '情绪张力靠嘴硬、回避、停顿、距离变化和小物件细节体现，不要反复写直白心动标签或暧昧气氛模板句。对话里保留答非所问与克制留白，让好感或委屈藏在人物做出的实际选择里，而不是让旁白反复点破。',
  },
];

export const DEFAULT_CORE_WRITING_RULES: CoreWritingRules = {
  showDontTell: true,
  rhythmVariation: true,
  noMoralEnding: true,
  noForcedHook: true,
};

export const CORE_WRITING_RULE_META: Array<{
  key: keyof CoreWritingRules;
  title: string;
  scope: string;
  promptPreview: string;
}> = [
  {
    key: 'showDontTell',
    title: '白描呈现（Show Don\'t Tell）',
    scope: '全部模式',
    promptPreview:
      '严禁直接给情绪贴标签（如“他感到愤怒/悲伤/复杂”），改用微动作、视线移动、呼吸停顿、物件细节或冷场侧面呈现。',
  },
  {
    key: 'rhythmVariation',
    title: '长短句呼吸感（破除匀速陈述）',
    scope: '全部模式',
    promptPreview:
      '打破长度相近的平稳陈述句；紧张交锋多用 4~12 字短句断句，舒缓处配错落长句，对话带停顿、打断与潜台词。',
  },
  {
    key: 'noMoralEnding',
    title: '禁止 AI 升华 / 说教收尾',
    scope: '全部模式',
    promptPreview:
      '严禁“这一刻他明白…/命运的齿轮开始转动”式总结与感慨，让画面自然停在动作、眼神或事件落点上。',
  },
  {
    key: 'noForcedHook',
    title: '拒绝每章强行留钩子 / 预告下章',
    scope: '网文 & 同人',
    promptPreview:
      '不要每章末尾硬凑神秘脚步声、暗中窥视或预告式悬念；过渡章应平稳自然收束，只在真正大转折处顺势留白。',
  },
];

/**
 * Curated community Chinese web-novel "AI-slop" cliché blacklist
 * (compiled from web-novel author guides & high-frequency LLM tells).
 */
export const DEFAULT_BANNED_PHRASES: string[] = [
  // 情绪贴标签 & 烂梗动作
  '嘴角勾起',
  '一抹玩味',
  '一抹弧度',
  '唇角微扬',
  '瞳孔骤缩',
  '瞳孔微缩',
  '倒吸一口凉气',
  '眼神微眯',
  '闪过一丝',
  '闪过一抹',
  '泛起一丝',
  '不由自主',
  '心头一震',
  '内心翻涌',
  '波澜起伏',
  '五味杂陈',
  '百感交集',
  '神色复杂',
  '深邃的眼眸',
  '空气仿佛凝固',
  '气氛顿时凝固',
  '时间仿佛静止',
  '弥漫着',
  '深吸一口气',
  '缓缓开口',
  '微微颔首',
  '陷入了沉思',
  '恐怖如斯',
  // 公文腔 / 翻译腔 / 强行升华
  '总而言之',
  '综上所述',
  '值得一提的是',
  '毋庸置疑',
  '显而易见',
  '不仅如此',
  '更重要的是',
  '换句话说',
  '然而，事情并没有',
  '戏剧性的一幕',
  '令人意想不到的是',
  '命运的齿轮',
  '仿佛在诉说着',
  '这一刻，他终于明白',
  '这让他意识到',
];

const PATTERN_CHECKS: Array<{ label: string; re: RegExp }> = [
  { label: '「不是…而是…」句式', re: /不是[^，。！？\n]{1,18}而是/g },
  { label: '「与其说…不如说…」句式', re: /与其说[^，。！？\n]{1,18}不如说/g },
  { label: '「仿佛…一般/似的」比喻腔', re: /(?:仿佛|宛如|犹如)[^，。！？\n]{2,18}(?:一般|似的|一样)/g },
  { label: '「带着一丝/一抹」贴标签', re: /带着一(?:丝|抹|缕|阵)[^，。！？\n]{1,8}/g },
];

export interface AiFlavorHit {
  phrase: string;
  count: number;
}

export interface AiFlavorReport {
  score: number; // 0 (most human) to 100 (heavy AI flavor)
  level: 'clean' | 'mild' | 'moderate' | 'heavy';
  levelLabel: string;
  totalHits: number;
  hits: AiFlavorHit[];
  avgSentenceLen: number;
  burstinessStd: number;
  rhythmNote: string;
}

export function createDefaultStyleGuard(): StyleGuardConfig {
  return {
    enabled: true,
    strength: 'standard',
    useFewShotSamples: true,
    bannedPhrases: [...DEFAULT_BANNED_PHRASES],
    styleSamples: [],
    customRules: '',
    coreRules: { ...DEFAULT_CORE_WRITING_RULES },
    genrePreset: 'general',
    deslopMode: 'auto',
    whitelist: [],
  };
}

export function resolveStyleGuard(project: ProjectData): StyleGuardConfig {
  const base = createDefaultStyleGuard();
  if (!project.styleGuard) return base;
  return {
    enabled: project.styleGuard.enabled ?? base.enabled,
    strength: project.styleGuard.strength ?? base.strength,
    useFewShotSamples: project.styleGuard.useFewShotSamples ?? base.useFewShotSamples,
    bannedPhrases: Array.isArray(project.styleGuard.bannedPhrases)
      ? project.styleGuard.bannedPhrases
      : base.bannedPhrases,
    styleSamples: Array.isArray(project.styleGuard.styleSamples)
      ? project.styleGuard.styleSamples
      : [],
    customRules: project.styleGuard.customRules ?? '',
    genrePreset: project.styleGuard.genrePreset ?? 'general',
    deslopMode: project.styleGuard.deslopMode ?? 'auto',
    whitelist: Array.isArray(project.styleGuard.whitelist)
      ? project.styleGuard.whitelist
      : [],
    coreRules: {
      ...DEFAULT_CORE_WRITING_RULES,
      ...(project.styleGuard.coreRules ?? {}),
    },
  };
}

export function analyzeAiFlavor(
  text: string,
  bannedPhrases: string[] = DEFAULT_BANNED_PHRASES
): AiFlavorReport {
  const clean = text.trim();
  if (clean.length < 30) {
    return {
      score: 0,
      level: 'clean',
      levelLabel: '内容较短',
      totalHits: 0,
      hits: [],
      avgSentenceLen: 0,
      burstinessStd: 0,
      rhythmNote: '字数较少，暂不评估句式节奏',
    };
  }

  const hits: AiFlavorHit[] = [];
  let totalHits = 0;

  for (const rawPhrase of bannedPhrases) {
    const phrase = rawPhrase.trim();
    if (phrase.length < 2) continue;
    let count = 0;
    let pos = 0;
    while (true) {
      const idx = clean.indexOf(phrase, pos);
      if (idx === -1) break;
      count += 1;
      pos = idx + phrase.length;
    }
    if (count > 0) {
      hits.push({ phrase, count });
      totalHits += count;
    }
  }

  for (const pat of PATTERN_CHECKS) {
    const matches = clean.match(pat.re);
    if (matches && matches.length > 0) {
      hits.push({ phrase: pat.label, count: matches.length });
      totalHits += matches.length;
    }
  }

  hits.sort((a, b) => b.count - a.count);

  // Compute sentence-length burstiness (human prose alternates short & long sentences)
  const sentences = clean
    .split(/[。！？!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const lens = sentences.map((s) => s.length);
  const avgSentenceLen =
    lens.length > 0 ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
  const variance =
    lens.length > 1
      ? lens.reduce((sum, l) => sum + (l - avgSentenceLen) ** 2, 0) / lens.length
      : 0;
  const burstinessStd = Math.sqrt(variance);

  // Cliché density per 1000 chars + rhythm monotony penalty
  const perK = (totalHits / Math.max(250, clean.length)) * 1000;
  const rhythmPenalty =
    sentences.length >= 8 && burstinessStd < 8.5
      ? 16
      : sentences.length >= 8 && avgSentenceLen > 38
        ? 10
        : 0;
  const score = Math.min(100, Math.round(perK * 14 + rhythmPenalty));

  const level: AiFlavorReport['level'] =
    score <= 15 ? 'clean' : score <= 35 ? 'mild' : score <= 62 ? 'moderate' : 'heavy';
  const levelLabel =
    level === 'clean'
      ? '真人感佳'
      : level === 'mild'
        ? '轻度 AI 味'
        : level === 'moderate'
          ? '中度 AI 味'
          : 'AI 味偏重';

  const rhythmNote =
    sentences.length < 6
      ? '句子数较少'
      : burstinessStd < 8.5
        ? `均句长 ${Math.round(avgSentenceLen)} 字，句长偏均匀（建议增加短句断句）`
        : avgSentenceLen > 38
          ? `均句长 ${Math.round(avgSentenceLen)} 字，长句偏多（可拆短增强节奏）`
          : `均句长 ${Math.round(avgSentenceLen)} 字，长短句交替自然`;

  return {
    score,
    level,
    levelLabel,
    totalHits,
    hits,
    avgSentenceLen: Math.round(avgSentenceLen),
    burstinessStd: Math.round(burstinessStd * 10) / 10,
    rhythmNote,
  };
}

/**
 * Automatically extract 2 vivid, high-signal Few-Shot style samples (1 dialogue-rich, 1 narrative)
 * from the project's reference novel or earliest human-written chapters.
 */
export function extractStyleSamplesFromProject(project: ProjectData): string[] {
  const sourcePool: string[] = [];

  // Prefer original fed reference text first (authentic author DNA!)
  for (const ref of project.references) {
    if (ref.content.trim().length >= 500) {
      sourcePool.push(ref.content);
    }
  }
  if (sourcePool.length === 0) {
    for (const ch of project.chapters.slice(0, 6)) {
      if (ch.content.trim().length >= 500) {
        sourcePool.push(ch.content);
      }
    }
  }

  const combined = sourcePool.join('\n\n').replace(/\r\n/g, '\n');
  if (combined.length < 400) return [];

  // Split into clean paragraphs and build candidate windows of ~280–420 chars
  const paras = combined
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(
      (p) =>
        p.length >= 18 &&
        !/^={3,}$|^-{3,}$|^第\s*[0-9一二两三四五六七八九十百千万]+\s*[章回节]/.test(p)
    );

  if (paras.length < 4) return [];

  // Sample windows across the early/middle portion (never the very last ending!)
  const candidates: Array<{ text: string; dialogueScore: number; narrativeScore: number }> = [];
  const step = Math.max(1, Math.floor(paras.length / 26));
  const limitIdx = Math.max(4, Math.floor(paras.length * 0.8));

  for (let i = 1; i < limitIdx; i += step) {
    let chunk = '';
    for (let j = i; j < Math.min(paras.length, i + 6); j++) {
      const next = chunk ? `${chunk}\n${paras[j]}` : paras[j];
      if (next.length > 420 && chunk.length >= 220) break;
      chunk = next;
    }
    if (chunk.length < 180 || chunk.length > 460) continue;

    const quoteCount = (chunk.match(/[“”"]/g) ?? []).length;
    const shortPunct = (chunk.match(/[，。！？]/g) ?? []).length;
    candidates.push({
      text: chunk,
      dialogueScore: quoteCount * 3 + shortPunct * 0.2,
      narrativeScore: quoteCount <= 2 ? shortPunct * 1.2 + chunk.length * 0.02 : 0,
    });
  }

  if (candidates.length === 0) return [];

  const bestDialogue = [...candidates].sort((a, b) => b.dialogueScore - a.dialogueScore)[0];
  const bestNarrative = [...candidates]
    .filter((c) => c.text !== bestDialogue.text)
    .sort((a, b) => b.narrativeScore - a.narrativeScore)[0];

  return [bestDialogue?.text, bestNarrative?.text].filter((s): s is string => Boolean(s));
}

export function buildAntiAiPromptBlock(
  project: ProjectData,
  config: StyleGuardConfig
): string {
  if (!config.enabled) return '';

  const core: CoreWritingRules = {
    ...DEFAULT_CORE_WRITING_RULES,
    ...(config.coreRules ?? {}),
  };

  const activeRules: string[] = [];
  if (config.strength === 'light') {
    activeRules.push('拒绝公文腔与翻译腔，减少生硬过渡词。');
    if (core.showDontTell) {
      activeRules.push('尽量用具体动作和对话展现情绪，少用空洞形容词概括。');
    }
    if (core.noMoralEnding) {
      activeRules.push('避免段尾和章尾强行升华或说教式总结。');
    }
    if (core.noForcedHook && project.kind !== 'article') {
      activeRules.push('章节结尾按情节自然落笔，无需每章强行制造刻意悬念或章尾钩子。');
    }
  } else if (config.strength === 'standard') {
    if (core.showDontTell) {
      activeRules.push(
        '【Show Don\'t Tell 铁律】严禁直接给情绪贴标签（如“他感到愤怒/悲伤/复杂”），必须拆解成微动作、视线移动、呼吸停顿、物件细节或冷场来侧面呈现。'
      );
    }
    if (core.rhythmVariation) {
      activeRules.push(
        '【破除匀速句式（呼吸感）】严禁连续写长度相近的平稳陈述句；紧张或交锋时多用 4~12 字短句断句，舒缓处配错落长句，对话带真实停顿、打断与潜台词。'
      );
    }
    if (core.noMoralEnding) {
      activeRules.push(
        '【严禁 AI 升华收尾】段落与章节结尾绝不能出现“这一刻他明白…/命运的齿轮开始转动”式说教总结，让画面停在动作、眼神或自然落幕上。'
      );
    }
    if (core.noForcedHook && project.kind !== 'article') {
      activeRules.push(
        '【拒绝每章强行下钩子】不要每章结尾都刻意制造悬念钩子或预告下一章（如突然响起神秘脚步声、暗中有人窥视、收到神秘密信等廉价断章套路）；日常或过渡章应顺着情节自然收束落地，只在真正处于核心转折点时才顺势留白。'
      );
    }
  } else {
    if (core.showDontTell) {
      activeRules.push(
        '【极致白描去 AI 味】像实体出版/白金大神那样用名词、硬动词和细节白描推进，删掉一切注水修饰语、情绪标签和全知上帝腔。'
      );
    }
    if (core.rhythmVariation) {
      activeRules.push(
        '【高张力呼吸节奏】强制长短句剧烈交替，连续 3 句以上平稳主谓宾必须打碎重组；对话绝不互相复述已知信息，每人说话贴合身份、年龄与口癖。'
      );
    }
    if (core.noMoralEnding) {
      activeRules.push(
        '【零过渡废话 / 零升华收尾】直接切入动作与对话，严禁“然而/此外/与此同时/值得一提的是”起句，严禁段尾强行点题或感慨人生。'
      );
    }
    if (core.noForcedHook && project.kind !== 'article') {
      activeRules.push(
        '【严禁刻意断章钩子】禁止为了吊胃口而在每章末尾强行塞入突发意外、黑影窥视、预告式悬念句；让每一章按自身情节自然落幕，有戏则收在余韵里，无须硬凑悬念。'
      );
    }
  }

  const parts: string[] = [];
  if (activeRules.length > 0) {
    parts.push(
      `【去 AI 味与真人笔触硬约束】\n${activeRules.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
    );
  }

  const presetMeta = GENRE_STYLE_PRESETS.find(
    (p) => p.id === (config.genrePreset ?? 'general')
  );
  if (presetMeta && presetMeta.id !== 'general' && presetMeta.guidance.trim()) {
    parts.push(
      `【题材语感与防出戏校准 · ${presetMeta.label}】\n${presetMeta.guidance.trim()}`
    );
  }

  const activeBanned = config.bannedPhrases.map((s) => s.trim()).filter(Boolean).slice(0, 50);
  if (activeBanned.length > 0) {
    parts.push(
      `【绝对禁用 AI 高频套话黑名单（以下词句及其近义套话严禁出现）】\n${activeBanned.join('、')}`
    );
  }

  if (config.customRules.trim()) {
    parts.push(`【作者专属文风要求】\n${config.customRules.trim()}`);
  }

  if (config.useFewShotSamples) {
    const samples =
      config.styleSamples.filter((s) => s.trim().length >= 30).length > 0
        ? config.styleSamples.filter((s) => s.trim().length >= 30).slice(0, 2)
        : extractStyleSamplesFromProject(project);

    if (samples.length > 0) {
      const sampleText = samples
        .map((s, idx) => `〈文风样本 ${idx + 1}〉\n${s.trim()}`)
        .join('\n\n');
      parts.push(
        `【Few-Shot 原著文风 DNA 样本（请深度模仿其句式长短节奏、对话口吻与用词习惯，切勿照抄样本里的旧情节）】\n${sampleText}`
      );
    }
  }

  return parts.join('\n\n');
}

export function buildHumanizePolishMessages(
  project: ProjectData,
  draftText: string,
  report: AiFlavorReport,
  config: StyleGuardConfig
): ChatMessage[] {
  const hitSummary =
    report.hits.length > 0
      ? report.hits.map((h) => `「${h.phrase}」(出现${h.count}次)`).join('、')
      : '未命中常见套话，重点优化句式长短节奏、动作白描与对话人味';

  const styleBlock = buildAntiAiPromptBlock(project, {
    ...config,
    enabled: true,
    strength: config.strength === 'light' ? 'standard' : config.strength,
  });

  return [
    {
      role: 'system',
      content:
        '你是中文网文白金级主笔与文字精修编辑。你的唯一任务是把一段带有“AI味”的小说初稿进行无痕“真人化精修”。\n核心原则：\n1. 绝对保留原有全部剧情事件、人物设定、伏笔信息、对话核心意思与篇幅长度（字数保持在原文的 90%~110%，绝不可偷工减料缩水！）。\n2. 彻底清除下方检测出的所有高频 AI 套话与黑名单词，把抽象情绪描写改写成具象动作、神态与环境白描。\n3. 重塑句式呼吸感：打碎均长陈述句，增强短句节奏与对话潜台词，删掉任何强行升华的段尾总结。\n4. 直接输出精修后的完整正文，不要输出任何修改说明或前后对比。',
    },
    {
      role: 'user',
      content: `${styleBlock}\n\n【本次体检发现的 AI 味问题（务必彻底消除）】\n- 命中套话：${hitSummary}\n- 节奏诊断：${report.rhythmNote}\n\n【待去 AI 味精修的初稿正文】\n${draftText.trim()}\n\n请直接输出去 AI 味精修后的完整正文：`,
    },
  ];
}

const DESLOP_SEVERITY_LABEL: Record<string, string> = {
  blocking: '硬阻断',
  review_required: '需复核',
  advisory: '建议',
};

/**
 * 闭环去 AI 味精修（第 N 轮）：把 oh-story 风格检测器给出的分级诊断
 * 连同去 AI 味约束、Few-Shot 文风样本一起交给模型做定向改稿。
 */
export function buildDeslopPolishMessages(
  project: ProjectData,
  draftText: string,
  report: DeslopReport,
  config: StyleGuardConfig,
  round: number
): ChatMessage[] {
  const styleBlock = buildAntiAiPromptBlock(project, {
    ...config,
    enabled: true,
    strength: config.strength === 'light' ? 'standard' : config.strength,
  });

  const formatFinding = (f: DeslopReport['findings'][number]): string => {
    const sev = DESLOP_SEVERITY_LABEL[f.severity] ?? f.severity;
    const snippet = f.excerpt ? `（片段：${f.excerpt}）` : '';
    return `- [${sev}] 第${f.line}行第${f.column}列 ${f.type}：${f.message}${snippet}`;
  };

  const ordered = [...report.findings].sort((a, b) => {
    const weight: Record<string, number> = { blocking: 0, review_required: 1, advisory: 2 };
    return (weight[a.severity] ?? 9) - (weight[b.severity] ?? 9);
  });
  const issueLines = ordered.slice(0, 60).map(formatFinding);
  if (report.findings.length > 60) {
    issueLines.push(`- 另有 ${report.findings.length - 60} 条同类提示未逐条列出，请按对应规则一并处理。`);
  }

  const c = report.counts;
  const roundNote =
    round > 1
      ? `这是第 ${round} 轮定向精修：上一轮改稿后仍剩 硬阻断 ${c.blocking}、需复核 ${c.review_required}、建议 ${c.advisory}。本轮只改写仍命中的问题句，不要整篇重写，不要把已经自然的口语改回书面腔，也不得引入新套话。`
      : '';

  const system = [
    '你是中文网文白金级主笔与文字精修编辑，任务是做「去 AI 味」的定向精修（不是整篇重写）。',
    '铁律：',
    '1. 绝对保留原文全部剧情事件、人物与角色名、设定、伏笔、对话核心意思、信息揭露顺序与篇幅长度（字数保持原文的 90%~110%）。',
    '2. 硬阻断项（blocking，如复读、截断、占位拒绝语、Markdown 粗体、工程词泄漏）必须彻底清除或改写；需复核项（review_required，如不是…而是…、否定排比、音量反差、平静比喻、预告式收尾、破折号过密）必须优先自然改写；建议项（advisory）按语境取舍，确实承担叙事功能的可保留，不要机械删词。',
    '3. 改法要落到具体动作、台词、物件后果或人物当下判断上；不要用更多微动作、空镜摆设、生僻辞藻替换套话，不要把竖屏短段强行合成长句，也不要删掉区分事物与承接前后的必要修饰。',
    '4. 不添加任何修改说明、标题、前后对照或道歉声明。',
    '5. 直接输出精修后的完整正文。',
  ].join('\n');

  const user = [
    styleBlock,
    `【去味检测结果（第 ${round} 轮）】\n检测模式：${report.mode === 'short' ? '短篇' : '长篇'}｜硬阻断 ${c.blocking}｜需复核 ${c.review_required}｜建议 ${c.advisory}｜其中句式 ${c.style}、退化/泄漏 ${c.degeneration}`,
    issueLines.length > 0
      ? issueLines.join('\n')
      : '- 本轮未命中句式/退化规则；仍请按去 AI 味约束检查空泛套话与节奏，做轻微精修。',
    roundNote,
    `【待精修正文】\n${draftText.trim()}\n\n请直接输出精修后的完整正文：`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/**
 * 局部去 AI 味精修（第 N 轮 · 单个命中段落）：只改这一段，前后段落只作为衔接参考。
 * 返回给调用方后按原偏移量拼接回全文，保证未命中段落一字不变。
 */
export function buildDeslopParagraphPolishMessages(
  project: ProjectData,
  task: {
    paragraphIndex: number;
    paragraphText: string;
    beforeContext: string;
    afterContext: string;
    findings: DeslopReport['findings'];
  },
  report: Pick<DeslopReport, 'mode'>,
  config: StyleGuardConfig,
  round: number
): ChatMessage[] {
  const styleBlock = buildAntiAiPromptBlock(project, {
    ...config,
    enabled: true,
    strength: config.strength === 'light' ? 'standard' : config.strength,
  });

  const order: Record<string, number> = { blocking: 0, review_required: 1, advisory: 2 };
  const findings = [...task.findings].sort(
    (a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9)
  );
  const counts = {
    blocking: findings.filter((f) => f.severity === 'blocking').length,
    review_required: findings.filter((f) => f.severity === 'review_required').length,
    advisory: findings.filter((f) => f.severity === 'advisory').length,
  };
  const issueLines = findings.map((f) => {
    const sev = DESLOP_SEVERITY_LABEL[f.severity] ?? f.severity;
    const snippet = f.excerpt ? `（命中片段：${f.excerpt}）` : '';
    return `- [${sev}] ${f.type}：${f.message}${snippet}`;
  });

  const system = [
    '你是中文网文白金级主笔与文字精修编辑，任务是只对【目标段落】做「去 AI 味」的局部精修；其他段落一字不改，你也不需要输出其他段落。',
    '铁律：',
    '1. 只输出改写后的目标段落正文，不要输出上文/下文、标题、段号、说明、前后对照或代码块围栏。',
    '2. 保留目标段落内的全部事实、人物名、动作结果、对话核心意思、信息揭露顺序与伏笔，不新增剧情，不删改设定。',
    '3. 字数控制在目标段落原文的 85%~115%；只修诊断指出的问题句与明显 AI 腔，不要用更多微动作、空镜摆设、生僻辞藻替换套话，不要把正常短段强行合并，也不要把已经自然的口语改回书面腔。',
    '4. 硬阻断项（blocking）必须清除；需复核项（review_required，如不是…而是…、否定排比、音量反差、平静比喻、预告式收尾、破折号过密）优先自然改写；建议项（advisory）按语境取舍，确实承担叙事功能的可保留。',
    '5. 如果本段确实没有需要改的地方，原样输出本段即可。',
  ].join('\n');

  const user = [
    styleBlock,
    `【去味检测结果（第 ${round} 轮 · 目标：第 ${task.paragraphIndex} 段）】\n检测模式：${report.mode === 'short' ? '短篇' : '长篇'}｜本段命中 硬阻断 ${counts.blocking} · 需复核 ${counts.review_required} · 建议 ${counts.advisory}`,
    issueLines.join('\n'),
    task.beforeContext
      ? `【上文（仅作承接参考，绝对不要改写，也不要输出）】\n${task.beforeContext}`
      : '',
    `【目标段落（只改写并只输出这一段）】\n${task.paragraphText}`,
    task.afterContext
      ? `【下文（仅作衔接参考，绝对不要改写，也不要输出）】\n${task.afterContext}`
      : '',
    '请只输出改写后的目标段落正文：',
  ]
    .filter(Boolean)
    .join('\n\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function buildBlacklistUpdateMessages(
  project: ProjectData,
  existingPhrases: string[]
): ChatMessage[] {
  const genreHint = [
    project.title,
    project.description,
    project.storyBrief?.overview?.slice(0, 220) ?? '',
  ]
    .filter(Boolean)
    .join(' / ');

  return [
    {
      role: 'system',
      content:
        '你是资深中文网文编辑与大模型写作风格研究员。请结合当前最新中文大模型（如 DeepSeek、Qwen、Claude 等）写小说时最容易暴露“AI味”的高频陈词滥调，并针对用户作品的题材风格，补充 18~25 个尚未在已有黑名单中的高频 AI 套话/烂梗短语（每条 2~10 字，精准实用，不要泛泛的常用单字）。\n必须严格输出合法 JSON 数组或对象（不要多余解释）：\n{\n  "phrases": ["新套话1", "新套话2", "新套话3"]\n}',
    },
    {
      role: 'user',
      content: `【当前作品题材背景】${genreHint || '中文长篇网文'}\n【已有黑名单词（请勿重复）】\n${existingPhrases.join('、')}\n\n请补充 18~25 个最新、最容易暴露 AI 味的中文网文高频套话短语（JSON）：`,
    },
  ];
}

export function parseBlacklistUpdateOutput(raw: string): string[] {
  const clean = raw.trim();
  if (!clean) return [];

  const normalize = (arr: unknown[]): string[] =>
    Array.from(
      new Set(
        arr
          .map((x) => String(x ?? '').replace(/^[「『"']|[」』"']$/g, '').trim())
          .filter((s) => s.length >= 2 && s.length <= 16)
      )
    );

  const fenced = clean.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : clean).trim();

  try {
    const parsed = JSON.parse(candidate);
    if (Array.isArray(parsed)) return normalize(parsed);
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const list = obj.phrases ?? obj.words ?? obj.blacklist ?? obj.items ?? Object.values(obj).find(Array.isArray);
      if (Array.isArray(list)) return normalize(list);
    }
  } catch {
    const s = candidate.indexOf('[');
    const e = candidate.lastIndexOf(']');
    if (s !== -1 && e > s) {
      try {
        const parsed = JSON.parse(candidate.slice(s, e + 1));
        if (Array.isArray(parsed)) return normalize(parsed);
      } catch {
        // fallback below
      }
    }
  }

  // Fallback: split by Chinese/English commas or newlines
  return normalize(
    candidate
      .replace(/```[\s\S]*?```/g, '')
      .split(/[\n,，、；;]+/)
      .map((line) => line.replace(/^\s*(?:\d+[.、)\]]|[-*•])\s*/, '').trim())
  ).slice(0, 30);
}

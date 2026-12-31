import type { ChatMessage } from '../types/ai';
import type {
  CoreWritingRules,
  ProjectData,
  StyleGuardConfig,
} from '../types/models';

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

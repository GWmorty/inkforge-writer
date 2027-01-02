import { createBookCreationPromptPresets } from '../prompts/bookCreationPrompts';

export type WritingActionKind = 'continue' | 'expand' | 'rewrite' | 'outline' | 'custom';
export type PromptPresetGroup =
  | 'research'
  | 'wizard'
  | 'writing'
  | 'polish'
  | 'chapter_write'
  | 'review';

export interface PromptPreset {
  id: string;
  name: string;
  action: WritingActionKind;
  group?: PromptPresetGroup;
  advancedSystem?: boolean;
  description: string;
  systemPrompt: string;
  userPromptTemplate: string;
  temperature?: number;
  builtIn?: boolean;
  updatedAt: string;
}

export const PROMPT_GROUP_LABELS: Record<PromptPresetGroup, string> = {
  research: '拆书与研读',
  wizard: '开书与总纲',
  writing: '正文续写与扩写',
  polish: '润色与划词改写',
  chapter_write: '正文续写与扩写',
  review: '底层系统核对',
};

export const WRITING_ACTION_LABELS: Record<WritingActionKind, string> = {
  continue: '正文续写',
  expand: '细纲扩写',
  rewrite: '划词改写',
  outline: '细纲构思',
  custom: '自由指令',
};

export const PROMPT_TEMPLATE_VARS = [
  { key: '{{project_title}}', desc: '作品名' },
  { key: '{{chapter_title}}', desc: '当前章标题' },
  { key: '{{chapter_notes}}', desc: '本章细纲/备注' },
  { key: '{{preceding_text}}', desc: '前文内容' },
  { key: '{{selected_text}}', desc: '划选原文' },
  { key: '{{reference_context}}', desc: '参考原文/同人语料' },
  { key: '{{lore_context}}', desc: '设定集/前文记忆' },
  { key: '{{instruction}}', desc: '本次写作指令' },
  { key: '{{target_words}}', desc: '目标字数' },
] as const;

export function createDefaultPromptPresets(): PromptPreset[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'preset-research-general',
      name: '通用爆款拆书与研读视角',
      action: 'custom',
      group: 'research',
      description: '聚焦开篇钩子、爽点节奏、冲突升级、市场差异化与可复用写作技法。',
      systemPrompt:
        '【拆书与研读侧重 · 商业节奏视角】请重点拆解：1）前 500 字与黄金三章的卖点兑现效率；2）核心矛盾、阻力升级与回报频率；3）差异化设定与同质化风险；4）可迁移到原创开书的抽象结构与适用边界。避免空泛夸赞。',
      userPromptTemplate: '{{instruction}}',
      temperature: 0.45,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: 'preset-research-style',
      name: '文风、情绪与人物张力拆解视角',
      action: 'custom',
      group: 'research',
      description: '聚焦叙事视角、对话潜台词、感官细节密度、情感推进节奏与人物反差。',
      systemPrompt:
        '【拆书与研读侧重 · 文风与人物张力视角】请重点提炼：1）叙事距离、句式长短与留白节奏；2）人物动机、性格反差与对话潜台词设计；3）感官细节密度与情绪升温/降温曲线；4）可迁移到正文续写与润色的文风法则。',
      userPromptTemplate: '{{instruction}}',
      temperature: 0.45,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: 'preset-outline-commercial',
      name: '商业长篇节奏总纲（默认）',
      action: 'outline',
      group: 'wizard',
      description: '重开局卖点、分卷递进、阶段边界与冲突升级，适合连载向长篇规划。',
      systemPrompt:
        '【策划与大纲偏好 · 商业连载节奏】规划总纲、分卷阶段与后续章纲时，注重核心卖点清晰、目标与阻力成对出现、阶段推进有实质状态变化；每章避免重复同类冲突，章末可按节奏自然收束或在转折处留白，不必强行每章制造刻意悬念。',
      userPromptTemplate: '{{instruction}}',
      temperature: 0.65,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: 'preset-outline-character',
      name: '人物驱动与细腻氛围总纲',
      action: 'outline',
      group: 'wizard',
      description: '重人物独立动机、关系张力、生活质感与暗线铺垫，拒绝机械打脸升级。',
      systemPrompt:
        '【策划与大纲偏好 · 人物与氛围驱动】规划总纲与章纲时，优先围绕人物独立动机、关系拉扯、处境变化与暗线伏笔推进；禁止机械套用系统升级、路人震惊、无脑打脸或刻意断章套路，注重日常质感与情绪余韵。',
      userPromptTemplate: '{{instruction}}',
      temperature: 0.68,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: 'preset-novel-continue',
      name: '网文沉浸续写（去 AI 味）',
      action: 'continue',
      group: 'writing',
      description: '顺接前文节奏、视角与人物语气，注重动作细节和对话张力。',
      systemPrompt:
        '你是一名经验丰富的中文网文职业作者。请严格延续前文的叙事视角、人物语气、节奏和氛围进行自然续写。\n写作要求：\n1. 多用具体动作、神态、环境细节与潜台词推进剧情，少用空泛总结和心理说教。\n2. 避免高频 AI 套话（如“空气仿佛凝固”“嘴角勾起一抹弧度”“眼中闪过一丝复杂”“一股莫名的情绪涌上心头”）。\n3. 章节结尾视剧情节奏自然收束（可以平稳落地、情绪留白或事件告一段落），不必每章末尾都刻意制造悬念钩子或预告下一章。\n4. 直接输出可无缝拼接的正文，不要输出开场白、解释或小标题。',
      userPromptTemplate:
        '【作品】{{project_title}} · {{chapter_title}}\n{{lore_context}}\n{{reference_context}}\n【本章细纲/备注】\n{{chapter_notes}}\n\n【前文内容】\n{{preceding_text}}\n\n【续写要求】\n{{instruction}}\n目标字数：约 {{target_words}} 字。请直接从前文末尾自然接写：',
      temperature: 0.88,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: 'preset-fanfic-continue',
      name: '同人 / 原著仿写续写',
      action: 'continue',
      group: 'writing',
      description: '高保真贴合投喂参考原文的文风、角色口癖与叙事质感。',
      systemPrompt:
        '你是一名擅长原著续写与同人创作的中文小说作者。你必须仔细对照【参考原文/设定】中的行文节奏、句式长短、用词偏好和角色说话习惯，做到人物不 OOC、文风自然衔接；章节结尾随情节自然收束，不要为了吊胃口而每章强行塞入刻意悬念或钩子。\n直接输出续写正文，不要附带任何元说明或评价。',
      userPromptTemplate:
        '【作品】{{project_title}} · {{chapter_title}}\n{{lore_context}}\n{{reference_context}}\n【当前章已有前文】\n{{preceding_text}}\n\n【本次续写/同人剧情指令】\n{{instruction}}\n目标字数：约 {{target_words}} 字。请紧贴原著质感直接续写正文：',
      temperature: 0.85,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: 'preset-expand-outline',
      name: '细纲扩写为完整正文',
      action: 'expand',
      group: 'writing',
      description: '把本章细纲和剧情要点展开成有镜头感、有情绪递进的正文。',
      systemPrompt:
        '你是一名擅长节奏把控的中文小说作者。请根据作者给出的本章细纲与前文铺垫，将剧情自然展开为完整正文，注意起承转合、场景过渡与情绪递进。直接输出正文，不附加说明。',
      userPromptTemplate:
        '【作品】{{project_title}} · {{chapter_title}}\n{{lore_context}}\n{{reference_context}}\n【前文衔接参考】\n{{preceding_text}}\n\n【本章细纲】\n{{chapter_notes}}\n\n【补充指令】\n{{instruction}}\n请扩写为约 {{target_words}} 字的完整中文正文：',
      temperature: 0.85,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: 'preset-rewrite-polish',
      name: '划词润色（去翻译腔 / 提画面感）',
      action: 'rewrite',
      group: 'polish',
      description: '保留原意与剧情信息，优化动词精准度、中文语感与镜头表现力。',
      systemPrompt:
        '你是一名资深中文文学编辑。请对用户选中的段落进行润色改写：保留所有关键剧情事实和人物关系，删去冗余修饰与翻译腔，让动词更精准、节奏更干脆、画面更鲜活。只输出改写后的文本，不要解释修改原因。',
      userPromptTemplate:
        '【上下文参考】\n{{preceding_text}}\n\n【需要改写的原文片段】\n{{selected_text}}\n\n【改写要求】\n{{instruction}}\n请直接输出改写后的段落：',
      temperature: 0.72,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: 'preset-rewrite-expand',
      name: '划词扩写（补足细节与张力）',
      action: 'rewrite',
      group: 'polish',
      description: '将略写的片段扩充出神态动作、环境氛围与冲突张力。',
      systemPrompt:
        '你是一名擅长细节描写的中文小说作者。请将用户选中的简略片段自然扩写，补足感官细节、动作反应与情绪张力，但不要擅自改变既定剧情走向。只输出扩写后的正文片段。',
      userPromptTemplate:
        '【上下文参考】\n{{preceding_text}}\n\n【需要扩写的原文片段】\n{{selected_text}}\n\n【扩写方向】\n{{instruction}}\n目标字数：约 {{target_words}} 字。请直接输出扩写后的片段：',
      temperature: 0.85,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: 'preset-chapter-outline',
      name: '章节细纲与冲突构思',
      action: 'outline',
      group: 'wizard',
      description: '结合前文与设定，生成包含冲突节奏与自然收尾的章节细纲。',
      systemPrompt:
        '你是一名资深网文策划编辑。请基于已有剧情与设定，为下一段或下一章设计清晰可落地的章节细纲，包括：1）本节目标与核心推进；2）3~5个关键场景节拍；3）自然收尾方式（事件落地、情绪余韵，或在关键转折处顺势留白，切忌每章硬造刻意钩子）。语言简洁干练。',
      userPromptTemplate:
        '【作品】{{project_title}} · {{chapter_title}}\n{{lore_context}}\n{{reference_context}}\n【前文片段】\n{{preceding_text}}\n\n【作者想法】\n{{instruction}}\n请输出清晰的章节细纲：',
      temperature: 0.78,
      builtIn: true,
      updatedAt: now,
    },
    {
      id: 'preset-article-write',
      name: '通用文章 / 专栏写作',
      action: 'custom',
      group: 'writing',
      description: '适合公众号、深度长文、评论与随笔，逻辑清晰、文风自然克制。',
      systemPrompt:
        '你是一名高水准的中文专栏作家。写作风格清晰克制、有洞察力，段落节奏明快，避免空洞口号和机械排比。直接输出可用正文或结构化内容。',
      userPromptTemplate:
        '【文章标题】{{chapter_title}}\n【文章大纲/备注】\n{{chapter_notes}}\n\n【已有正文】\n{{preceding_text}}\n\n【写作要求】\n{{instruction}}\n目标字数：约 {{target_words}} 字。',
      temperature: 0.75,
      builtIn: true,
      updatedAt: now,
    },
    ...createBookCreationPromptPresets(),
  ];
}

export function mergeMissingBuiltInPrompts(existing: PromptPreset[]): PromptPreset[] {
  const defaults = createDefaultPromptPresets();
  const defaultsById = new Map(defaults.map((d) => [d.id, d]));
  const byId = new Map(existing.map((p) => [p.id, p]));
  const normalizedExisting = existing.map((p) => {
    const def = defaultsById.get(p.id);
    if (!def) {
      return {
        ...p,
        group: p.group ?? 'writing',
      };
    }
    return {
      ...p,
      // 同步内置模板的流程分类与底层隐藏标记，保留用户改过的提示词正文、名称与温度
      group: def.group ?? p.group ?? 'writing',
      advancedSystem: def.advancedSystem,
    };
  });
  const missing = defaults.filter((d) => !byId.has(d.id));
  return [...normalizedExisting, ...missing];
}

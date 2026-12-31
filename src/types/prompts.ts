import { createBookCreationPromptPresets } from '../prompts/bookCreationPrompts';

export type WritingActionKind = 'continue' | 'expand' | 'rewrite' | 'outline' | 'custom';
export type PromptPresetGroup = 'writing' | 'wizard' | 'chapter_write' | 'review';

export interface PromptPreset {
  id: string;
  name: string;
  action: WritingActionKind;
  group?: PromptPresetGroup;
  description: string;
  systemPrompt: string;
  userPromptTemplate: string;
  temperature?: number;
  builtIn?: boolean;
  updatedAt: string;
}

export const PROMPT_GROUP_LABELS: Record<PromptPresetGroup, string> = {
  writing: '日常写作',
  wizard: '从零开书',
  chapter_write: '章纲与正文',
  review: '状态与核对',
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
      id: 'preset-novel-continue',
      name: '网文沉浸续写（去 AI 味）',
      action: 'continue',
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
  const byId = new Map(existing.map((p) => [p.id, p]));
  const normalizedExisting = existing.map((p) => {
    const def = defaults.find((d) => d.id === p.id);
    return {
      ...p,
      group: p.group ?? def?.group ?? 'writing',
    };
  });
  const missing = defaults.filter((d) => !byId.has(d.id));
  return [...normalizedExisting, ...missing];
}

export type ProviderPresetId =
  | 'deepseek'
  | 'siliconflow'
  | 'qwen'
  | 'moonshot'
  | 'zhipu'
  | 'openrouter'
  | 'ollama'
  | 'lmstudio'
  | 'custom';

export interface ProviderPreset {
  id: ProviderPresetId;
  label: string;
  badge: string;
  baseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  requiresApiKey: boolean;
  description: string;
}

export interface ModelProfile {
  id: string;
  name: string;
  provider: ProviderPresetId;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  topP: number;
  maxTokens: number;
  extraHeaders?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export type TaskRole =
  | 'writing'
  | 'planning'
  | 'research_golden'
  | 'research_deep'
  | 'extract'
  | 'polish'
  | 'deslop'
  | 'quick_play';

export const TASK_ROLE_LABELS: Record<TaskRole, string> = {
  writing: '日常正文写作',
  planning: '剧情构思',
  research_golden: '黄金三章拆解',
  research_deep: '深度拆书与榜单分析',
  extract: '人物与设定提取',
  polish: '文风润色',
  deslop: '去 AI 味',
  quick_play: '耍一本',
};

export interface AiSettings {
  profiles: ModelProfile[];
  activeProfileId: string | null;
  analysisProfileId: string | null;
  taskProfiles?: Partial<Record<TaskRole, string | null>>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamRequestInput {
  requestId: string;
  profileId?: string;
  profileSnapshotId?: string;
  messages: ChatMessage[];
  temperature?: number;
  topP?: number;
  maxTokens?: number;
}

export interface ProfileSnapshotResult {
  snapshotId: string;
  profileName: string;
  model: string;
}

export interface StreamChunkEvent {
  requestId: string;
  contentDelta: string;
  reasoningDelta: string;
}

export interface StreamDoneEvent {
  requestId: string;
  content: string;
  reasoning: string;
  aborted: boolean;
  finishReason?: string;
}

export interface StreamErrorEvent {
  requestId: string;
  error: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  reply?: string;
  error?: string;
}

export interface FetchModelsResult {
  ok: boolean;
  models: string[];
  error?: string;
}

export interface FreeModeState {
  enabled: boolean;
  stored: boolean;
  envDisabled: boolean;
  file: string | null;
}

export type DeslopMode = 'auto' | 'long' | 'short';
export type DeslopSeverity = 'blocking' | 'review_required' | 'advisory';

export interface DeslopFinding {
  source: 'style' | 'degeneration';
  line: number;
  column: number;
  type: string;
  severity: DeslopSeverity;
  review: 'mechanical' | 'semantic';
  message: string;
  excerpt: string;
  paragraphIndex: number;
  paragraphStart: number;
  paragraphEnd: number;
  paragraphText: string;
}

export interface DeslopReport {
  mode: 'long' | 'short';
  findings: DeslopFinding[];
  styleFindings: DeslopFinding[];
  degenerationFindings: DeslopFinding[];
  counts: {
    total: number;
    blocking: number;
    review_required: number;
    advisory: number;
    style: number;
    degeneration: number;
  };
}

export interface DeslopCheckInput {
  text: string;
  mode?: DeslopMode;
  whitelist?: string[];
}

export interface DeslopNormalizeInput {
  text: string;
  whitelist?: string[];
}

export interface DeslopNormalizeResult {
  output: string;
  findings: Array<{ line: number; column: number; type: string; message: string }>;
  changed: boolean;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek 官方',
    badge: '中文高性价比',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    requiresApiKey: true,
    description: '中文网文与长篇逻辑表现极佳，价格亲民，支持 V3 写作与 R1 推理。',
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    badge: '国内聚合',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    suggestedModels: [
      'deepseek-ai/DeepSeek-V3',
      'deepseek-ai/DeepSeek-R1',
      'Qwen/Qwen2.5-72B-Instruct',
    ],
    requiresApiKey: true,
    description: '国内高速免代理，汇聚 DeepSeek、Qwen 等多款开源中文大模型。',
  },
  {
    id: 'qwen',
    label: '通义千问 (阿里云)',
    badge: '中文长文',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    suggestedModels: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen-long'],
    requiresApiKey: true,
    description: '阿里云百炼 OpenAI 兼容接口，长文本支持优秀。',
  },
  {
    id: 'moonshot',
    label: 'Kimi (Moonshot)',
    badge: '超长上下文',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-32k',
    suggestedModels: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'],
    requiresApiKey: true,
    description: '擅长超长原著文本理解与中文润色。',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    badge: '国内直连',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-plus',
    suggestedModels: ['glm-4-plus', 'glm-4-air', 'glm-4-flash'],
    requiresApiKey: true,
    description: '支持极低成本的 flash 模型与高质量中文创作模型。',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    badge: '全球多模型自由切',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-chat',
    suggestedModels: [
      'deepseek/deepseek-chat',
      'anthropic/claude-3.7-sonnet',
      'google/gemini-2.5-pro-preview',
      'mistralai/mistral-large',
    ],
    requiresApiKey: true,
    description: '一个 Key 自由切换全球数百款云端与开源故事模型，创作自由度高。',
  },
  {
    id: 'ollama',
    label: '本地 Ollama',
    badge: '纯本地无审核',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:14b',
    suggestedModels: ['qwen2.5:14b', 'deepseek-r1:14b', 'llama3.1:8b'],
    requiresApiKey: false,
    description: '直接调用本机运行的开源模型，数据完全不出本机、零云端限制。',
  },
  {
    id: 'lmstudio',
    label: '本地 LM Studio',
    badge: '纯本地无审核',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    suggestedModels: ['local-model'],
    requiresApiKey: false,
    description: '接入本机 LM Studio 或 KoboldCpp 的 OpenAI 兼容服务。',
  },
  {
    id: 'custom',
    label: '自定义 OpenAI 兼容接口',
    badge: '任意中转 / One API',
    baseUrl: 'https://api.example.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: [],
    requiresApiKey: true,
    description: '支持任意自建网关（One API / New API）或第三方中转站。',
  },
];

export function getProviderPreset(id: ProviderPresetId): ProviderPreset {
  return PROVIDER_PRESETS.find((p) => p.id === id) ?? PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1];
}

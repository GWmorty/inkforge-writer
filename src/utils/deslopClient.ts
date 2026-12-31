import type { DeslopReport } from '../types/ai';
import type { ProjectData, StyleGuardConfig } from '../types/models';

export type DeslopLevel = 'clean' | 'mild' | 'moderate' | 'heavy';

export function resolveDeslopMode(
  project: ProjectData,
  config: StyleGuardConfig
): 'long' | 'short' {
  const mode = config.deslopMode ?? 'auto';
  if (mode === 'long' || mode === 'short') return mode;
  // 自动：文章/短篇项目按短篇阈值，网文/同人按长篇单章阈值
  return project.kind === 'article' ? 'short' : 'long';
}

export async function checkDeslopText(
  text: string,
  project: ProjectData,
  config: StyleGuardConfig
): Promise<DeslopReport | null> {
  const normalized = text.replace(/\r\n/g, '\n');
  if (!normalized.trim() || !window.inkforge?.deslopCheck) return null;
  return window.inkforge.deslopCheck({
    text: normalized,
    mode: resolveDeslopMode(project, config),
    whitelist: config.whitelist ?? [],
  });
}

export async function normalizeDeslopText(
  text: string,
  config: StyleGuardConfig
): Promise<{ output: string; changed: boolean } | null> {
  const normalized = text.replace(/\r\n/g, '\n');
  if (!normalized.trim() || !window.inkforge?.deslopNormalize) return null;
  const res = await window.inkforge.deslopNormalize({
    text: normalized,
    whitelist: config.whitelist ?? [],
  });
  return { output: res.output, changed: res.changed };
}

export function deslopLevelFromReport(report: DeslopReport | null): {
  level: DeslopLevel;
  label: string;
} {
  if (!report || report.counts.total === 0) return { level: 'clean', label: '真人感佳' };
  const { blocking, review_required, advisory } = report.counts;
  if (blocking > 0 || review_required >= 3) return { level: 'heavy', label: 'AI 味偏重' };
  if (review_required > 0) return { level: 'moderate', label: '中度 AI 味' };
  if (advisory >= 3) return { level: 'mild', label: '轻度 AI 味' };
  return { level: 'clean', label: '基本自然' };
}

export function deslopSeverityLabel(severity: string): string {
  if (severity === 'blocking') return '硬阻断';
  if (severity === 'review_required') return '需复核';
  return '建议';
}

const RULE_LABELS: Record<string, string> = {
  'not-is-comparison': '不是…而是…',
  'reverse-not-is': '是…不是…反序',
  'negation-parade': '否定排比',
  'voice-contrast': '音量反差腔',
  'calm-simile': '平静比喻腔',
  'trailer-ending': '预告式收尾',
  'trailer-summary': '章尾总结体',
  'em-dash': '旁白破折号过密',
  'ellipsis-density-tic': '省略号过密',
  'exclamation-density-tic': '感叹号过密',
  'long-paragraph': '长段落',
  'period-stutter': '碎句号',
  'staccato-paragraph-tic': '极碎电报段',
  'micro-action-tic': '微动作复读',
  'negation-pair-tic': '否定对偶',
  'cliche-density-tic': '套词密度过高',
  'stock-reaction-tic': '套式反应细节',
  'action-list-tic': '动作清单',
  'abstract-summary-tic': '抽象总结复读',
  'metaphor-density-tic': '比喻密度过高',
  'reasoning-chain-tic': '解释链过密',
  'system-notice-formality-tic': '系统公告公文腔',
  'overcompressed-prose-tic': '过度精炼短段',
  'low-connective-density-tic': '低连接密度',
  'idle-prop-decoration-tic': '闲笔道具摆设过密',
  'quote-emphasis-tic': '引号强调滥用',
  'formulaic-parallelism': '工整并列',
  'dramatic-cliche-tic': '戏剧套词刷屏',
  'romance-cliche-tic': '女频油腻套词',
  'short-plastic-reaction-tic': '短篇塑料反应套词',
  'dialectic-hedging-tic': '辩证腔/论文过渡',
  'verbatim-repeat': '复读/打转',
  'near-repeat': '近距复读',
  truncated: '句尾截断',
  'markdown-leak': 'Markdown 残留',
  'placeholder-leak': '占位/拒绝语泄漏',
  'censored-pinyin-leak': '审查拼音替代',
  'author-meta-header': '开篇作者元声明',
  'meta-leak': '工程词泄漏',
};

export function deslopRuleLabel(type: string): string {
  return RULE_LABELS[type] ?? type;
}

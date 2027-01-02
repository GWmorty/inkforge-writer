import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Compass,
  Flag,
  Layers,
  Loader2,
  Plus,
  ScrollText,
  Send,
  Sparkles,
  Square,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import type { AiSettings } from '../../types/ai';
import {
  CHARACTER_ROLE_LABELS,
  PERSPECTIVE_LABELS,
  PLATFORM_LABELS,
  RELATION_TYPE_LABELS,
  STORY_FACT_KIND_LABELS,
  STORYLINE_STATUS_LABELS,
  STORYLINE_TYPE_LABELS,
  WORLD_CARD_CATEGORY_LABELS,
  type BibleCharacterRelation,
  type BibleRelationType,
  type BookBible,
  type BookProfile,
  type CharacterCard,
  type CharacterRole,
  type CoreSystem,
  type NarrativePerspective,
  type StoryFact,
  type StoryFactKind,
  type Storyline,
  type StorylineStatus,
  type StorylineType,
  type TargetPlatform,
  type VolumePlan,
  type VolumeStage,
  type WorldCard,
  type WorldCardCategory,
} from '../../types/bookCreation';
import type { ProjectData } from '../../types/models';
import type { PromptPreset } from '../../types/prompts';
import {
  BOOK_CREATION_PROMPT_IDS,
  getEffectiveBookCreationPrompt,
  renderPromptTemplate,
} from '../../prompts/bookCreationPrompts';
import { ensureProjectBookBible } from '../../utils/briefBuilder';
import { runStructuredJsonPrompt } from '../../utils/jsonHelper';
import { resolveTaskProfileId } from '../../utils/taskProfiles';
import { AutoResizeTextarea } from '../AutoResizeTextarea';
import { ModalDialog } from '../ModalDialog';

export type StoryBibleTab =
  | 'profile'
  | 'volumes'
  | 'characters'
  | 'world'
  | 'storylines'
  | 'facts';

interface StoryBibleModalProps {
  open: boolean;
  initialTab?: StoryBibleTab;
  project: ProjectData;
  aiSettings: AiSettings;
  presets: PromptPreset[];
  onClose: () => void;
  onSaveBibleAndFacts: (bible: BookBible, facts: StoryFact[]) => void;
  onShowToast?: (msg: string) => void;
}

const TABS: Array<{ id: StoryBibleTab; label: string }> = [
  { id: 'profile', label: '作品档案' },
  { id: 'volumes', label: '分卷与阶段' },
  { id: 'characters', label: '人物与关系' },
  { id: 'world', label: '世界观与体系' },
  { id: 'storylines', label: '故事线' },
  { id: 'facts', label: '状态与伏笔台账' },
];

interface AiBibleFillPayload {
  profile?: Partial<BookProfile>;
  volumes?: VolumePlan[];
  worldCards?: WorldCard[];
  coreSystem?: CoreSystem;
  characters?: CharacterCard[];
  relations?: BibleCharacterRelation[];
  storylines?: Storyline[];
}

function buildProjectEvidenceForBibleFill(project: ProjectData, currentBible: BookBible): string {
  const parts: string[] = [
    `【作品名称】${currentBible.profile.title || project.title}`,
    `【当前简介/说明】${currentBible.profile.intro || project.description || '暂无'}`,
  ];

  if (project.storyBrief) {
    parts.push(
      `【全书简报】\n概览：${project.storyBrief.overview}\n当前路径：${project.storyBrief.currentPath}\n核心矛盾：${project.storyBrief.keyConflicts}`
    );
  }

  if (project.lore.length > 0) {
    parts.push(
      `【已有设定集】\n${project.lore
        .slice(0, 24)
        .map((l) => `- [${l.category}] ${l.name}：${l.description.slice(0, 140)}`)
        .join('\n')}`
    );
  }

  if (project.storyArcs && project.storyArcs.length > 0) {
    parts.push(
      `【前文宏观脉络】\n${project.storyArcs
        .slice(0, 12)
        .map((a) => `- [${a.chapterRange}] ${a.title}：${a.summary.slice(0, 120)}`)
        .join('\n')}`
    );
  }

  if (project.foreshadows.length > 0) {
    parts.push(
      `【已有伏笔】\n${project.foreshadows
        .slice(0, 12)
        .map((f) => `- ${f.title}：${f.detail.slice(0, 100)}`)
        .join('\n')}`
    );
  }

  const nonEmptyChapters = project.chapters.filter((c) => c.content.trim().length > 0);
  if (nonEmptyChapters.length > 0) {
    const sampleChaps =
      nonEmptyChapters.length <= 6
        ? nonEmptyChapters
        : [...nonEmptyChapters.slice(0, 3), ...nonEmptyChapters.slice(-3)];
    parts.push(
      `【已有章节采样（共 ${nonEmptyChapters.length} 章）】\n${sampleChaps
        .map((c) => {
          const clean = c.content.replace(/\s+/g, ' ').trim();
          return `• ${c.title}：${clean.slice(0, 420)}${clean.length > 420 ? '…' : ''}`;
        })
        .join('\n')}`
    );
  } else if (project.references.length > 0) {
    const refSample = project.references[0].content.replace(/\s+/g, ' ').trim().slice(0, 1800);
    parts.push(`【参考原文采样】\n${refSample}`);
  }

  return parts.join('\n\n');
}

export function StoryBibleModal({
  open,
  initialTab = 'profile',
  project,
  aiSettings,
  presets,
  onClose,
  onSaveBibleAndFacts,
  onShowToast,
}: StoryBibleModalProps) {
  const [tab, setTab] = useState<StoryBibleTab>(initialTab);
  const [bible, setBible] = useState<BookBible>(() => ensureProjectBookBible(project));
  const [facts, setFacts] = useState<StoryFact[]>(() => project.storyFacts ?? []);
  const [factFilter, setFactFilter] = useState<'all' | StoryFactKind>('all');
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [adjustText, setAdjustText] = useState('');
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setBible(ensureProjectBookBible(project));
      setFacts(project.storyFacts ?? []);
      setErrorMsg(null);
    }
  }, [open, initialTab, project]);

  const handleStopAi = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusyLabel(null);
  };

  const mergeAiPayload = (
    payload: AiBibleFillPayload,
    scope: 'all' | StoryBibleTab,
    forceReplace: boolean
  ) => {
    setBible((prev) => {
      const next: BookBible = { ...prev, updatedAt: Date.now() };

      if ((scope === 'all' || scope === 'profile') && payload.profile) {
        const p = payload.profile;
        next.profile = {
          ...prev.profile,
          title:
            forceReplace || !prev.profile.title.trim()
              ? String(p.title || prev.profile.title).trim()
              : prev.profile.title,
          intro:
            forceReplace || !prev.profile.intro.trim()
              ? String(p.intro || prev.profile.intro).trim()
              : prev.profile.intro,
          category:
            forceReplace || !prev.profile.category.trim()
              ? String(p.category || prev.profile.category).trim()
              : prev.profile.category,
          perspective:
            p.perspective && ['third_limited', 'first_person', 'third_omniscient'].includes(p.perspective)
              ? p.perspective
              : prev.profile.perspective,
          voice:
            forceReplace || !prev.profile.voice.trim()
              ? String(p.voice || prev.profile.voice).trim()
              : prev.profile.voice,
          storyHook:
            forceReplace || !prev.profile.storyHook.trim()
              ? String(p.storyHook || prev.profile.storyHook).trim()
              : prev.profile.storyHook,
          worldItems:
            Array.isArray(p.worldItems) && p.worldItems.length > 0
              ? forceReplace || prev.profile.worldItems.length === 0
                ? p.worldItems.map((s) => String(s).trim()).filter(Boolean)
                : Array.from(
                    new Set([
                      ...prev.profile.worldItems,
                      ...p.worldItems.map((s) => String(s).trim()).filter(Boolean),
                    ])
                  )
              : prev.profile.worldItems,
          hardRules:
            Array.isArray(p.hardRules) && p.hardRules.length > 0
              ? forceReplace || prev.profile.hardRules.length === 0
                ? p.hardRules.map((s) => String(s).trim()).filter(Boolean)
                : Array.from(
                    new Set([
                      ...prev.profile.hardRules,
                      ...p.hardRules.map((s) => String(s).trim()).filter(Boolean),
                    ])
                  )
              : prev.profile.hardRules,
        };
      }

      if ((scope === 'all' || scope === 'volumes') && Array.isArray(payload.volumes) && payload.volumes.length > 0) {
        const normalizedVols: VolumePlan[] = payload.volumes.map((v, idx) => ({
          id: prev.volumes[idx]?.id || v.id || `vol-${idx + 1}`,
          order: idx,
          title: String(v.title || prev.volumes[idx]?.title || `第${idx + 1}卷`).trim(),
          summary: String(v.summary || '').trim(),
          chapterCount: Number(v.chapterCount) || prev.volumes[idx]?.chapterCount || 30,
          chapterCountMode: v.chapterCountMode === 'fixed' ? 'fixed' : 'dynamic',
          chapterRange: v.chapterRange ?? { min: 24, max: 40 },
          stages: Array.isArray(v.stages)
            ? v.stages.map((st, sIdx) => ({
                id: st.id || `st-${idx + 1}-${sIdx + 1}`,
                title: String(st.title || `阶段${sIdx + 1}`).trim(),
                goal: String(st.goal || '').trim(),
                startState: String(st.startState || '').trim(),
                endState: String(st.endState || '').trim(),
                mustHappen: Array.isArray(st.mustHappen) ? st.mustHappen.map(String) : [],
                forbidden: Array.isArray(st.forbidden) ? st.forbidden.map(String) : [],
                allowedNewElements: Array.isArray(st.allowedNewElements)
                  ? st.allowedNewElements.map(String)
                  : [],
              }))
            : [],
        }));
        if (forceReplace || prev.volumes.every((v) => !v.summary && v.stages.length === 0)) {
          next.volumes = normalizedVols;
        } else {
          next.volumes = prev.volumes.map((oldVol, idx) => {
            const incoming = normalizedVols[idx];
            if (!incoming) return oldVol;
            return {
              ...oldVol,
              summary: oldVol.summary.trim() ? oldVol.summary : incoming.summary,
              stages: oldVol.stages.length > 0 ? oldVol.stages : incoming.stages,
            };
          });
          if (normalizedVols.length > prev.volumes.length) {
            next.volumes = [...next.volumes, ...normalizedVols.slice(prev.volumes.length)];
          }
        }
      }

      if ((scope === 'all' || scope === 'characters') && Array.isArray(payload.characters)) {
        const incomingChars: CharacterCard[] = payload.characters
          .filter((c) => c && String(c.name || '').trim())
          .map((c, idx) => ({
            id: c.id || `p-${Date.now().toString(36)}-${idx}`,
            name: String(c.name).trim(),
            aliases: Array.isArray(c.aliases) ? c.aliases.map(String) : [],
            role: c.role || 'supporting',
            gender: String(c.gender || ''),
            age: String(c.age || ''),
            identity: String(c.identity || ''),
            appearance: String(c.appearance || ''),
            personality: String(c.personality || ''),
            background: String(c.background || ''),
            ability: String(c.ability || ''),
            motivation: String(c.motivation || ''),
            voice: String(c.voice || ''),
            keywords: Array.isArray(c.keywords) ? c.keywords.map(String) : [],
          }));

        if (forceReplace || prev.characters.length === 0) {
          next.characters = incomingChars;
        } else {
          const mergedChars = [...prev.characters];
          for (const inc of incomingChars) {
            const existIdx = mergedChars.findIndex((c) => c.name === inc.name);
            if (existIdx >= 0) {
              const ex = mergedChars[existIdx];
              mergedChars[existIdx] = {
                ...ex,
                identity: ex.identity || inc.identity,
                appearance: ex.appearance || inc.appearance,
                personality: ex.personality || inc.personality,
                background: ex.background || inc.background,
                ability: ex.ability || inc.ability,
                motivation: ex.motivation || inc.motivation,
                voice: ex.voice || inc.voice,
              };
            } else {
              mergedChars.push(inc);
            }
          }
          next.characters = mergedChars;
        }

        if (Array.isArray(payload.relations) && payload.relations.length > 0) {
          const byId = new Map(next.characters.map((c) => [c.id, c.id]));
          const byName = new Map(next.characters.map((c) => [c.name, c.id]));
          const resolveId = (rawId: string) => byId.get(rawId) ?? byName.get(rawId);
          const mappedRels: BibleCharacterRelation[] = payload.relations
            .map((r, idx) => {
              const fromId = resolveId(String(r.fromId || ''));
              const toId = resolveId(String(r.toId || ''));
              if (!fromId || !toId || fromId === toId) return null;
              return {
                id: r.id || `rel-${Date.now().toString(36)}-${idx}`,
                fromId,
                toId,
                relationType: r.relationType || 'other',
                label: String(r.label || '').trim(),
              };
            })
            .filter((x): x is BibleCharacterRelation => Boolean(x));

          if (forceReplace || prev.relations.length === 0) {
            next.relations = mappedRels;
          } else {
            const existKeys = new Set(prev.relations.map((r) => `${r.fromId}->${r.toId}`));
            next.relations = [
              ...prev.relations,
              ...mappedRels.filter((r) => !existKeys.has(`${r.fromId}->${r.toId}`)),
            ];
          }
        }
      }

      if ((scope === 'all' || scope === 'world') && Array.isArray(payload.worldCards)) {
        const incomingWorld: WorldCard[] = payload.worldCards
          .filter((w) => w && String(w.title || '').trim())
          .map((w, idx) => ({
            id: w.id || `w-${Date.now().toString(36)}-${idx}`,
            category: w.category || 'other',
            title: String(w.title).trim(),
            content: String(w.content || '').trim(),
            bullets: Array.isArray(w.bullets) ? w.bullets.map(String) : [],
            tags: Array.isArray(w.tags) ? w.tags.map(String) : [],
          }));
        if (forceReplace || prev.worldCards.length === 0) {
          next.worldCards = incomingWorld;
        } else {
          const existTitles = new Set(prev.worldCards.map((w) => w.title));
          next.worldCards = [
            ...prev.worldCards,
            ...incomingWorld.filter((w) => !existTitles.has(w.title)),
          ];
        }
        if (payload.coreSystem) {
          next.coreSystem = { ...prev.coreSystem, ...payload.coreSystem };
        }
      }

      if ((scope === 'all' || scope === 'storylines') && Array.isArray(payload.storylines)) {
        const incomingLines: Storyline[] = payload.storylines
          .filter((s) => s && String(s.title || '').trim())
          .map((s, idx) => ({
            id: s.id || `sl-${Date.now().toString(36)}-${idx}`,
            title: String(s.title).trim(),
            lineType: s.lineType || 'branch',
            status: s.status || 'active',
            importance: ([1, 2, 3, 4, 5].includes(Number(s.importance))
              ? Number(s.importance)
              : 3) as 1 | 2 | 3 | 4 | 5,
            goal: String(s.goal || '').trim(),
            conflict: String(s.conflict || '').trim(),
            summary: String(s.summary || '').trim(),
            keyEvent: String(s.keyEvent || '').trim(),
          }));
        if (forceReplace || prev.storylines.length === 0) {
          next.storylines = incomingLines;
        } else {
          const existTitles = new Set(prev.storylines.map((s) => s.title));
          next.storylines = [
            ...prev.storylines,
            ...incomingLines.filter((s) => !existTitles.has(s.title)),
          ];
        }
      }

      return next;
    });
  };

  const handleAiFill = async (scope: 'all' | StoryBibleTab, customRequest?: string) => {
    if (scope === 'facts') {
      onShowToast?.('状态台账请回到章节右侧「简报拍子 → 整理本章状态与伏笔」按正文逐章抽取');
      return;
    }

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setErrorMsg(null);

    const scopeLabel =
      scope === 'all'
        ? '全套作品设定'
        : (TABS.find((t) => t.id === scope)?.label ?? '当前页设定');
    setBusyLabel(
      customRequest
        ? `正在按要求定向调整「${scopeLabel}」…`
        : `正在结合本书内容 AI 智能填充「${scopeLabel}」…`
    );

    try {
      const evidence = buildProjectEvidenceForBibleFill(project, bible);
      if (customRequest) {
        const preset = getEffectiveBookCreationPrompt(
          presets,
          BOOK_CREATION_PROMPT_IDS.bibleAdjust
        );
        const userText = renderPromptTemplate(preset.userPromptTemplate, {
          scope: scopeLabel,
          userRequest: `${customRequest}\n\n【本书背景参考】\n${evidence.slice(0, 3500)}`,
          currentBibleJson: JSON.stringify(
            {
              profile: bible.profile,
              volumes: bible.volumes,
              worldCards: bible.worldCards,
              coreSystem: bible.coreSystem,
              characters: bible.characters,
              relations: bible.relations,
              storylines: bible.storylines,
            },
            null,
            2
          ),
        });
        const { data } = await runStructuredJsonPrompt<AiBibleFillPayload>({
          taskLabel: `设定工作台定向调整(${scopeLabel})`,
          profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
          messages: [
            { role: 'system', content: preset.systemPrompt },
            { role: 'user', content: userText },
          ],
          temperature: preset.temperature ?? 0.45,
          maxTokens: 5000,
          signal: ac.signal,
        });
        mergeAiPayload(data, scope, true);
        onShowToast?.(`已按要求更新「${scopeLabel}」，确认无误后点击右下角「保存设定并同步」`);
      } else {
        const schemaByScope: Record<Exclude<StoryBibleTab, 'facts'> | 'all', string> = {
          all: '{"profile":{"intro":"简介","category":"题材","perspective":"third_limited","voice":"叙述口吻一句话","storyHook":"全书核心钩子","worldItems":["世界观要点"],"hardRules":["本书硬规则"]},"volumes":[{"id":"v1","title":"卷名","summary":"卷纲","chapterCount":30,"stages":[{"id":"s1","title":"阶段名","goal":"目标","startState":"起点","endState":"终点","mustHappen":["必发生"],"forbidden":["严禁提前"]}]}],"characters":[{"id":"p1","name":"姓名","role":"protagonist","identity":"身份","personality":"性格","motivation":"核心动机","voice":"说话腔调与一句示范台词","background":"背景与能力"}],"relations":[{"id":"r1","fromId":"p1","toId":"p2","relationType":"friend","label":"关系说明"}],"worldCards":[{"id":"w1","category":"location","title":"标题","content":"说明"}],"storylines":[{"id":"sl1","title":"故事线名","lineType":"main","status":"active","importance":5,"goal":"目标","conflict":"阻力","summary":"概述"}]}',
          profile:
            '{"profile":{"intro":"150-260字简介","category":"题材分类","perspective":"third_limited|first_person|third_omniscient","voice":"叙述口吻一句话","storyHook":"贯穿全书核心钩子","worldItems":["世界观要点1","要点2"],"hardRules":["本书不可违背的硬规则1","规则2"]}}',
          volumes:
            '{"volumes":[{"id":"v1","title":"第一卷名","summary":"卷纲概述","chapterCount":30,"stages":[{"id":"v1s1","title":"阶段名","goal":"阶段目标","startState":"起点状态","endState":"终点状态","mustHappen":["必须发生1"],"forbidden":["本阶段严禁提前发生1"]}]}]}',
          characters:
            '{"characters":[{"id":"p1","name":"姓名","role":"protagonist|supporting|antagonist|extra","identity":"身份定位","personality":"性格与外貌记忆点","motivation":"核心动机","voice":"说话腔调（句式习惯与一句示范台词）","background":"背景经历与核心能力"}],"relations":[{"id":"r1","fromId":"p1","toId":"p2","relationType":"family|love|friend|enemy|mentor|other","label":"关系与矛盾点"}]}',
          world:
            '{"worldCards":[{"id":"w1","category":"location|faction|skill|item|system|other","title":"标题","content":"详细说明","bullets":["要点"]}]}',
          storylines:
            '{"storylines":[{"id":"sl1","title":"故事线名","lineType":"main|branch|character|emotion|foreshadow","status":"active|pending|closed","importance":5,"goal":"目标","conflict":"核心阻力","summary":"概述与关键转折"}]}',
        };

        const systemPrompt = `你是中文网文写作台的设定架构编辑。只输出一个合法的 JSON 对象，不要 Markdown 代码块与任何解释。\n严格遵循以下 JSON 结构：\n${schemaByScope[scope]}`;
        const userPrompt = `请结合以下本书现有素材（已有章节、全书简报、设定集、脉络与伏笔），忠实提炼并补齐「${scopeLabel}」。\n要求：\n1. 已有正文或拆书素材中明确存在的人物、地名、规则必须沿用原名，严禁随意改名或胡编冲突设定；\n2. 重点补足每位核心人物独立的「核心动机（motivation）」与「说话腔调（voice，附示范台词）」，以及分卷阶段的「起点→终点 / 必发生 / 严禁提前」；\n3. 若本书尚处空白构思阶段，则依据书名与简介给出完整合理的原创方案。\n\n${evidence}`;

        const { data } = await runStructuredJsonPrompt<AiBibleFillPayload>({
          taskLabel: `作品设定台AI补全(${scopeLabel})`,
          profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.58,
          maxTokens: 5000,
          signal: ac.signal,
        });

        mergeAiPayload(data, scope, overwriteExisting);
        onShowToast?.(`已智能填充「${scopeLabel}」，可继续微调后点右下角「保存设定并同步」`);
      }
    } catch (err) {
      if (!ac.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setBusyLabel(null);
    }
  };

  const handleSave = () => {
    onSaveBibleAndFacts({ ...bible, updatedAt: Date.now() }, facts);
    onClose();
  };

  const updateVolume = (id: string, patch: Partial<VolumePlan>) => {
    setBible((prev) => ({
      ...prev,
      volumes: prev.volumes.map((v) => (v.id === id ? { ...v, ...patch } : v)),
    }));
  };

  const updateStage = (volId: string, stageId: string, patch: Partial<VolumeStage>) => {
    setBible((prev) => ({
      ...prev,
      volumes: prev.volumes.map((v) =>
        v.id === volId
          ? {
              ...v,
              stages: v.stages.map((s) => (s.id === stageId ? { ...s, ...patch } : s)),
            }
          : v
      ),
    }));
  };

  const updateChar = (id: string, patch: Partial<CharacterCard>) => {
    setBible((prev) => ({
      ...prev,
      characters: prev.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  };

  const updateWorld = (id: string, patch: Partial<WorldCard>) => {
    setBible((prev) => ({
      ...prev,
      worldCards: prev.worldCards.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    }));
  };

  const updateStoryline = (id: string, patch: Partial<Storyline>) => {
    setBible((prev) => ({
      ...prev,
      storylines: prev.storylines.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const visibleFacts =
    factFilter === 'all' ? facts : facts.filter((f) => f.kind === factFilter);

  const footer = (
    <div className="wizard-footer">
      <span className="wizard-hint">
        保存后会同步更新左侧分卷、设定集、人物关系网与伏笔台账
      </span>
      <div className="wizard-footer-right">
        <button type="button" className="btn-secondary" onClick={onClose}>
          取消
        </button>
        <button type="button" className="btn-primary" onClick={handleSave}>
          <Check size={14} />
          <span>保存设定并同步</span>
        </button>
      </div>
    </div>
  );

  return (
    <ModalDialog
      open={open}
      title={`作品设定工作台 · ${bible.profile.title || project.title}`}
      onClose={onClose}
      width="xl"
      footer={footer}
    >
      <div className="bible-shell">
        {/* AI Auto-Fill Toolbar */}
        <div className="bible-ai-toolbar">
          <div className="bible-ai-toolbar-left">
            <Sparkles size={14} className="pinned-icon" />
            <span>AI 智能辅助填充（自动读取本书已有章节、简报、拆书设定与脉络）</span>
          </div>
          <div className="bible-ai-toolbar-actions">
            <label className="check-chip" title="不勾选时只补齐空白字段与缺失条目，保留你已修改的内容">
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
              />
              <span>覆盖已有</span>
            </label>
            {busyLabel ? (
              <button type="button" className="btn-danger-sm" onClick={handleStopAi}>
                <Square size={11} />
                <span>停止</span>
              </button>
            ) : (
              <>
                {tab !== 'facts' && (
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    onClick={() => void handleAiFill(tab)}
                    title="只针对当前选中的标签页进行 AI 提炼与补全"
                  >
                    <Wand2 size={12} />
                    <span>仅补全当前页</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => void handleAiFill('all')}
                  title="一次性补全作品档案、分卷阶段、人物腔调、世界观与故事线"
                >
                  <Sparkles size={12} />
                  <span>AI 一键补全全部设定</span>
                </button>
              </>
            )}
          </div>
        </div>

        {busyLabel && (
          <div className="analysis-progress-box">
            <div className="analysis-progress-head">
              <Loader2 size={13} className="spin" />
              <span>{busyLabel}</span>
            </div>
          </div>
        )}

        {errorMsg && <div className="inline-error">{errorMsg}</div>}

        <div className="wizard-mode-tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`wizard-mode-tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.id === 'profile' && <BookOpen size={13} />}
              {t.id === 'volumes' && <Layers size={13} />}
              {t.id === 'characters' && <Users size={13} />}
              {t.id === 'world' && <Compass size={13} />}
              {t.id === 'storylines' && <ScrollText size={13} />}
              {t.id === 'facts' && <Flag size={13} />}
              <span>
                {t.label}
                {t.id === 'facts' && facts.length > 0 ? ` (${facts.length})` : ''}
              </span>
            </button>
          ))}
        </div>

        <div className="bible-body">
          {tab === 'profile' && (
            <div className="wizard-section-card">
              <div className="form-row-2">
                <div className="form-field">
                  <label>作品名称</label>
                  <input
                    type="text"
                    className="text-input"
                    value={bible.profile.title}
                    onChange={(e) =>
                      setBible((p) => ({
                        ...p,
                        profile: { ...p.profile, title: e.target.value },
                      }))
                    }
                  />
                </div>
                <div className="form-field">
                  <label>题材分类</label>
                  <input
                    type="text"
                    className="text-input"
                    value={bible.profile.category}
                    onChange={(e) =>
                      setBible((p) => ({
                        ...p,
                        profile: { ...p.profile, category: e.target.value },
                      }))
                    }
                  />
                </div>
              </div>

              <div className="wizard-grid-3">
                <div className="form-field">
                  <label>目标平台</label>
                  <select
                    className="text-input"
                    value={bible.profile.platform}
                    onChange={(e) =>
                      setBible((p) => ({
                        ...p,
                        profile: {
                          ...p.profile,
                          platform: e.target.value as TargetPlatform,
                        },
                      }))
                    }
                  >
                    {(Object.keys(PLATFORM_LABELS) as TargetPlatform[]).map((pl) => (
                      <option key={pl} value={pl}>
                        {PLATFORM_LABELS[pl]}
                      </option>
                    ))}
                  </select>
                  {bible.profile.platform === 'custom' && (
                    <input
                      type="text"
                      className="text-input"
                      style={{ marginTop: 6 }}
                      value={bible.profile.platformCustomName ?? ''}
                      onChange={(e) =>
                        setBible((p) => ({
                          ...p,
                          profile: {
                            ...p.profile,
                            platformCustomName: e.target.value,
                          },
                        }))
                      }
                      placeholder="例如：实体出版 / 豆瓣阅读 / 严肃文学 / 轻小说 / 个人连载"
                    />
                  )}
                </div>
                <div className="form-field">
                  <label>叙事视角</label>
                  <select
                    className="text-input"
                    value={bible.profile.perspective}
                    onChange={(e) =>
                      setBible((p) => ({
                        ...p,
                        profile: {
                          ...p.profile,
                          perspective: e.target.value as NarrativePerspective,
                        },
                      }))
                    }
                  >
                    {(Object.keys(PERSPECTIVE_LABELS) as NarrativePerspective[]).map((pv) => (
                      <option key={pv} value={pv}>
                        {PERSPECTIVE_LABELS[pv]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>读者定位</label>
                  <input
                    type="text"
                    className="text-input"
                    value={bible.profile.audience}
                    onChange={(e) =>
                      setBible((p) => ({
                        ...p,
                        profile: { ...p.profile, audience: e.target.value },
                      }))
                    }
                  />
                </div>
              </div>

              <div className="form-field">
                <label>叙述口吻（Voice）</label>
                <input
                  type="text"
                  className="text-input"
                  value={bible.profile.voice}
                  onChange={(e) =>
                    setBible((p) => ({
                      ...p,
                      profile: { ...p.profile, voice: e.target.value },
                    }))
                  }
                />
              </div>

              <div className="form-field">
                <label>作品简介</label>
                <AutoResizeTextarea
                  className="textarea-input"
                  minRows={3}
                  maxHeight={180}
                  expandTitle="编辑作品简介"
                  value={bible.profile.intro}
                  onChange={(e) =>
                    setBible((p) => ({
                      ...p,
                      profile: { ...p.profile, intro: e.target.value },
                    }))
                  }
                />
              </div>

              <div className="form-field">
                <label>全书核心钩子（Story Hook）</label>
                <AutoResizeTextarea
                  className="textarea-input"
                  minRows={2}
                  maxHeight={140}
                  expandTitle="编辑全书核心钩子"
                  value={bible.profile.storyHook}
                  onChange={(e) =>
                    setBible((p) => ({
                      ...p,
                      profile: { ...p.profile, storyHook: e.target.value },
                    }))
                  }
                />
              </div>

              <div className="form-row-2">
                <div className="form-field">
                  <label>核心世界观要点（每行一条）</label>
                  <AutoResizeTextarea
                    className="textarea-input"
                    minRows={3}
                    maxHeight={180}
                    expandTitle="编辑核心世界观要点（每行一条）"
                    value={bible.profile.worldItems.join('\n')}
                    onChange={(e) =>
                      setBible((p) => ({
                        ...p,
                        profile: {
                          ...p.profile,
                          worldItems: e.target.value
                            .split('\n')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        },
                      }))
                    }
                  />
                </div>
                <div className="form-field">
                  <label>本书硬规则（写作与冲突核对底线，每行一条）</label>
                  <AutoResizeTextarea
                    className="textarea-input"
                    minRows={3}
                    maxHeight={180}
                    expandTitle="编辑本书硬规则（每行一条）"
                    value={bible.profile.hardRules.join('\n')}
                    onChange={(e) =>
                      setBible((p) => ({
                        ...p,
                        profile: {
                          ...p.profile,
                          hardRules: e.target.value
                            .split('\n')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        },
                      }))
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'volumes' && (
            <div className="wizard-section-card">
              <div className="wizard-section-head">
                <strong>分卷与阶段边界（{bible.volumes.length} 卷）</strong>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() =>
                    setBible((p) => ({
                      ...p,
                      volumes: [
                        ...p.volumes,
                        {
                          id: `vol-${Date.now().toString(36)}`,
                          order: p.volumes.length,
                          title: `第${p.volumes.length + 1}卷`,
                          summary: '',
                          chapterCount: 30,
                          chapterCountMode: 'dynamic',
                          chapterRange: { min: 24, max: 40 },
                          stages: [],
                        },
                      ],
                    }))
                  }
                >
                  <Plus size={12} /> 新增分卷
                </button>
              </div>
              <div className="wizard-stack">
                {bible.volumes.map((vol) => (
                  <div key={vol.id} className="wizard-subcard">
                    <div className="form-row-2">
                      <input
                        type="text"
                        className="text-input-sm"
                        value={vol.title}
                        onChange={(e) => updateVolume(vol.id, { title: e.target.value })}
                      />
                      <div className="wizard-vol-meta">
                        <span className="wizard-hint">预计章数：</span>
                        <input
                          type="number"
                          className="text-input-sm"
                          style={{ width: 72 }}
                          min={5}
                          max={300}
                          value={vol.chapterCount}
                          onChange={(e) =>
                            updateVolume(vol.id, {
                              chapterCount: Math.max(5, Number(e.target.value) || 30),
                            })
                          }
                        />
                        <button
                          type="button"
                          className="btn-ghost-sm"
                          onClick={() =>
                            updateVolume(vol.id, {
                              stages: [
                                ...vol.stages,
                                {
                                  id: `st-${Date.now().toString(36)}`,
                                  title: `阶段 ${vol.stages.length + 1}`,
                                  goal: '',
                                  startState: '',
                                  endState: '',
                                  mustHappen: [],
                                  forbidden: [],
                                  allowedNewElements: [],
                                },
                              ],
                            })
                          }
                        >
                          <Plus size={11} /> 添加阶段
                        </button>
                      </div>
                    </div>
                    <AutoResizeTextarea
                      className="textarea-input-sm"
                      minRows={2}
                      maxHeight={140}
                      expandTitle={`编辑卷纲 · ${vol.title}`}
                      value={vol.summary}
                      onChange={(e) => updateVolume(vol.id, { summary: e.target.value })}
                      placeholder="卷纲概述"
                    />
                    {vol.stages.map((st) => (
                      <div key={st.id} className="stage-edit-card">
                        <div className="form-row-2">
                          <input
                            type="text"
                            className="text-input-sm"
                            value={st.title}
                            onChange={(e) =>
                              updateStage(vol.id, st.id, { title: e.target.value })
                            }
                            placeholder="阶段名"
                          />
                          <div className="wizard-vol-meta">
                            <input
                              type="text"
                              className="text-input-sm"
                              style={{ flex: 1 }}
                              value={st.goal}
                              onChange={(e) =>
                                updateStage(vol.id, st.id, { goal: e.target.value })
                              }
                              placeholder="阶段核心目标"
                            />
                            <button
                              type="button"
                              className="icon-btn-xs"
                              onClick={() =>
                                updateVolume(vol.id, {
                                  stages: vol.stages.filter((x) => x.id !== st.id),
                                })
                              }
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>
                        <div className="form-row-2">
                          <input
                            type="text"
                            className="text-input-sm"
                            value={st.startState}
                            onChange={(e) =>
                              updateStage(vol.id, st.id, { startState: e.target.value })
                            }
                            placeholder="起点状态"
                          />
                          <input
                            type="text"
                            className="text-input-sm"
                            value={st.endState}
                            onChange={(e) =>
                              updateStage(vol.id, st.id, { endState: e.target.value })
                            }
                            placeholder="终点状态"
                          />
                        </div>
                        <div className="form-row-2">
                          <input
                            type="text"
                            className="text-input-sm"
                            value={st.mustHappen.join('；')}
                            onChange={(e) =>
                              updateStage(vol.id, st.id, {
                                mustHappen: e.target.value
                                  .split(/[；;\n]+/)
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            placeholder="必须发生（分号分隔）"
                          />
                          <input
                            type="text"
                            className="text-input-sm"
                            value={st.forbidden.join('；')}
                            onChange={(e) =>
                              updateStage(vol.id, st.id, {
                                forbidden: e.target.value
                                  .split(/[；;\n]+/)
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            placeholder="本阶段严禁提前出现（分号分隔）"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'characters' && (
            <div className="wizard-section-card">
              <div className="wizard-section-head">
                <strong>人物档案（{bible.characters.length} 人）</strong>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() =>
                    setBible((p) => ({
                      ...p,
                      characters: [
                        ...p.characters,
                        {
                          id: `p-${Date.now().toString(36)}`,
                          name: '新人物',
                          aliases: [],
                          role: 'supporting',
                          gender: '',
                          age: '',
                          identity: '',
                          appearance: '',
                          personality: '',
                          background: '',
                          ability: '',
                          motivation: '',
                          voice: '',
                          keywords: [],
                        },
                      ],
                    }))
                  }
                >
                  <Plus size={12} /> 新增人物
                </button>
              </div>
              <div className="wizard-stack">
                {bible.characters.map((ch) => (
                  <div key={ch.id} className="wizard-subcard">
                    <div className="wizard-char-head">
                      <input
                        type="text"
                        className="text-input-sm"
                        value={ch.name}
                        onChange={(e) => updateChar(ch.id, { name: e.target.value })}
                        placeholder="姓名"
                      />
                      <select
                        className="text-input-sm"
                        value={ch.role}
                        onChange={(e) =>
                          updateChar(ch.id, { role: e.target.value as CharacterRole })
                        }
                      >
                        {(Object.keys(CHARACTER_ROLE_LABELS) as CharacterRole[]).map((r) => (
                          <option key={r} value={r}>
                            {CHARACTER_ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        className="text-input-sm"
                        value={ch.identity}
                        onChange={(e) => updateChar(ch.id, { identity: e.target.value })}
                        placeholder="身份定位"
                      />
                      <button
                        type="button"
                        className="icon-btn-xs"
                        onClick={() =>
                          setBible((p) => ({
                            ...p,
                            characters: p.characters.filter((x) => x.id !== ch.id),
                            relations: p.relations.filter(
                              (r) => r.fromId !== ch.id && r.toId !== ch.id
                            ),
                          }))
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div className="form-row-2">
                      <input
                        type="text"
                        className="text-input-sm"
                        value={ch.motivation}
                        onChange={(e) => updateChar(ch.id, { motivation: e.target.value })}
                        placeholder="核心动机"
                      />
                      <input
                        type="text"
                        className="text-input-sm"
                        value={ch.voice}
                        onChange={(e) => updateChar(ch.id, { voice: e.target.value })}
                        placeholder="说话腔调（对话核心依据）"
                      />
                    </div>
                    <div className="form-row-2">
                      <AutoResizeTextarea
                        className="textarea-input-sm"
                        minRows={2}
                        maxHeight={140}
                        expandTitle={`编辑性格与外貌 · ${ch.name}`}
                        value={ch.personality}
                        onChange={(e) => updateChar(ch.id, { personality: e.target.value })}
                        placeholder="性格与外貌记忆点"
                      />
                      <AutoResizeTextarea
                        className="textarea-input-sm"
                        minRows={2}
                        maxHeight={140}
                        expandTitle={`编辑背景与能力 · ${ch.name}`}
                        value={ch.background}
                        onChange={(e) => updateChar(ch.id, { background: e.target.value })}
                        placeholder="背景与能力"
                      />
                    </div>
                  </div>
                ))}
              </div>

              {bible.characters.length >= 2 && (
                <div className="wizard-relations-box">
                  <div className="wizard-section-head">
                    <strong>人物关系（{bible.relations.length} 条）</strong>
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={() =>
                        setBible((p) => ({
                          ...p,
                          relations: [
                            ...p.relations,
                            {
                              id: `r-${Date.now().toString(36)}`,
                              fromId: p.characters[0].id,
                              toId: p.characters[1].id,
                              relationType: 'friend',
                              label: '',
                            },
                          ],
                        }))
                      }
                    >
                      <Plus size={12} /> 添加关系
                    </button>
                  </div>
                  {bible.relations.map((rel) => (
                    <div key={rel.id} className="wizard-rel-row">
                      <select
                        className="text-input-sm"
                        value={rel.fromId}
                        onChange={(e) =>
                          setBible((p) => ({
                            ...p,
                            relations: p.relations.map((r) =>
                              r.id === rel.id ? { ...r, fromId: e.target.value } : r
                            ),
                          }))
                        }
                      >
                        {bible.characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <select
                        className="text-input-sm"
                        value={rel.relationType}
                        onChange={(e) =>
                          setBible((p) => ({
                            ...p,
                            relations: p.relations.map((r) =>
                              r.id === rel.id
                                ? { ...r, relationType: e.target.value as BibleRelationType }
                                : r
                            ),
                          }))
                        }
                      >
                        {(Object.keys(RELATION_TYPE_LABELS) as BibleRelationType[]).map(
                          (rt) => (
                            <option key={rt} value={rt}>
                              {RELATION_TYPE_LABELS[rt]}
                            </option>
                          )
                        )}
                      </select>
                      <select
                        className="text-input-sm"
                        value={rel.toId}
                        onChange={(e) =>
                          setBible((p) => ({
                            ...p,
                            relations: p.relations.map((r) =>
                              r.id === rel.id ? { ...r, toId: e.target.value } : r
                            ),
                          }))
                        }
                      >
                        {bible.characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        className="text-input-sm"
                        value={rel.label}
                        onChange={(e) =>
                          setBible((p) => ({
                            ...p,
                            relations: p.relations.map((r) =>
                              r.id === rel.id ? { ...r, label: e.target.value } : r
                            ),
                          }))
                        }
                        placeholder="关系说明"
                      />
                      <button
                        type="button"
                        className="icon-btn-xs"
                        onClick={() =>
                          setBible((p) => ({
                            ...p,
                            relations: p.relations.filter((r) => r.id !== rel.id),
                          }))
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'world' && (
            <div className="wizard-section-card">
              <div className="wizard-section-head">
                <strong>世界背景卡（{bible.worldCards.length} 张）</strong>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() =>
                    setBible((p) => ({
                      ...p,
                      worldCards: [
                        ...p.worldCards,
                        {
                          id: `w-${Date.now().toString(36)}`,
                          category: 'location',
                          title: '新设定卡',
                          content: '',
                          bullets: [],
                          tags: [],
                        },
                      ],
                    }))
                  }
                >
                  <Plus size={12} /> 新增设定卡
                </button>
              </div>
              <div className="wizard-stack">
                {bible.worldCards.map((w) => (
                  <div key={w.id} className="wizard-subcard">
                    <div className="form-row-2">
                      <input
                        type="text"
                        className="text-input-sm"
                        value={w.title}
                        onChange={(e) => updateWorld(w.id, { title: e.target.value })}
                      />
                      <div className="wizard-vol-meta">
                        <select
                          className="text-input-sm"
                          value={w.category}
                          onChange={(e) =>
                            updateWorld(w.id, {
                              category: e.target.value as WorldCardCategory,
                            })
                          }
                        >
                          {(
                            Object.keys(WORLD_CARD_CATEGORY_LABELS) as WorldCardCategory[]
                          ).map((cat) => (
                            <option key={cat} value={cat}>
                              {WORLD_CARD_CATEGORY_LABELS[cat]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="icon-btn-xs"
                          onClick={() =>
                            setBible((p) => ({
                              ...p,
                              worldCards: p.worldCards.filter((x) => x.id !== w.id),
                            }))
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                    <AutoResizeTextarea
                      className="textarea-input-sm"
                      minRows={2}
                      maxHeight={160}
                      expandTitle={`编辑世界观 · ${w.title}`}
                      value={w.content}
                      onChange={(e) => updateWorld(w.id, { content: e.target.value })}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'storylines' && (
            <div className="wizard-section-card">
              <div className="wizard-section-head">
                <strong>故事线（{bible.storylines.length} 条）</strong>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() =>
                    setBible((p) => ({
                      ...p,
                      storylines: [
                        ...p.storylines,
                        {
                          id: `sl-${Date.now().toString(36)}`,
                          title: '新故事线',
                          lineType: 'branch',
                          status: 'active',
                          importance: 3,
                          goal: '',
                          conflict: '',
                          summary: '',
                          keyEvent: '',
                        },
                      ],
                    }))
                  }
                >
                  <Plus size={12} /> 新增故事线
                </button>
              </div>
              <div className="wizard-stack">
                {bible.storylines.map((sl) => (
                  <div key={sl.id} className="wizard-subcard">
                    <div className="wizard-char-head">
                      <input
                        type="text"
                        className="text-input-sm"
                        value={sl.title}
                        onChange={(e) => updateStoryline(sl.id, { title: e.target.value })}
                      />
                      <select
                        className="text-input-sm"
                        value={sl.lineType}
                        onChange={(e) =>
                          updateStoryline(sl.id, {
                            lineType: e.target.value as StorylineType,
                          })
                        }
                      >
                        {(Object.keys(STORYLINE_TYPE_LABELS) as StorylineType[]).map((lt) => (
                          <option key={lt} value={lt}>
                            {STORYLINE_TYPE_LABELS[lt]}
                          </option>
                        ))}
                      </select>
                      <select
                        className="text-input-sm"
                        value={sl.status}
                        onChange={(e) =>
                          updateStoryline(sl.id, {
                            status: e.target.value as StorylineStatus,
                          })
                        }
                      >
                        {(Object.keys(STORYLINE_STATUS_LABELS) as StorylineStatus[]).map(
                          (st) => (
                            <option key={st} value={st}>
                              {STORYLINE_STATUS_LABELS[st]}
                            </option>
                          )
                        )}
                      </select>
                      <button
                        type="button"
                        className="icon-btn-xs"
                        onClick={() =>
                          setBible((p) => ({
                            ...p,
                            storylines: p.storylines.filter((x) => x.id !== sl.id),
                          }))
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div className="form-row-2">
                      <input
                        type="text"
                        className="text-input-sm"
                        value={sl.goal}
                        onChange={(e) => updateStoryline(sl.id, { goal: e.target.value })}
                        placeholder="目标"
                      />
                      <input
                        type="text"
                        className="text-input-sm"
                        value={sl.conflict}
                        onChange={(e) => updateStoryline(sl.id, { conflict: e.target.value })}
                        placeholder="核心阻力"
                      />
                    </div>
                    <AutoResizeTextarea
                      className="textarea-input-sm"
                      minRows={2}
                      maxHeight={140}
                      expandTitle={`编辑故事线 · ${sl.title}`}
                      value={sl.summary}
                      onChange={(e) => updateStoryline(sl.id, { summary: e.target.value })}
                      placeholder="概述与关键事件"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'facts' && (
            <div className="wizard-section-card">
              <div className="wizard-section-head">
                <strong>故事状态与伏笔台账（共 {facts.length} 条）</strong>
                <div className="filter-pill-row">
                  <button
                    type="button"
                    className={`filter-pill ${factFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setFactFilter('all')}
                  >
                    全部 ({facts.length})
                  </button>
                  {(Object.keys(STORY_FACT_KIND_LABELS) as StoryFactKind[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={`filter-pill ${factFilter === k ? 'active' : ''}`}
                      onClick={() => setFactFilter(k)}
                    >
                      {STORY_FACT_KIND_LABELS[k]}
                    </button>
                  ))}
                </div>
              </div>

              {visibleFacts.length === 0 ? (
                <div className="empty-box">
                  <p>
                    暂无已入账状态事实。每章写完后，可在右侧「简报拍子」点击「整理本章状态与伏笔」自动抽取带原文依据的事实并勾选入账。
                  </p>
                </div>
              ) : (
                <div className="wizard-stack">
                  {visibleFacts.map((fact) => (
                    <div key={fact.id} className="fact-ledger-card">
                      <div className="fact-ledger-head">
                        <span className="beat-num-badge">第 {fact.chapterNo} 章</span>
                        <span className="role-tag role-default">
                          {STORY_FACT_KIND_LABELS[fact.kind]}
                        </span>
                        {fact.subject && <strong>{fact.subject}</strong>}
                        {fact.kind === 'foreshadow' && (
                          <button
                            type="button"
                            className={`filter-pill ${fact.resolved ? 'active' : ''}`}
                            onClick={() =>
                              setFacts((prev) =>
                                prev.map((f) =>
                                  f.id === fact.id ? { ...f, resolved: !f.resolved } : f
                                )
                              )
                            }
                          >
                            {fact.resolved ? '已回收' : '未回收'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-btn-xs"
                          style={{ marginLeft: 'auto' }}
                          title="删除此条台账"
                          onClick={() =>
                            setFacts((prev) => prev.filter((f) => f.id !== fact.id))
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <p className="fact-ledger-text">{fact.text}</p>
                      {fact.quote && (
                        <blockquote className="fact-ledger-quote">
                          原文依据：“{fact.quote}”
                        </blockquote>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Scoped AI Adjustment Bar */}
        {tab !== 'facts' && (
          <div className="wizard-adjust-bar">
            <input
              type="text"
              className="text-input-sm wizard-adjust-input"
              value={adjustText}
              onChange={(e) => setAdjustText(e.target.value)}
              placeholder={`对当前「${TABS.find((t) => t.id === tab)?.label}」提修改指令，例如：帮我把每个主要角色的说话腔调补充具体示范台词…`}
            />
            <button
              type="button"
              className="btn-primary-sm"
              disabled={Boolean(busyLabel) || !adjustText.trim()}
              onClick={() => {
                void handleAiFill(tab, adjustText.trim());
                setAdjustText('');
              }}
            >
              <Send size={12} />
              <span>AI 定向调整当前页</span>
            </button>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}

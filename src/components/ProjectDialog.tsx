import { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  FileText,
  GitFork,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  PROJECT_KIND_LABELS,
  type CreateProjectInput,
  type ProjectKind,
  type ProjectSummary,
} from '../types/models';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ModalDialog } from './ModalDialog';

export interface WizardDraftBannerInfo {
  step: number;
  title?: string;
  updatedAt: number;
}

interface ProjectDialogProps {
  open: boolean;
  projects: ProjectSummary[];
  activeProjectId: string | null;
  wizardDraftInfo?: WizardDraftBannerInfo | null;
  onClose: () => void;
  onSelectProject: (id: string) => Promise<boolean>;
  onCreateProject: (input: CreateProjectInput) => Promise<boolean>;
  onDeleteProject: (id: string) => Promise<void>;
  onOpenWizard: (resumeDraft: boolean) => void;
  onDiscardWizardDraft: () => void;
}

const KIND_OPTIONS: Array<{
  kind: ProjectKind;
  title: string;
  desc: string;
}> = [
  {
    kind: 'novel',
    title: '原创网文',
    desc: '分卷管理、世界书/人物卡、伏笔追踪与长文续写',
  },
  {
    kind: 'fanfic',
    title: '续写 / 同人文',
    desc: '支持投喂原著或参考文章，后续提取文风与角色设定按指令续写',
  },
  {
    kind: 'article',
    title: '通用文章',
    desc: '精简目录，隐藏小说设定栏，专注专栏、随笔与长文写作',
  },
];

function KindIcon({ kind }: { kind: ProjectKind }) {
  if (kind === 'novel') return <BookOpen size={15} />;
  if (kind === 'fanfic') return <GitFork size={15} />;
  return <FileText size={15} />;
}

export function ProjectDialog({
  open,
  projects,
  activeProjectId,
  wizardDraftInfo = null,
  onClose,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onOpenWizard,
  onDiscardWizardDraft,
}: ProjectDialogProps) {
  const [tab, setTab] = useState<'list' | 'create'>('list');
  const [createMode, setCreateMode] = useState<'choose' | 'blank'>('choose');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ProjectKind>('novel');
  const [description, setDescription] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    try {
      const created = await onCreateProject({
        title: title.trim(),
        kind,
        description: description.trim(),
      });
      if (!created) return;
      setTitle('');
      setDescription('');
      setTab('list');
      setCreateMode('choose');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog open={open} title="作品库管理" onClose={onClose} width="lg">
      {wizardDraftInfo && (
        <div className="wizard-draft-banner">
          <div className="wizard-draft-banner-text">
            <Wand2 size={14} />
            <span>
              发现上次未完成的建书草稿（步骤 {wizardDraftInfo.step}
              {wizardDraftInfo.title ? ` · 《${wizardDraftInfo.title}》` : ''}）
            </span>
          </div>
          <div className="wizard-draft-banner-actions">
            <button
              type="button"
              className="btn-primary-sm"
              onClick={() => {
                onClose();
                onOpenWizard(true);
              }}
            >
              <span>继续草稿</span>
              <ArrowRight size={12} />
            </button>
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={onDiscardWizardDraft}
              title="丢弃未完成的建书草稿"
            >
              <RotateCcw size={12} />
              <span>重新开始</span>
            </button>
          </div>
        </div>
      )}

      <div className="dialog-tabs">
        <button
          type="button"
          className={`dialog-tab ${tab === 'list' ? 'active' : ''}`}
          onClick={() => setTab('list')}
        >
          全部作品（{projects.length}）
        </button>
        <button
          type="button"
          className={`dialog-tab ${tab === 'create' ? 'active' : ''}`}
          onClick={() => {
            setTab('create');
            setCreateMode('choose');
          }}
        >
          <Plus size={14} />
          <span>新建项目</span>
        </button>
      </div>

      {tab === 'list' ? (
        <div className="project-list">
          {projects.map((proj) => {
            const isActive = proj.id === activeProjectId;
            const isConfirming = confirmDeleteId === proj.id;
            return (
              <div
                key={proj.id}
                className={`project-card ${isActive ? 'active' : ''}`}
              >
                <div
                  className="project-card-main"
                  onClick={() => {
                    void onSelectProject(proj.id).then((ok) => { if (ok) onClose(); });
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void onSelectProject(proj.id).then((ok) => { if (ok) onClose(); });
                    }
                  }}
                >
                  <div className="project-card-top">
                    <span className="project-card-title">{proj.title}</span>
                    <span className={`kind-badge kind-${proj.kind}`}>
                      <KindIcon kind={proj.kind} />
                      {PROJECT_KIND_LABELS[proj.kind]}
                    </span>
                    {isActive && (
                      <span className="current-badge">
                        <Check size={12} /> 当前打开
                      </span>
                    )}
                  </div>
                  {proj.description && (
                    <p className="project-card-desc">{proj.description}</p>
                  )}
                  <div className="project-card-meta">
                    <span>{proj.chapterCount} 篇/章</span>
                    <span>·</span>
                    <span>{proj.wordCount.toLocaleString()} 字</span>
                    {proj.referenceCount > 0 && (
                      <>
                        <span>·</span>
                        <span>{proj.referenceCount} 份参考投喂</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="project-card-actions">
                  {projects.length > 1 &&
                    (isConfirming ? (
                      <div className="confirm-inline">
                        <button
                          type="button"
                          className="btn-danger-sm"
                          onClick={async () => {
                            await onDeleteProject(proj.id);
                            setConfirmDeleteId(null);
                          }}
                        >
                          确认删除
                        </button>
                        <button
                          type="button"
                          className="btn-ghost-sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="icon-btn"
                        title="删除作品"
                        aria-label={`删除作品 ${proj.title}`}
                        onClick={() => setConfirmDeleteId(proj.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : createMode === 'choose' ? (
        <div className="create-mode-chooser">
          <div className="create-mode-grid">
            <button
              type="button"
              className="create-mode-card featured"
              onClick={() => {
                onClose();
                onOpenWizard(Boolean(wizardDraftInfo));
              }}
            >
              <div className="create-mode-badge">
                <Sparkles size={12} />
                <span>推荐 · 从零写新文</span>
              </div>
              <div className="create-mode-head">
                <Wand2 size={18} />
                <strong>从零建书向导（四步立项）</strong>
              </div>
              <p>
                从零想法或一句话脑洞出发，前置锁定视角与叙述口吻，AI 分步产出总纲/分卷阶段、世界观与人物腔调、前 6~10 章章纲，一键落盘直奔第一章高质量出稿。
              </p>
              <span className="create-mode-cta">
                {wizardDraftInfo ? '继续未完成向导草稿' : '启动四步建书向导'}
                <ArrowRight size={13} />
              </span>
            </button>

            <button
              type="button"
              className="create-mode-card"
              onClick={() => setCreateMode('blank')}
            >
              <div className="create-mode-badge muted">
                <span>快速启动</span>
              </div>
              <div className="create-mode-head">
                <BookOpen size={18} />
                <strong>空白建书（原有流程）</strong>
              </div>
              <p>
                直接输入作品名并选择原创网文、同人续写或通用文章模式，立即进入空白编辑器（适合导入已有文稿拆书续写或随笔专栏）。
              </p>
              <span className="create-mode-cta">
                填写书名并创建
                <ArrowRight size={13} />
              </span>
            </button>
          </div>
        </div>
      ) : (
        <form className="create-project-form" onSubmit={handleCreate}>
          <div className="form-field">
            <label htmlFor="new-proj-title">作品名称</label>
            <input
              id="new-proj-title"
              type="text"
              className="text-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：《星海孤旅》或《某原著同人续篇》"
              autoFocus
              required
            />
          </div>

          <div className="form-field">
            <label>创作模式</label>
            <div className="kind-grid">
              {KIND_OPTIONS.map((opt) => (
                <button
                  key={opt.kind}
                  type="button"
                  className={`kind-option ${kind === opt.kind ? 'active' : ''}`}
                  onClick={() => setKind(opt.kind)}
                >
                  <div className="kind-option-head">
                    <KindIcon kind={opt.kind} />
                    <span>{opt.title}</span>
                  </div>
                  <p>{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="new-proj-desc">一句话简介 / 创作目标（可选）</label>
            <AutoResizeTextarea
              id="new-proj-desc"
              className="textarea-input"
              minRows={3}
              maxHeight={180}
              expandTitle="编辑作品简介 / 创作目标"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="记录故事核心梗概、同人续写切入点，或文章主题……"
            />
          </div>

          <div className="form-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setCreateMode('choose')}
            >
              返回模式选择
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={!title.trim() || submitting}
            >
              <Plus size={15} />
              <span>{submitting ? '创建中…' : '创建并打开'}</span>
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}

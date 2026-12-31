import { BookOpen, CheckCircle2, Compass, Layers, Sparkles, Users } from 'lucide-react';
import {
  PERSPECTIVE_LABELS,
  type WizardDraftState,
} from '../../types/bookCreation';
import { formatPlatformDisplay } from '../../utils/briefBuilder';

interface WizardStep4ConfirmProps {
  draft: WizardDraftState;
  openBeatsAfterCreate: boolean;
  onToggleOpenBeats: (next: boolean) => void;
}

export function WizardStep4Confirm({
  draft,
  openBeatsAfterCreate,
  onToggleOpenBeats,
}: WizardStep4ConfirmProps) {
  const chosenTitle =
    draft.titleOptions.find((t) => t.id === draft.selectedTitleId)?.name ||
    draft.titleOptions[0]?.name ||
    '未命名新书';

  return (
    <div className="wizard-step-body">
      <div className="wizard-confirm-hero">
        <div className="wizard-confirm-title">
          <Sparkles size={18} />
          <h3>《{chosenTitle}》</h3>
        </div>
        <div className="wizard-confirm-tags">
          <span className="role-tag role-default">
            {formatPlatformDisplay(draft.platform, draft.platformCustomName)}
          </span>
          <span className="role-tag role-local">{draft.audience}</span>
          <span className="role-tag role-local">{draft.category}</span>
          <span className="role-tag role-local">
            {PERSPECTIVE_LABELS[draft.perspective]}
          </span>
        </div>
        {draft.intro && <p className="wizard-confirm-intro">{draft.intro}</p>}
        <div className="wizard-confirm-voice">
          <strong>叙述口吻：</strong>
          <span>{draft.voice || '自然克制'}</span>
        </div>
      </div>

      <div className="wizard-summary-grid">
        <div className="wizard-stat-box">
          <Layers size={16} />
          <div>
            <strong>{draft.volumes.length || 1} 卷</strong>
            <span>含推进阶段边界</span>
          </div>
        </div>
        <div className="wizard-stat-box">
          <BookOpen size={16} />
          <div>
            <strong>{draft.initialChapters.length || 1} 章</strong>
            <span>初始已规划章纲</span>
          </div>
        </div>
        <div className="wizard-stat-box">
          <Users size={16} />
          <div>
            <strong>{draft.characters.length} 位人物</strong>
            <span>{draft.relations.length} 条关系网</span>
          </div>
        </div>
        <div className="wizard-stat-box">
          <Compass size={16} />
          <div>
            <strong>{draft.worldCards.length} 张世界观</strong>
            <span>{draft.storylines.length} 条故事线</span>
          </div>
        </div>
      </div>

      <div className="wizard-section-card">
        <div className="wizard-section-head">
          <strong>落盘内容预览</strong>
          <span className="wizard-hint">确认后会创建为墨枢标准本地项目，并自动同步设定集、人物关系与分章大纲</span>
        </div>
        <ul className="wizard-check-list">
          <li>
            <CheckCircle2 size={14} />
            <span>
              自动创建 {draft.volumes.length || 1} 个分卷与前 {draft.initialChapters.length || 1}{' '}
              章章纲草稿（均已绑定对应卷与阶段边界）
            </span>
          </li>
          <li>
            <CheckCircle2 size={14} />
            <span>
              写入完整作品圣经（含视角、叙述口吻、本书硬规则、角色说话腔调与故事线），随时可在「作品设定台」修改
            </span>
          </li>
          <li>
            <CheckCircle2 size={14} />
            <span>
              同步注入到现有「设定集 / 关系网 / 大纲 / 简报」，不破坏任何既有功能
            </span>
          </li>
        </ul>

        <label className="check-chip" style={{ marginTop: 8 }}>
          <input
            type="checkbox"
            checked={openBeatsAfterCreate}
            onChange={(e) => onToggleOpenBeats(e.target.checked)}
          />
          <span>建书后立即打开第 1 章，并自动切换到右侧「简报与拍子」面板准备出稿</span>
        </label>
      </div>
    </div>
  );
}

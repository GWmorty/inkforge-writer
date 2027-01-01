import { useEffect, useState, useSyncExternalStore } from 'react';
import { Activity, Bookmark, Network, Users } from 'lucide-react';
import type { AiSettings } from '../types/ai';
import type {
  Chapter,
  CharacterRelation,
  CharacterStateMilestone,
  ForeshadowItem,
  LoreEntry,
  ProjectData,
} from '../types/models';
import {
  cancelBackgroundJob,
  getBackgroundJobsSnapshot,
  startCharacterRelationsJob,
  startStateTimelineJob,
  subscribeBackgroundJobs,
  type ProjectPatchApplier,
} from '../utils/backgroundJobs';
import { resolveTaskProfileId } from '../utils/taskProfiles';
import { AiCalibrationBox } from './AiCalibrationBox';
import { CharacterRelationGraph } from './CharacterRelationGraph';
import { ForeshadowPanel } from './ForeshadowPanel';
import { LorePanel } from './LorePanel';
import { ModalDialog } from './ModalDialog';
import { StateTimelinePanel } from './StateTimelinePanel';

interface WorldMemoryHubProps {
  jobRequest?: Pick<import('../utils/backgroundJobs').BackgroundJobState, 'kind'> | null;
  project: ProjectData;
  activeChapter: Chapter | null;
  aiSettings: AiSettings;
  onAddLore: (entry: Omit<LoreEntry, 'id' | 'updatedAt'>) => void;
  onUpdateLore: (id: string, patch: Partial<LoreEntry>) => void;
  onDeleteLore: (id: string) => void;
  onUpdateRelations: (next: CharacterRelation[]) => void;
  onUpdateStateTimeline: (next: CharacterStateMilestone[]) => void;
  onAddForeshadow: (title: string, detail: string, chapterId?: string) => void;
  onUpdateForeshadow: (id: string, patch: Partial<ForeshadowItem>) => void;
  onDeleteForeshadow: (id: string) => void;
  onUpdateChapterSummary: (chapterId: string, summary: string) => void;
  onSelectChapter: (chapterId: string) => void;
  onApplyBackgroundPatch: ProjectPatchApplier;
  onApplyCalibratedProject: (nextProject: ProjectData, explanation: string) => void;
  onShowToast: (msg: string) => void;
}

export function WorldMemoryHub({
  jobRequest,
  project,
  activeChapter,
  aiSettings,
  onAddLore,
  onUpdateLore,
  onDeleteLore,
  onUpdateRelations,
  onUpdateStateTimeline,
  onAddForeshadow,
  onUpdateForeshadow,
  onDeleteForeshadow,
  onUpdateChapterSummary,
  onSelectChapter,
  onApplyBackgroundPatch,
  onApplyCalibratedProject,
  onShowToast,
}: WorldMemoryHubProps) {
  const [sub, setSub] = useState<'lore' | 'relations' | 'timeline' | 'foreshadow'>('lore');
  useEffect(() => {
    if (jobRequest?.kind === 'relations') setSub('relations');
    if (jobRequest?.kind === 'state_timeline') setSub('timeline');
  }, [jobRequest]);
  const [loreModalOpen, setLoreModalOpen] = useState(false);
  const [loreModalEditId, setLoreModalEditId] = useState<string | null>(null);
  const [relationModalOpen, setRelationModalOpen] = useState(false);
  const [timelineModalOpen, setTimelineModalOpen] = useState(false);

  const allJobs = useSyncExternalStore(subscribeBackgroundJobs, getBackgroundJobsSnapshot);
  const relJob = allJobs.find((j) => j.projectId === project.id && j.kind === 'relations');
  const timelineJob = allJobs.find(
    (j) => j.projectId === project.id && j.kind === 'state_timeline'
  );

  const generatingRelations = Boolean(relJob?.running);
  const generatingTimeline = Boolean(timelineJob?.running);

  const openForeshadows = project.foreshadows.filter((f) => !f.resolved).length;
  const relationCount = project.relations?.length ?? 0;
  const timelineCount = project.stateTimeline?.length ?? 0;
  const analysisProfileId =
    resolveTaskProfileId(
      aiSettings,
      'extract',
      aiSettings.analysisProfileId ?? aiSettings.activeProfileId ?? undefined
    ) ?? undefined;

  const handleGenerateRelations = (expandMissing = false) => {
    void startCharacterRelationsJob({
      project,
      profileId: analysisProfileId,
      expandMissing,
      applyPatch: onApplyBackgroundPatch,
    });
  };

  const handleGenerateTimeline = () => {
    void startStateTimelineJob({
      project,
      profileId: analysisProfileId,
      applyPatch: onApplyBackgroundPatch,
    });
  };

  return (
    <div className="hub-panel">
      <div className="subtab-bar subtab-4">
        <button
          type="button"
          className={`subtab-btn ${sub === 'lore' ? 'active' : ''}`}
          onClick={() => setSub('lore')}
        >
          <Users size={12} />
          <span>设定 ({project.lore.length})</span>
        </button>
        <button
          type="button"
          className={`subtab-btn ${sub === 'relations' ? 'active' : ''}`}
          onClick={() => setSub('relations')}
          title="动态角色关系网与互动图谱"
        >
          <Network size={12} />
          <span>关系 ({relationCount})</span>
          {generatingRelations && <span className="busy-pulse-dot" title="后台提炼关系网中" />}
        </button>
        <button
          type="button"
          className={`subtab-btn ${sub === 'timeline' ? 'active' : ''}`}
          onClick={() => setSub('timeline')}
          title="角色状态时间轴与本地向量知识库检索"
        >
          <Activity size={12} />
          <span>状态 ({timelineCount})</span>
          {generatingTimeline && <span className="busy-pulse-dot" title="后台更新状态轴中" />}
        </button>
        <button
          type="button"
          className={`subtab-btn ${sub === 'foreshadow' ? 'active' : ''}`}
          onClick={() => setSub('foreshadow')}
        >
          <Bookmark size={12} />
          <span>伏笔 ({openForeshadows})</span>
        </button>
      </div>

      <div className="hub-scroll-area">
        <div className={`tab-keepalive-pane ${sub === 'lore' ? 'is-visible' : ''}`}>
          <LorePanel
            entries={project.lore}
            onAddEntry={onAddLore}
            onUpdateEntry={onUpdateLore}
            onDeleteEntry={onDeleteLore}
            onRequestExpand={(editId) => {
              setLoreModalEditId(editId ?? null);
              setLoreModalOpen(true);
            }}
          />
        </div>

        <div className={`tab-keepalive-pane ${sub === 'relations' ? 'is-visible' : ''}`}>
          <CharacterRelationGraph
            project={project}
            generating={generatingRelations}
            stage={relJob?.stage}
            errorMsg={relJob?.error ?? null}
            onGenerateRelations={handleGenerateRelations}
            onStopGenerate={() => cancelBackgroundJob(project.id, 'relations')}
            onUpdateRelations={onUpdateRelations}
            onShowToast={onShowToast}
            onRequestExpand={() => setRelationModalOpen(true)}
          />
        </div>

        <div className={`tab-keepalive-pane ${sub === 'timeline' ? 'is-visible' : ''}`}>
          <StateTimelinePanel
            project={project}
            generating={generatingTimeline}
            stage={timelineJob?.stage ?? ''}
            errorMsg={timelineJob?.error ?? null}
            onGenerateTimeline={handleGenerateTimeline}
            onStopGenerate={() => cancelBackgroundJob(project.id, 'state_timeline')}
            onUpdateTimeline={onUpdateStateTimeline}
            onSelectChapter={onSelectChapter}
            onShowToast={onShowToast}
            onRequestExpand={() => setTimelineModalOpen(true)}
          />
        </div>

        <div className={`tab-keepalive-pane ${sub === 'foreshadow' ? 'is-visible' : ''}`}>
          <ForeshadowPanel
            project={project}
            activeChapter={activeChapter}
            aiSettings={aiSettings}
            onAddForeshadow={onAddForeshadow}
            onUpdateForeshadow={onUpdateForeshadow}
            onDeleteForeshadow={onDeleteForeshadow}
            onUpdateChapterSummary={onUpdateChapterSummary}
            onShowToast={onShowToast}
          />
        </div>
      </div>

      <AiCalibrationBox
        project={project}
        aiSettings={aiSettings}
        onApplyCalibratedProject={onApplyCalibratedProject}
      />

      <ModalDialog
        open={loreModalOpen}
        title={`人物与世界观设定集 · ${project.title}`}
        onClose={() => {
          setLoreModalOpen(false);
          setLoreModalEditId(null);
        }}
        width="xl"
      >
        <LorePanel
          entries={project.lore}
          expanded
          initialEditId={loreModalEditId}
          onAddEntry={onAddLore}
          onUpdateEntry={onUpdateLore}
          onDeleteEntry={onDeleteLore}
        />
      </ModalDialog>

      <ModalDialog
        open={timelineModalOpen}
        title={`角色状态时间轴与知识库检索 · ${project.title}`}
        onClose={() => setTimelineModalOpen(false)}
        width="xl"
      >
        <StateTimelinePanel
          project={project}
          expanded
          generating={generatingTimeline}
          stage={timelineJob?.stage ?? ''}
          errorMsg={timelineJob?.error ?? null}
          onGenerateTimeline={handleGenerateTimeline}
          onStopGenerate={() => cancelBackgroundJob(project.id, 'state_timeline')}
          onUpdateTimeline={onUpdateStateTimeline}
          onSelectChapter={(chId) => {
            onSelectChapter(chId);
            setTimelineModalOpen(false);
          }}
          onShowToast={onShowToast}
        />
      </ModalDialog>

      <ModalDialog
        open={relationModalOpen}
        title={`动态角色关系图谱 · ${project.title}`}
        onClose={() => setRelationModalOpen(false)}
        width="xl"
      >
        <CharacterRelationGraph
          project={project}
          expanded
          generating={generatingRelations}
          stage={relJob?.stage}
          errorMsg={relJob?.error ?? null}
          onGenerateRelations={handleGenerateRelations}
          onStopGenerate={() => cancelBackgroundJob(project.id, 'relations')}
          onUpdateRelations={onUpdateRelations}
          onShowToast={onShowToast}
        />
      </ModalDialog>
    </div>
  );
}

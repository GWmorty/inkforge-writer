import { useCallback, useRef, useState } from 'react';
import type { SaveState } from '../types/app';
import type { CreateProjectInput, ProjectData, ProjectSummary } from '../types/models';
import type { QuickPlayBook } from '../types/quickPlay';
import type { ProjectPatchApplier } from '../utils/backgroundJobs';
import { applyQuickPlayBookToProject } from '../utils/quickPlayEngine';

export interface UseProjectPersistenceOptions {
  showToast: (msg: string) => void;
  onProjectActivated: (
    project: ProjectData,
    via: 'select' | 'create' | 'promote' | 'delete'
  ) => void; // 用于 setRightTab 等视图副作用
}

export function useProjectPersistence(options: UseProjectPersistenceOptions) {
  const { showToast, onProjectActivated } = options;

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<ProjectData | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string>('');

  const dirtyRef = useRef(false);
  const latestProjectRef = useRef<ProjectData | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const persistProjectNow = useCallback(async (proj: ProjectData) => {
    if (!window.inkforge) {
      setSaveState('saved');
      setSaveError(null);
      setLastSavedAt(new Date().toISOString());
      return;
    }
    setSaveState('saving');
    try {
      const summary = await window.inkforge.saveProject(proj);
      dirtyRef.current = false;
      setSaveState('saved');
      setSaveError(null);
      setLastSavedAt(summary.updatedAt);
      setProjects((prev) => {
        const exists = prev.some((p) => p.id === summary.id);
        const next = exists
          ? prev.map((p) => (p.id === summary.id ? summary : p))
          : [summary, ...prev];
        return [...next].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      });
      void window.inkforge?.recordWritingStats(proj.id, summary.wordCount).catch(() => undefined);
    } catch (err) {
      setSaveState('error');
      setSaveError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const scheduleAutoSave = useCallback(
    (nextProject: ProjectData) => {
      latestProjectRef.current = nextProject;
      dirtyRef.current = true;
      setSaveState('dirty');
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        if (latestProjectRef.current) {
          void persistProjectNow(latestProjectRef.current);
        }
      }, 500);
    },
    [persistProjectNow]
  );

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (dirtyRef.current && latestProjectRef.current) {
      await persistProjectNow(latestProjectRef.current);
    }
  }, [persistProjectNow]);

  const mutateProject = useCallback(
    (updater: (prev: ProjectData) => ProjectData) => {
      setProject((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        scheduleAutoSave(next);
        return next;
      });
    },
    [scheduleAutoSave]
  );

  const applyBackgroundProjectPatch = useCallback<ProjectPatchApplier>(
    async (targetProjectId, mutator, toastMessage) => {
      if (latestProjectRef.current?.id === targetProjectId) {
        mutateProject(mutator);
        showToast(toastMessage);
        return;
      }
      if (!window.inkforge) return;
      try {
        const diskProject = await window.inkforge.loadProject(targetProjectId);
        const patched = mutator(diskProject);
        const summary = await window.inkforge.saveProject(patched);
        setProjects((prev) => {
          const exists = prev.some((p) => p.id === summary.id);
          const next = exists
            ? prev.map((p) => (p.id === summary.id ? summary : p))
            : [summary, ...prev];
          return [...next].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        });
        showToast(`后台完成 · ${toastMessage}`);
      } catch {
        showToast('后台任务保存失败，请切回对应作品查看');
      }
    },
    [mutateProject, showToast]
  );

  const bootstrapProjects = useCallback(
    async (isCancelled?: () => boolean, options?: { preferProjectId?: string }) => {
      if (!window.inkforge) return;
      const list = await window.inkforge.listProjects();
      if (isCancelled?.()) return;
      setProjects(list);
      if (list.length > 0) {
        const preferred = options?.preferProjectId
          ? list.find((p) => p.id === options.preferProjectId)
          : undefined;
        const loaded = await window.inkforge.loadProject((preferred ?? list[0]).id);
        if (isCancelled?.()) return;
        setProject(loaded);
        latestProjectRef.current = loaded;
        dirtyRef.current = false;
        setSaveState('saved');
        setSaveError(null);
        setLastSavedAt(loaded.updatedAt);
        onProjectActivated(loaded, 'select');
      }
    },
    [onProjectActivated]
  );

  const selectProject = async (id: string) => {
    if (!window.inkforge || project?.id === id) return;
    await flushPendingSave();
    const loaded = await window.inkforge.loadProject(id);
    setProject(loaded);
    latestProjectRef.current = loaded;
    dirtyRef.current = false;
    setSaveState('saved');
    setSaveError(null);
    setLastSavedAt(loaded.updatedAt);
    onProjectActivated(loaded, 'select');
    showToast(`已切换作品：${loaded.title}`);
  };

  const createProject = async (input: CreateProjectInput) => {
    if (!window.inkforge) return;
    await flushPendingSave();
    const created = await window.inkforge.createProject(input);
    const list = await window.inkforge.listProjects();
    setProjects(list);
    setProject(created);
    latestProjectRef.current = created;
    dirtyRef.current = false;
    setSaveState('saved');
    setSaveError(null);
    setLastSavedAt(created.updatedAt);
    onProjectActivated(created, 'create');
    showToast(`已创建新作品：${created.title}`);
  };

  const promoteQuickPlayBook = async (book: QuickPlayBook): Promise<string | null> => {
    if (!window.inkforge) return null;
    await flushPendingSave();
    const created = await window.inkforge.createProject({
      title: book.title,
      kind: 'novel',
      description: book.synopsis,
    });
    const populated = applyQuickPlayBookToProject(created, book);
    await window.inkforge.saveProject(populated);
    const list = await window.inkforge.listProjects();
    setProjects(list);
    setProject(populated);
    latestProjectRef.current = populated;
    dirtyRef.current = false;
    setSaveState('saved');
    setSaveError(null);
    setLastSavedAt(populated.updatedAt);
    onProjectActivated(populated, 'promote');
    showToast(`已将《${book.title}》转为正式作品并打开，可继续深度创作`);
    return populated.id;
  };

  const deleteProject = async (id: string) => {
    if (!window.inkforge) return;
    await window.inkforge.deleteProject(id);
    const list = await window.inkforge.listProjects();
    setProjects(list);
    if (project?.id === id) {
      if (list.length > 0) {
        const nextLoaded = await window.inkforge.loadProject(list[0].id);
        setProject(nextLoaded);
        latestProjectRef.current = nextLoaded;
        onProjectActivated(nextLoaded, 'delete');
      } else {
        setProject(null);
        latestProjectRef.current = null;
      }
    }
    showToast('作品已从本地删除');
  };

  return {
    projects,
    setProjects,
    project,
    setProject,
    saveState,
    setSaveState,
    saveError,
    lastSavedAt,
    setLastSavedAt,
    dirtyRef,
    latestProjectRef,
    persistProjectNow,
    scheduleAutoSave,
    flushPendingSave,
    mutateProject,
    applyBackgroundProjectPatch,
    selectProject,
    createProject,
    promoteQuickPlayBook,
    deleteProject,
    bootstrapProjects,
  };
}

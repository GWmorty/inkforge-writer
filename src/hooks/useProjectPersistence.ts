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

  const revision = useRef(0);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);

  const clearTimer = useCallback(() => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
  }, []);

  // 同一时间只写一个版本。等待期间产生的新修改由下一轮写入。
  const flushPendingSave = useCallback(async (): Promise<boolean> => {
    while (dirtyRef.current) {
      clearTimer();
      if (!inFlight.current) {
        const draft = latestProjectRef.current;
        if (!draft) return false;
        const version = revision.current;
        setSaveState('saving');
        inFlight.current = (async () => {
          try {
            const api = window.inkforge;
            if (!api) throw new Error('本地存储不可用');
            const summary = await api.saveProject(draft);
            setProjects((prev) => [summary, ...prev.filter((p) => p.id !== summary.id)]
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
            void api.recordWritingStats(draft.id, summary.wordCount).catch(() => undefined);
            if (version === revision.current && latestProjectRef.current === draft) {
              dirtyRef.current = false;
              setLastSavedAt(summary.updatedAt);
              setSaveState('saved');
              setSaveError(null);
              setSaveDialogOpen(false);
            }
            return true;
          } catch (err) {
            clearTimer();
            setSaveState('error');
            setSaveError(err instanceof Error ? err.message : String(err));
            setSaveDialogOpen(true);
            return false;
          }
        })().finally(() => { inFlight.current = null; });
      }
      if (!(await inFlight.current)) return false;
    }
    return true;
  }, [clearTimer]);

  const scheduleAutoSave = useCallback((next: ProjectData) => {
    latestProjectRef.current = next;
    revision.current++;
    dirtyRef.current = true;
    setSaveState('dirty');
    clearTimer();
    saveTimerRef.current = window.setTimeout(() => void flushPendingSave(), 500);
  }, [clearTimer, flushPendingSave]);

  const mutateProject = useCallback((updater: (prev: ProjectData) => ProjectData) => {
    const prev = latestProjectRef.current;
    if (!prev) return;
    const next = updater(prev);
    if (next === prev) return;
    scheduleAutoSave(next);
    setProject(next);
  }, [scheduleAutoSave]);

  // 切换作品与跨作品的“读出、修改、写回”必须有序，避免覆盖后台生成结果。
  const operations = useRef(Promise.resolve());
  const enqueue = useCallback(<T,>(operation: () => Promise<T>): Promise<T> => {
    const result = operations.current.then(operation);
    operations.current = result.then(() => undefined, () => undefined);
    return result;
  }, []);
  const flushForClose = useCallback(() => enqueue(flushPendingSave), [enqueue, flushPendingSave]);

  const applyBackgroundProjectPatch = useCallback<ProjectPatchApplier>(
    (targetProjectId, mutator, toastMessage) => enqueue(async () => {
      if (latestProjectRef.current?.id === targetProjectId) {
        mutateProject(mutator);
        if (!(await flushPendingSave())) throw new Error('后台修改尚未保存，请重试保存');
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
      } catch (err) {
        showToast('后台任务保存失败，请切回对应作品查看');
        throw err;
      }
    }),
    [enqueue, flushPendingSave, mutateProject, showToast]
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

  // 加载目标作品期间仍可能收到输入，需要再次检查当前草稿。
  const activate = async (next: ProjectData, via: 'select' | 'create' | 'promote') => {
    if (!(await flushPendingSave()) || dirtyRef.current) return false;
    latestProjectRef.current = next;
    setProject(next);
    setSaveState('saved');
    setSaveError(null);
    setLastSavedAt(next.updatedAt);
    onProjectActivated(next, via);
    return true;
  };

  const selectProject = (id: string) => enqueue(async () => {
    if (latestProjectRef.current?.id === id) return true;
    if (!window.inkforge || !(await flushPendingSave())) return false;
    try {
      const loaded = await window.inkforge.loadProject(id);
      if (!(await activate(loaded, 'select'))) return false;
      showToast(`已切换作品：${loaded.title}`);
      return true;
    } catch (err) {
      showToast(`无法打开作品：${String(err)}`);
      return false;
    }
  });

  const createProject = (input: CreateProjectInput) => enqueue(async () => {
    if (!window.inkforge || !(await flushPendingSave())) return false;
    try {
      const created = await window.inkforge.createProject(input);
      setProjects(await window.inkforge.listProjects());
      if (!(await activate(created, 'create'))) return false;
      showToast(`已创建新作品：${created.title}`);
      return true;
    } catch (err) {
      showToast(`创建作品失败：${String(err)}`);
      return false;
    }
  });

  const saveNewProject = (populated: ProjectData, via: 'create' | 'promote') => enqueue(async () => {
    if (!window.inkforge) return false;
    try {
      const summary = await window.inkforge.saveProject(populated);
      setProjects(await window.inkforge.listProjects());
      void window.inkforge.recordWritingStats(summary.id, summary.wordCount).catch(() => undefined);
      return activate({ ...populated, updatedAt: summary.updatedAt }, via);
    } catch (err) {
      showToast(`新作品保存失败：${String(err)}`);
      return false;
    }
  });

  const promoteQuickPlayBook = async (book: QuickPlayBook): Promise<string | null> => {
    if (!window.inkforge || !(await flushPendingSave())) return null;
    const created = await window.inkforge.createProject({
      title: book.title, kind: 'novel', description: book.synopsis,
    });
    const populated = applyQuickPlayBookToProject(created, book);
    if (!(await saveNewProject(populated, 'promote'))) return null;
    showToast(`已将《${book.title}》转为正式作品并打开，可继续深度创作`);
    return populated.id;
  };

  const deleteProject = (id: string) => enqueue(async () => {
    if (!window.inkforge) return;
    if (latestProjectRef.current?.id === id && !(await flushPendingSave())) return;
    await window.inkforge.deleteProject(id);
    const list = await window.inkforge.listProjects();
    setProjects(list);
    if (latestProjectRef.current?.id === id) {
      if (list.length > 0) {
        const nextLoaded = await window.inkforge.loadProject(list[0].id);
        setProject(nextLoaded);
        latestProjectRef.current = nextLoaded;
        setLastSavedAt(nextLoaded.updatedAt);
        onProjectActivated(nextLoaded, 'delete');
      } else {
        setProject(null);
        latestProjectRef.current = null;
      }
    }
    showToast('作品已从本地删除');
  });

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
    saveNewProject,
    saveDialogOpen,
    setSaveDialogOpen,
    scheduleAutoSave,
    flushPendingSave,
    flushForClose,
    mutateProject,
    applyBackgroundProjectPatch,
    selectProject,
    createProject,
    promoteQuickPlayBook,
    deleteProject,
    bootstrapProjects,
  };
}

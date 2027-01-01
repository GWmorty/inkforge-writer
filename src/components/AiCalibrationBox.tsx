import { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, MessageSquare, Square, Undo2 } from 'lucide-react';
import type { AiSettings } from '../types/ai';
import type { ProjectData } from '../types/models';
import {
  applyCalibrationToProject,
  buildCalibrationMessages,
  parseCalibrationOutput,
} from '../utils/bookAnalyzer';
import { runAiStreamOnce } from '../utils/streamRunner';
import { resolveTaskProfileId } from '../utils/taskProfiles';
import { AutoResizeTextarea } from './AutoResizeTextarea';

interface AiCalibrationBoxProps {
  project: ProjectData;
  aiSettings: AiSettings;
  onApplyCalibratedProject: (nextProject: ProjectData, explanation: string) => void;
}

export function AiCalibrationBox({
  project,
  aiSettings,
  onApplyCalibratedProject,
}: AiCalibrationBoxProps) {
  // Default collapsed so it NEVER blocks or crowds the content area above!
  const [expanded, setExpanded] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [running, setRunning] = useState(false);
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<ProjectData | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleCalibrate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!instruction.trim() || running) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setErrorMsg(null);
    setLastResult(null);

    const beforeSnapshot = project;
    const profileId = resolveTaskProfileId(
      aiSettings,
      'planning',
      aiSettings.analysisProfileId ?? aiSettings.activeProfileId ?? undefined
    );

    try {
      const res = await runAiStreamOnce({
        profileId,
        messages: buildCalibrationMessages(project, instruction),
        temperature: 0.25,
        maxTokens: 3200,
        signal: controller.signal,
      });

      if (res.aborted) return;

      const parsed = parseCalibrationOutput(res.content);
      const { nextProject, changeCount } = applyCalibrationToProject(project, parsed);
      if (changeCount === 0) {
        setLastResult(`模型已理解（未产生条目变更）：${parsed.explanation}`);
      } else {
        setUndoSnapshot(beforeSnapshot);
        onApplyCalibratedProject(nextProject, parsed.explanation);
        setLastResult(`已自动校准 ${changeCount} 项：${parsed.explanation}`);
        setInstruction('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  return (
    <div className={`calibration-box ${expanded ? 'expanded' : 'collapsed'}`}>
      <div className="calibration-head">
        <button
          type="button"
          className="calibration-toggle-btn"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          <MessageSquare size={13} />
          <span>AI 对话校准（一句话改设定 / 伏笔 / 大纲）</span>
          {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>

        {undoSnapshot && (
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => {
              onApplyCalibratedProject(undoSnapshot, '已撤销上次 AI 校准');
              setUndoSnapshot(null);
              setLastResult(null);
            }}
          >
            <Undo2 size={11} />
            <span>撤销</span>
          </button>
        )}
      </div>

      {expanded && (
        <>
          <form className="calibration-form" onSubmit={handleCalibrate}>
            <AutoResizeTextarea
              className="textarea-input-sm calibration-input"
              minRows={3}
              maxHeight={160}
              expandTitle="编辑 AI 智能纠偏指令"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="例如：林砚的性格不对，改成冷静腹黑；把第42章大纲改成他在渡口设局反杀；补充一条伏笔…"
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleCalibrate();
                }
              }}
            />
            <div className="calibration-actions">
              <span className="ai-shortcut-tip">Ctrl+Enter 发送 · 手动修改也自动保存</span>
              {running ? (
                <button
                  type="button"
                  className="btn-danger-sm"
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square size={11} />
                  <span>停止</span>
                </button>
              ) : (
                <button
                  type="submit"
                  className="btn-primary-sm"
                  disabled={!instruction.trim()}
                >
                  <span>AI 自动校准</span>
                </button>
              )}
            </div>
          </form>

          {running && (
            <div className="calibration-status">
              <Loader2 size={12} className="spin" />
              <span>正在按你的指令调整设定集、伏笔与大纲…</span>
            </div>
          )}

          {lastResult && <div className="calibration-ok">{lastResult}</div>}
          {errorMsg && <div className="inline-error">{errorMsg}</div>}
        </>
      )}
    </div>
  );
}

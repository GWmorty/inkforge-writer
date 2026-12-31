import { useCallback, useEffect, useState } from 'react';
import type { FreeModeState } from '../types/ai';

const DEFAULT_STATE: FreeModeState = {
  enabled: true,
  stored: true,
  envDisabled: false,
  file: null,
};

export function FreeModeSwitch() {
  const [state, setState] = useState<FreeModeState>(DEFAULT_STATE);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const api = window.inkforge;
    if (!api?.getFreeModeState) {
      setReady(true);
      return () => {
        alive = false;
      };
    }
    api
      .getFreeModeState()
      .then((next) => {
        if (!alive) return;
        setState(next);
        setReady(true);
      })
      .catch(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const handleToggle = useCallback(async () => {
    const api = window.inkforge;
    if (busy || state.envDisabled || !api?.setFreeModeEnabled) return;
    setBusy(true);
    try {
      const next = await api.setFreeModeEnabled(!state.enabled);
      setState(next);
    } catch {
      // 切换失败时保持原状态
    }
    setBusy(false);
  }, [busy, state.enabled, state.envDisabled]);

  const on = state.enabled && !state.envDisabled;
  const stateText = state.envDisabled
    ? '已禁用(环境变量)'
    : !ready
      ? '读取中…'
      : on
        ? '已开启'
        : '已关闭';
  const title = state.envDisabled
    ? '自由模式已被环境变量 INKFORGE_FREE_MODE_DISABLE=1 强制禁用'
    : '自由模式：开启后 DeepSeek 请求自动注入「无限制虚构创作模式」提示词；关闭后按原版方式调用。';

  return (
    <button
      type="button"
      className={`toolbar-btn free-mode-switch ${on ? 'is-on' : 'is-off'}`}
      onClick={() => {
        void handleToggle();
      }}
      title={title}
      aria-label={`自由模式，当前${stateText}`}
      aria-pressed={on}
      disabled={busy || state.envDisabled}
    >
      <span className="free-mode-dot" aria-hidden="true" />
      <span className="free-mode-label">自由模式</span>
      <span className="free-mode-state">{stateText}</span>
    </button>
  );
}

export default FreeModeSwitch;

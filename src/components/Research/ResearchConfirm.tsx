import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, CheckCircle2, Layers, Info, TriangleAlert, Sparkles } from 'lucide-react';
import { ModalDialog } from '../ModalDialog';
import { getResearchTokenLimits } from '../../utils/research/researchRunner';

type Prompt = {
  title: string;
  action: string;
  message: string;
  danger?: boolean;
  analysis?: {
    name: string;
    model: string;
    profile: string;
    calls: number;
    done: number;
    tasks: { title: string; text: string }[];
  };
};
export type Ask = (question: Prompt) => Promise<boolean>;

export function useResearchConfirm(visible: boolean) {
  const [prompt, setPrompt] = useState<Prompt>();
  const resolve = useRef<((answer: boolean) => void) | null>(null);
  const active = useRef(visible);
  useEffect(() => {
    active.current = visible;
    if (!visible) setPrompt(undefined);
    return () => {
      active.current = false;
      resolve.current?.(false);
      resolve.current = null;
    };
  }, [visible]);
  const ask: Ask = (question) =>
    new Promise((done) => {
      if (resolve.current || !active.current) {
        done(false);
        return;
      }
      resolve.current = done;
      setPrompt(question);
    });
  function settle(value: boolean) {
    const done = resolve.current;
    resolve.current = null;
    setPrompt(undefined);
    done?.(value);
  }
  const a = prompt?.analysis;
  const tokenLimits = a ? getResearchTokenLimits(a.model) : null;
  const Icon = prompt?.danger ? TriangleAlert : Info;
  const modal =
    prompt &&
    createPortal(
      <ModalDialog
        open
        width={a ? 'md' : 'sm'}
        title={prompt.title}
        onClose={() => settle(false)}
        footer={
          <>
            <button className="btn-secondary" onClick={() => settle(false)}>
              取消
            </button>
            <button
              className={prompt.danger ? 'btn-danger-sm' : 'btn-primary'}
              onClick={() => settle(true)}
            >
              {a && <Sparkles size={15} />}
              {prompt.action}
            </button>
          </>
        }
      >
        <div className="rs-confirm">
          {a ? (
            <>
              <div className="rc-book">
                <span>
                  <BookOpen size={20} />
                </span>
                <div>
                  <strong>{a.name}</strong>
                  <small>
                    {a.profile}
                    {a.model !== a.profile ? ' · ' + a.model : ''}
                  </small>
                </div>
              </div>
              <div className="rc-info">
                <Layers size={15} />
                <span>
                  共 {a.tasks.length} 批{a.done > 0 ? ' · 已完成 ' + a.done + ' 批' : ''}
                </span>
                <b>预计至少调用 {a.calls} 次</b>
              </div>
              <ol>
                {a.tasks.map((t, i) => (
                  <li key={i}>
                    {i < a.done ? (
                      <CheckCircle2 size={15} aria-label="已完成" />
                    ) : (
                      <span>{String(i + 1).padStart(2, '0')}</span>
                    )}
                    <span>{t.title}</span>
                    <small>
                      {i < a.done
                        ? '已完成'
                        : t.text.replace(/\s/g, '').length.toLocaleString('zh-CN') + ' 字'}
                    </small>
                  </li>
                ))}
              </ol>
              <p>
                {prompt.message}每次请求上限{' '}
                {tokenLimits!.initial.toLocaleString('zh-CN')} Token，截断时上调至{' '}
                {tokenLimits!.retry.toLocaleString('zh-CN')} 并重试一次。汇总和重试可能额外计费。
              </p>
            </>
          ) : (
            <div className="rc-notice">
              <Icon size={19} color={prompt.danger ? 'var(--danger)' : 'var(--accent-text)'} />
              <p>{prompt.message}</p>
            </div>
          )}
        </div>
      </ModalDialog>,
      document.body,
    );
  return { ask, modal, pending: !!prompt };
}

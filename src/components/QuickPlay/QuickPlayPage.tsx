import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  BookPlus,
  ChevronLeft,
  ChevronRight,
  Dices,
  Download,
  Flame,
  Info,
  Loader2,
  Moon,
  PanelLeft,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Type,
  Zap,
} from 'lucide-react';
import type { AiSettings } from '../../types/ai';
import { countTextWords } from '../../types/models';
import {
  getGenreOption,
  getLengthOption,
  QUICK_PLAY_GENRES,
  QUICK_PLAY_LENGTH_OPTIONS,
  QUICK_PLAY_MOOD_OPTIONS,
  QUICK_PLAY_PLOT_TWISTS,
  type QuickPlayBook,
  type QuickPlayGenreId,
  type QuickPlayInspirationMode,
  type QuickPlayLengthId,
  type QuickPlayMoodId,
} from '../../types/quickPlay';
import {
  createPendingQuickPlayBook,
  formatQuickPlayBookAsTxt,
  loadQuickPlayBooks,
  pickQuickPlayInspiration,
  planQuickPlayNextChapter,
  planQuickPlayOpening,
  saveQuickPlayBooks,
  streamQuickPlayChapter,
  streamQuickPlayFirstChapter,
} from '../../utils/quickPlayEngine';

interface QuickPlayPageProps {
  aiSettings: AiSettings;
  aiNeedsKey: boolean;
  fontSize: number;
  fontStyle: 'serif' | 'sans';
  onCycleFontSize: () => void;
  onToggleFontStyle: () => void;
  onOpenModelSettings: () => void;
  onPromoteToProject: (book: QuickPlayBook) => Promise<string | null>;
  onBackToEditor: () => void;
  onShowToast: (msg: string) => void;
}

const TWIST_ICONS = [Zap, Flame, Moon];

export function QuickPlayPage({
  aiSettings,
  aiNeedsKey,
  fontSize,
  fontStyle,
  onCycleFontSize,
  onToggleFontStyle,
  onOpenModelSettings,
  onPromoteToProject,
  onBackToEditor,
  onShowToast,
}: QuickPlayPageProps) {
  const [books, setBooks] = useState<QuickPlayBook[]>(() => loadQuickPlayBooks());
  const [activeBookId, setActiveBookId] = useState<string | null>(() => {
    const initial = loadQuickPlayBooks();
    return initial[0]?.id ?? null;
  });
  const [lobbyMode, setLobbyMode] = useState<boolean>(() => loadQuickPlayBooks().length === 0);
  const [showShelf, setShowShelf] = useState(true);
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);

  // Lobby selection state
  const [selectedGenre, setSelectedGenre] = useState<QuickPlayGenreId>('random');
  const [selectedMood, setSelectedMood] = useState<QuickPlayMoodId>('爽快上头');
  const [selectedLength, setSelectedLength] = useState<QuickPlayLengthId>('standard');
  const [inspirationMode, setInspirationMode] =
    useState<QuickPlayInspirationMode>('market_sample');
  const [seedHint, setSeedHint] = useState('');

  // Reader & generation state
  const [activeChapterIndex, setActiveChapterIndex] = useState(0);
  const [customDirection, setCustomDirection] = useState('');
  const [busyPhase, setBusyPhase] = useState<'idle' | 'planning' | 'chapter'>('idle');
  const [stageHint, setStageHint] = useState('');
  const [streamingChapterNo, setStreamingChapterNo] = useState<number | null>(null);
  const [streamingBookTitle, setStreamingBookTitle] = useState('');
  const [streamingSynopsis, setStreamingSynopsis] = useState('');
  const [streamingTitle, setStreamingTitle] = useState('');
  const [streamingContent, setStreamingContent] = useState('');
  const [reasoningChars, setReasoningChars] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [promoting, setPromoting] = useState(false);
  const [bgPlanningFor, setBgPlanningFor] = useState<{
    bookId: string;
    chapterNo: number;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bgPlanAbortRef = useRef<AbortController | null>(null);
  const readerScrollRef = useRef<HTMLDivElement | null>(null);
  const plannerProfileId = aiSettings.analysisProfileId || aiSettings.activeProfileId;

  const activeBook = useMemo(
    () => books.find((b) => b.id === activeBookId) ?? null,
    [books, activeBookId]
  );

  // Clamp chapter index when switching books
  useEffect(() => {
    if (!activeBook) {
      setActiveChapterIndex(0);
      return;
    }
    setActiveChapterIndex((prev) => {
      if (activeBook.chapters.length === 0) return 0;
      return Math.min(prev, activeBook.chapters.length - 1);
    });
  }, [activeBook]);

  // Persist books
  useEffect(() => {
    saveQuickPlayBooks(books);
  }, [books]);

  // Cleanup active streams on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      bgPlanAbortRef.current?.abort();
    };
  }, []);

  const updateBooks = useCallback(
    (updater: (prev: QuickPlayBook[]) => QuickPlayBook[]) => {
      setBooks((prev) => {
        const next = updater(prev);
        saveQuickPlayBooks(next);
        return next;
      });
    },
    []
  );

  const triggerBackgroundNextPlan = useCallback(
    (bookSnapshot: QuickPlayBook) => {
      if (aiNeedsKey || bookSnapshot.chapters.length === 0) return;
      const nextChapterNo = bookSnapshot.chapters.length + 1;
      if (
        bookSnapshot.nextChapterPlanForNo === nextChapterNo &&
        bookSnapshot.nextChapterPlan
      ) {
        return;
      }

      bgPlanAbortRef.current?.abort();
      const ac = new AbortController();
      bgPlanAbortRef.current = ac;
      setBgPlanningFor({ bookId: bookSnapshot.id, chapterNo: nextChapterNo });

      void planQuickPlayNextChapter({
        book: bookSnapshot,
        nextChapterNo,
        profileId: plannerProfileId,
        signal: ac.signal,
      })
        .then((planRes) => {
          if (ac.signal.aborted || !planRes?.nextChapterPlan) return;
          updateBooks((prev) =>
            prev.map((b) =>
              b.id === bookSnapshot.id && b.chapters.length === bookSnapshot.chapters.length
                ? {
                    ...b,
                    nextChapterPlan: planRes.nextChapterPlan,
                    nextChapterPlanForNo: nextChapterNo,
                    hiddenArc: planRes.hiddenArc || b.hiddenArc,
                  }
                : b
            )
          );
        })
        .catch(() => {
          // Silent background prefetch: never interrupt reading
        })
        .finally(() => {
          if (bgPlanAbortRef.current === ac) {
            bgPlanAbortRef.current = null;
            setBgPlanningFor(null);
          }
        });
    },
    [aiNeedsKey, plannerProfileId, updateBooks]
  );

  // Auto-prefetch next chapter plan while reading an existing book
  useEffect(() => {
    if (lobbyMode || busyPhase !== 'idle' || !activeBook || activeBook.chapters.length === 0) {
      return;
    }
    const nextNo = activeBook.chapters.length + 1;
    if (activeBook.nextChapterPlanForNo === nextNo && activeBook.nextChapterPlan) {
      return;
    }
    if (
      bgPlanningFor?.bookId === activeBook.id &&
      bgPlanningFor.chapterNo === nextNo
    ) {
      return;
    }
    triggerBackgroundNextPlan(activeBook);
  }, [activeBook, lobbyMode, busyPhase, bgPlanningFor, triggerBackgroundNextPlan]);

  const handleSelectGenre = (genreId: QuickPlayGenreId) => {
    setSelectedGenre(genreId);
    const opt = getGenreOption(genreId);
    setSelectedMood(opt.defaultMood);
  };

  const handleStopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const scrollReaderToTop = () => {
    readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRollNewBook = async () => {
    if (busyPhase !== 'idle') return;
    if (aiNeedsKey) {
      onShowToast('请先配置可用的 AI 模型与 API Key');
      onOpenModelSettings();
      return;
    }

    bgPlanAbortRef.current?.abort();
    bgPlanAbortRef.current = null;
    setBgPlanningFor(null);

    let workingBook = createPendingQuickPlayBook({
      genreId: selectedGenre,
      mood: selectedMood,
      lengthId: selectedLength,
      seedHint,
    });

    const ac = new AbortController();
    abortRef.current = ac;
    setErrorMsg(null);
    updateBooks((prev) => [workingBook, ...prev]);
    setActiveBookId(workingBook.id);
    setActiveChapterIndex(0);
    setLobbyMode(false);
    setShowInfoDrawer(false);
    setBusyPhase('planning');
    setStageHint('正在快速构思书名、开局与人物…');
    setStreamingChapterNo(1);
    setStreamingBookTitle(workingBook.title);
    setStreamingSynopsis('');
    setStreamingTitle('构思开篇中…');
    setStreamingContent('');
    setReasoningChars(0);

    try {
      // Stage 0: Lightweight market-sample inspiration (never blocks or fails the roll)
      if (inspirationMode === 'market_sample') {
        setStageHint('正在随机抽取一本热门作品作为灵感参考…');
        const excludeTitles = books
          .slice(0, 10)
          .map((b) => b.inspirationRef?.title ?? '')
          .filter(Boolean);
        const sampledRef = await pickQuickPlayInspiration({
          genreId: selectedGenre,
          excludeTitles,
          signal: ac.signal,
        });
        if (ac.signal.aborted) {
          updateBooks((prev) => prev.filter((b) => b.id !== workingBook.id));
          setActiveBookId(null);
          setLobbyMode(true);
          onShowToast('已取消生成');
          return;
        }
        if (sampledRef) {
          workingBook = { ...workingBook, inspirationRef: sampledRef };
          updateBooks((prev) =>
            prev.map((b) => (b.id === workingBook.id ? workingBook : b))
          );
          setStageHint(`已借势《${sampledRef.title}》看点灵感，正在原创构思…`);
        } else {
          setStageHint('未抽到匹配榜单样本，已切换纯 AI 原创构思…');
        }
      }

      // Stage 1: Lightweight plain-text planning (silently falls back if unavailable)
      let chapter1Plan: string | undefined;
      try {
        const opened = await planQuickPlayOpening({
          book: workingBook,
          profileId: plannerProfileId,
          signal: ac.signal,
        });
        if (ac.signal.aborted) {
          updateBooks((prev) => prev.filter((b) => b.id !== workingBook.id));
          setActiveBookId(null);
          setLobbyMode(true);
          onShowToast('已取消生成');
          return;
        }
        chapter1Plan = opened.chapter1Plan;
        workingBook = {
          ...workingBook,
          title: opened.bookTitle || workingBook.title,
          synopsis: opened.synopsis || workingBook.synopsis,
          worldSetting: opened.worldSetting || workingBook.worldSetting,
          hiddenArc: opened.hiddenArc || workingBook.hiddenArc,
        };
        setStreamingBookTitle(workingBook.title);
        setStreamingSynopsis(workingBook.synopsis);
        updateBooks((prev) =>
          prev.map((b) => (b.id === workingBook.id ? workingBook : b))
        );
      } catch {
        // Silent fallback: stream chapter 1 directly without blocking the user
        if (ac.signal.aborted) {
          updateBooks((prev) => prev.filter((b) => b.id !== workingBook.id));
          setActiveBookId(null);
          setLobbyMode(true);
          onShowToast('已取消生成');
          return;
        }
      }

      // Stage 2: Dedicated prose streaming (with auto cut-off repair)
      setBusyPhase('chapter');
      setStageHint('正在流式现写第一章正文…');
      setStreamingTitle('正在落笔…');

      const { bookTitle, synopsis, chapter, aborted } =
        await streamQuickPlayFirstChapter({
          book: workingBook,
          chapterPlan: chapter1Plan,
          profileId: aiSettings.activeProfileId,
          signal: ac.signal,
          onStageChange: (hint) => setStageHint(hint),
          onChunk: (parsed, reasoningDelta) => {
            setStreamingBookTitle(parsed.bookTitle);
            setStreamingSynopsis(parsed.synopsis);
            setStreamingTitle(parsed.chapterTitle);
            setStreamingContent(parsed.content);
            if (reasoningDelta) {
              setReasoningChars((c) => c + reasoningDelta.length);
            }
          },
        });

      if (chapter.content.trim()) {
        const finalizedBook: QuickPlayBook = {
          ...workingBook,
          title: bookTitle,
          synopsis,
          chapters: [chapter],
          updatedAt: new Date().toISOString(),
        };
        updateBooks((prev) =>
          prev.map((b) => (b.id === workingBook.id ? finalizedBook : b))
        );
        setActiveChapterIndex(0);
        if (aborted) {
          onShowToast('已停止生成，已保留当前已写正文');
        } else {
          onShowToast(`《${bookTitle}》第一章已出炉，后台开始构思第 2 章`);
          triggerBackgroundNextPlan(finalizedBook);
        }
      } else {
        updateBooks((prev) => prev.filter((b) => b.id !== workingBook.id));
        setActiveBookId(null);
        setLobbyMode(true);
        if (aborted) {
          onShowToast('已取消生成');
        }
      }
    } catch (err) {
      updateBooks((prev) => prev.filter((b) => b.id !== workingBook.id));
      setActiveBookId(null);
      setLobbyMode(true);
      if (!ac.signal.aborted) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(msg);
      }
    } finally {
      if (abortRef.current === ac) {
        abortRef.current = null;
      }
      setBusyPhase('idle');
      setStageHint('');
      setStreamingChapterNo(null);
      setStreamingBookTitle('');
      setStreamingSynopsis('');
      setStreamingTitle('');
      setStreamingContent('');
      setReasoningChars(0);
    }
  };

  const handleGenerateChapter = async (
    targetBook: QuickPlayBook,
    mode: 'next' | 'rewrite',
    directionOverride?: string
  ) => {
    if (busyPhase !== 'idle') return;
    if (aiNeedsKey) {
      onShowToast('请先配置可用的 AI 模型与 API Key');
      onOpenModelSettings();
      return;
    }

    const isRewrite = mode === 'rewrite' && targetBook.chapters.length > 0;
    const targetIndex = isRewrite ? activeChapterIndex : targetBook.chapters.length;
    const chapterNo = targetIndex + 1;
    const prevChapters = isRewrite
      ? targetBook.chapters.slice(0, targetIndex)
      : targetBook.chapters;
    const direction = (directionOverride ?? customDirection).trim();

    const usablePrePlan =
      !isRewrite &&
      !direction &&
      targetBook.nextChapterPlanForNo === chapterNo &&
      targetBook.nextChapterPlan
        ? targetBook.nextChapterPlan
        : undefined;

    bgPlanAbortRef.current?.abort();
    bgPlanAbortRef.current = null;
    setBgPlanningFor(null);

    const ac = new AbortController();
    abortRef.current = ac;
    setErrorMsg(null);
    setBusyPhase('chapter');
    setStageHint(
      usablePrePlan
        ? `已载入预构思剧情，正在现写第 ${chapterNo} 章…`
        : `正在流式现写第 ${chapterNo} 章…`
    );
    setStreamingChapterNo(chapterNo);
    setStreamingTitle(`第 ${chapterNo} 章构思中…`);
    setStreamingContent('');
    setReasoningChars(0);
    if (!isRewrite) {
      setCustomDirection('');
    }
    scrollReaderToTop();

    try {
      const { chapter, aborted } = await streamQuickPlayChapter({
        book: targetBook,
        chapterNo,
        chapterPlan: usablePrePlan,
        userDirection: direction || undefined,
        previousChapters: prevChapters,
        profileId: aiSettings.activeProfileId,
        signal: ac.signal,
        onStageChange: (hint) => setStageHint(hint),
        onChunk: (title, body, reasoningDelta) => {
          setStreamingTitle(title);
          setStreamingContent(body);
          if (reasoningDelta) {
            setReasoningChars((c) => c + reasoningDelta.length);
          }
        },
      });

      if (chapter.content.trim()) {
        const nextChapters = isRewrite
          ? targetBook.chapters.map((c, idx) => (idx === targetIndex ? chapter : c))
          : [...targetBook.chapters, chapter];
        const updatedBook: QuickPlayBook = {
          ...targetBook,
          chapters: nextChapters,
          nextChapterPlan:
            !isRewrite || targetIndex === targetBook.chapters.length - 1
              ? undefined
              : targetBook.nextChapterPlan,
          nextChapterPlanForNo:
            !isRewrite || targetIndex === targetBook.chapters.length - 1
              ? undefined
              : targetBook.nextChapterPlanForNo,
          updatedAt: new Date().toISOString(),
        };
        updateBooks((prev) =>
          prev.map((b) => (b.id === targetBook.id ? updatedBook : b))
        );
        setActiveChapterIndex(targetIndex);
        if (aborted) {
          onShowToast('已停止生成，已保留当前已写正文');
        } else {
          onShowToast(
            isRewrite
              ? `第 ${chapterNo} 章已重写完成`
              : `第 ${chapterNo} 章《${chapter.title}》已续写完成`
          );
          triggerBackgroundNextPlan(updatedBook);
        }
      } else if (aborted) {
        onShowToast('已取消生成');
      }
    } catch (err) {
      if (!ac.signal.aborted) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(msg);
      }
    } finally {
      if (abortRef.current === ac) {
        abortRef.current = null;
      }
      setBusyPhase('idle');
      setStageHint('');
      setStreamingChapterNo(null);
      setStreamingTitle('');
      setStreamingContent('');
      setReasoningChars(0);
    }
  };

  const handleDeleteBook = (bookId: string) => {
    if (busyPhase !== 'idle' && activeBookId === bookId) {
      handleStopGeneration();
    }
    const nextList = books.filter((b) => b.id !== bookId);
    setBooks(nextList);
    if (activeBookId === bookId) {
      const fallback = nextList[0] ?? null;
      setActiveBookId(fallback?.id ?? null);
      setActiveChapterIndex(0);
      if (!fallback) setLobbyMode(true);
    }
    onShowToast('已从我的书摊移除');
  };

  const handleExportBookTxt = async (book: QuickPlayBook) => {
    if (!window.inkforge) {
      onShowToast('当前环境不支持导出文件');
      return;
    }
    const content = formatQuickPlayBookAsTxt(book);
    const res = await window.inkforge.exportFile({
      defaultFileName: book.title,
      content,
      format: 'txt',
    });
    if (!res.canceled) {
      onShowToast(`已导出《${book.title}》到 ${res.filePath ?? '本地文件'}`);
    }
  };

  const handlePromoteBook = async (book: QuickPlayBook) => {
    if (promoting || busyPhase !== 'idle') return;
    setPromoting(true);
    try {
      const projectId = await onPromoteToProject(book);
      if (projectId) {
        updateBooks((prev) =>
          prev.map((b) =>
            b.id === book.id ? { ...b, promotedProjectId: projectId } : b
          )
        );
      }
    } finally {
      setPromoting(false);
    }
  };

  const isStreamingThisBook =
    (busyPhase === 'planning' || busyPhase === 'chapter') &&
    activeBook &&
    streamingChapterNo !== null;

  const displayedChapter =
    activeBook && !isStreamingThisBook
      ? activeBook.chapters[activeChapterIndex] ?? null
      : null;

  const displayedTitle = isStreamingThisBook
    ? streamingTitle || `第 ${streamingChapterNo} 章`
    : displayedChapter?.title ?? '';

  const displayedChapterNo = isStreamingThisBook
    ? streamingChapterNo ?? 1
    : displayedChapter?.chapterNo ?? 1;

  const displayedBody = isStreamingThisBook
    ? streamingContent
    : displayedChapter?.content ?? '';

  const displayedParagraphs = useMemo(
    () =>
      displayedBody
        .replace(/\r\n/g, '\n')
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean),
    [displayedBody]
  );

  const displayedWords = useMemo(
    () => countTextWords(displayedBody).total,
    [displayedBody]
  );

  const isLastChapter =
    Boolean(activeBook) &&
    activeBook!.chapters.length > 0 &&
    activeChapterIndex === activeBook!.chapters.length - 1;

  const selectedGenreOption = getGenreOption(selectedGenre);
  const selectedLengthOption = getLengthOption(selectedLength);

  return (
    <div className="quickplay-shell">
      {showShelf && (
        <aside className="quickplay-shelf" aria-label="我的书摊">
          <div className="quickplay-shelf-header">
            <div className="quickplay-shelf-title">
              <Dices size={15} />
              <span>我的书摊</span>
              <span className="quickplay-count-badge">{books.length}</span>
            </div>
            <button
              type="button"
              className="btn-primary-sm"
              disabled={busyPhase !== 'idle'}
              onClick={() => {
                setErrorMsg(null);
                setLobbyMode(true);
              }}
            >
              <Sparkles size={12} />
              <span>再耍一本</span>
            </button>
          </div>

          <div className="quickplay-shelf-list">
            {books.length === 0 ? (
              <div className="quickplay-shelf-empty">
                <Dices size={24} />
                <p>书摊还是空的</p>
                <span>在右侧选个类型，点「随便来一本」立刻开盲盒看小说～</span>
              </div>
            ) : (
              books.map((book) => {
                const isSelected = !lobbyMode && book.id === activeBookId;
                const totalWords = book.chapters.reduce(
                  (sum, ch) => sum + countTextWords(ch.content).total,
                  0
                );
                return (
                  <div
                    key={book.id}
                    className={`quickplay-book-card ${isSelected ? 'active' : ''}`}
                    onClick={() => {
                      if (busyPhase !== 'idle') return;
                      setActiveBookId(book.id);
                      setActiveChapterIndex(Math.max(0, book.chapters.length - 1));
                      setLobbyMode(false);
                      setErrorMsg(null);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && busyPhase === 'idle') {
                        setActiveBookId(book.id);
                        setActiveChapterIndex(Math.max(0, book.chapters.length - 1));
                        setLobbyMode(false);
                      }
                    }}
                  >
                    <div className="quickplay-book-card-top">
                      <span className="quickplay-book-card-title">{book.title}</span>
                      <button
                        type="button"
                        className="icon-btn-xs quickplay-book-del"
                        title="删除这本书"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteBook(book.id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div className="quickplay-book-card-meta">
                      <span className="quickplay-genre-tag">{book.genreLabel}</span>
                      <span>
                        {book.chapters.length} 章 · {totalWords.toLocaleString()} 字
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="quickplay-shelf-footer">
            <button
              type="button"
              className="btn-ghost-sm quickplay-back-btn"
              onClick={onBackToEditor}
            >
              <ArrowLeft size={13} />
              <span>返回正式写作台</span>
            </button>
          </div>
        </aside>
      )}

      <main className="quickplay-main">
        {/* Top bar inside QuickPlay */}
        <div className="quickplay-toolbar">
          <div className="quickplay-toolbar-left">
            <button
              type="button"
              className={`icon-btn ${showShelf ? 'active' : ''}`}
              onClick={() => setShowShelf((v) => !v)}
              title="展开/收起我的书摊"
            >
              <PanelLeft size={15} />
            </button>

            {!lobbyMode && activeBook ? (
              <>
                <button
                  type="button"
                  className="btn-secondary-sm"
                  disabled={busyPhase !== 'idle'}
                  onClick={() => {
                    setErrorMsg(null);
                    setLobbyMode(true);
                  }}
                >
                  <Dices size={13} />
                  <span>再耍一本</span>
                </button>

                {activeBook.chapters.length > 0 && (
                  <div className="quickplay-chapter-nav">
                    <button
                      type="button"
                      className="icon-btn-xs"
                      disabled={activeChapterIndex <= 0 || busyPhase !== 'idle'}
                      onClick={() => {
                        setActiveChapterIndex((i) => Math.max(0, i - 1));
                        scrollReaderToTop();
                      }}
                      title="上一章"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <select
                      className="quickplay-chapter-select"
                      value={activeChapterIndex}
                      disabled={busyPhase !== 'idle'}
                      onChange={(e) => {
                        setActiveChapterIndex(Number(e.target.value));
                        scrollReaderToTop();
                      }}
                      aria-label="选择章节"
                    >
                      {activeBook.chapters.map((ch, idx) => (
                        <option key={ch.id} value={idx}>
                          第 {ch.chapterNo} 章 · {ch.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="icon-btn-xs"
                      disabled={
                        activeChapterIndex >= activeBook.chapters.length - 1 ||
                        busyPhase !== 'idle'
                      }
                      onClick={() => {
                        setActiveChapterIndex((i) =>
                          Math.min(activeBook.chapters.length - 1, i + 1)
                        );
                        scrollReaderToTop();
                      }}
                      title="下一章"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </>
            ) : (
              <span className="quickplay-toolbar-label">
                🎲 随便来一本 · 随机盲盒小说工坊
              </span>
            )}
          </div>

          <div className="quickplay-toolbar-right">
            {!lobbyMode && activeBook && (
              <>
                <button
                  type="button"
                  className={`notes-toggle-btn ${showInfoDrawer ? 'active' : ''}`}
                  onClick={() => setShowInfoDrawer((v) => !v)}
                  title="查看这本书的主角、配角与世界观设定"
                >
                  <Info size={13} />
                  <span>本书档案</span>
                </button>
                <button
                  type="button"
                  className="notes-toggle-btn"
                  onClick={onCycleFontSize}
                  title="切换阅读字号"
                >
                  <Type size={13} />
                  <span>{fontSize}px</span>
                </button>
                <button
                  type="button"
                  className="notes-toggle-btn"
                  onClick={onToggleFontStyle}
                  title="切换字体（宋体 / 雅黑）"
                >
                  <span>{fontStyle === 'serif' ? '宋体' : '雅黑'}</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary-sm"
                  disabled={activeBook.chapters.length === 0 || busyPhase !== 'idle'}
                  onClick={() => void handleExportBookTxt(activeBook)}
                  title="导出已生成的全部章节为 TXT"
                >
                  <Download size={13} />
                  <span>导出 TXT</span>
                </button>
                <button
                  type="button"
                  className="btn-primary-sm"
                  disabled={
                    activeBook.chapters.length === 0 ||
                    busyPhase !== 'idle' ||
                    promoting
                  }
                  onClick={() => void handlePromoteBook(activeBook)}
                  title="把这本书连同设定与章节导入墨枢正式作品库，进入写作台继续精写"
                >
                  <BookPlus size={13} />
                  <span>
                    {promoting
                      ? '转存中…'
                      : activeBook.promotedProjectId
                        ? '再存一份正式作品'
                        : '转为正式作品'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Main Scroll Area */}
        <div className="quickplay-scroll" ref={readerScrollRef}>
          {errorMsg && (
            <div className="quickplay-error-banner">
              <span>{errorMsg}</span>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => setErrorMsg(null)}
              >
                关闭
              </button>
            </div>
          )}

          {lobbyMode || !activeBook ? (
            /* ========== LOBBY VIEW ========== */
            <div className="quickplay-lobby">
              <div className="quickplay-hero">
                <div className="quickplay-hero-badge">
                  <Dices size={14} />
                  <span>趣味模式 · 傻瓜式一键开看</span>
                </div>
                <h1 className="quickplay-hero-title">今天想耍一本什么小说？</h1>
                <p className="quickplay-hero-sub">
                  选个喜欢的分类（或直接盲盒全随机），点一下立刻流式开写第一章，边写边看，看完直接点「接着看下一章」无限追更。
                </p>
              </div>

              <section className="quickplay-section">
                    <div className="quickplay-section-label">
                      <span>第一步：挑个小说类型（参考主流网文与出版文学分类）</span>
                    </div>
                    <div className="quickplay-genre-grid">
                      {QUICK_PLAY_GENRES.map((genre) => {
                        const isActive = selectedGenre === genre.id;
                        return (
                          <button
                            key={genre.id}
                            type="button"
                            className={`quickplay-genre-card ${isActive ? 'active' : ''} ${
                              genre.id === 'random' ? 'is-random' : ''
                            }`}
                            onClick={() => handleSelectGenre(genre.id)}
                          >
                            <div className="quickplay-genre-card-head">
                              <span className="quickplay-genre-card-name">
                                {genre.id === 'random' ? '🎲 ' : ''}
                                {genre.label}
                              </span>
                              {isActive && (
                                <span className="quickplay-genre-check">已选</span>
                              )}
                            </div>
                            <div className="quickplay-genre-card-desc">
                              {genre.tagline}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section className="quickplay-section quickplay-options-row">
                    <div className="quickplay-option-group">
                      <span className="quickplay-option-label">阅读风味</span>
                      <div className="quickplay-pills">
                        {QUICK_PLAY_MOOD_OPTIONS.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            className={`quickplay-pill ${
                              selectedMood === m.id ? 'active' : ''
                            }`}
                            title={m.desc}
                            onClick={() => setSelectedMood(m.id)}
                          >
                            {m.id}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="quickplay-option-group">
                      <span className="quickplay-option-label">每章篇幅</span>
                      <div className="quickplay-pills">
                        {QUICK_PLAY_LENGTH_OPTIONS.map((l) => (
                          <button
                            key={l.id}
                            type="button"
                            className={`quickplay-pill ${
                              selectedLength === l.id ? 'active' : ''
                            }`}
                            title={l.desc}
                            onClick={() => setSelectedLength(l.id)}
                          >
                            {l.label} (~{l.targetWords}字)
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="quickplay-option-group">
                      <span className="quickplay-option-label">灵感来源</span>
                      <div className="quickplay-pills">
                        <button
                          type="button"
                          className={`quickplay-pill ${
                            inspirationMode === 'market_sample' ? 'active' : ''
                          }`}
                          title="从本地选材库或公开榜单随机抽 1 本参考其题材看点与简介（无需拆三章），100% 全新原创开书"
                          onClick={() => setInspirationMode('market_sample')}
                        >
                          抽一本热书做灵感
                        </button>
                        <button
                          type="button"
                          className={`quickplay-pill ${
                            inspirationMode === 'pure_ai' ? 'active' : ''
                          }`}
                          title="不参考外部书目，完全由 AI 自由构思"
                          onClick={() => setInspirationMode('pure_ai')}
                        >
                          纯 AI 自由脑洞
                        </button>
                      </div>
                    </div>
                  </section>

                  <section className="quickplay-section">
                    <div className="quickplay-seed-box">
                      <input
                        type="text"
                        className="quickplay-seed-input"
                        value={seedHint}
                        onChange={(e) => setSeedHint(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            void handleRollNewBook();
                          }
                        }}
                        placeholder="可选加点私货脑洞（留空则完全随机，例如：主角是个修表匠 / 发生在暴雨夜的绿皮火车上…）"
                      />
                      <button
                        type="button"
                        className="quickplay-roll-btn"
                        onClick={() => void handleRollNewBook()}
                      >
                        <Dices size={18} />
                        <span>随便来一本！</span>
                      </button>
                    </div>
                    <div className="quickplay-seed-hint">
                      当前配置：{selectedGenreOption.label} · {selectedMood} ·{' '}
                      {selectedLengthOption.desc}
                      {aiNeedsKey && (
                        <button
                          type="button"
                          className="quickplay-inline-link"
                          onClick={onOpenModelSettings}
                        >
                          （尚未配置 AI 模型，点此设置）
                        </button>
                      )}
                    </div>
                  </section>
            </div>
          ) : (
            /* ========== READER VIEW ========== */
            <div className="quickplay-reader">
              {/* Collapsible Book Bible Info Drawer */}
              {showInfoDrawer && (
                <div className="quickplay-info-drawer">
                  <div className="quickplay-info-grid">
                    <div className="quickplay-info-block">
                      <h4>
                        <BookOpen size={13} /> 本书风格与背景
                      </h4>
                      <p>
                        {activeBook.worldSetting ||
                          `${activeBook.genreLabel} · ${activeBook.subGenre}（${activeBook.mood}）`}
                      </p>
                      {activeBook.seedHint && (
                        <p className="quickplay-info-muted">
                          初始脑洞：{activeBook.seedHint}
                        </p>
                      )}
                      {activeBook.inspirationRef && (
                        <p className="quickplay-info-muted">
                          灵感参考：《{activeBook.inspirationRef.title}》（
                          {[activeBook.inspirationRef.platform, activeBook.inspirationRef.genre]
                            .filter(Boolean)
                            .join(' · ')}
                          ）{activeBook.inspirationRef.intro ? `：${activeBook.inspirationRef.intro}` : ''}
                        </p>
                      )}
                      {activeBook.narrativeVoice && (
                        <p className="quickplay-info-muted">
                          文风指引：{activeBook.narrativeVoice}
                        </p>
                      )}
                    </div>
                    {(activeBook.protagonist.name ||
                      activeBook.supportingCast.length > 0) && (
                      <div className="quickplay-info-block">
                        <h4>主要人物</h4>
                        <ul className="quickplay-cast-list">
                          {activeBook.protagonist.name && (
                            <li>
                              <strong>{activeBook.protagonist.name}</strong>
                              {activeBook.protagonist.role
                                ? `（${activeBook.protagonist.role}）`
                                : ''}
                              ：{activeBook.protagonist.trait}
                            </li>
                          )}
                          {activeBook.supportingCast.map((c, i) => (
                            <li key={i}>
                              <strong>{c.name}</strong>
                              {c.role ? `（${c.role}）` : ''}：{c.trait}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Cover Card shown on Chapter 1 or when empty */}
              {(activeChapterIndex === 0 ||
                (isStreamingThisBook && streamingChapterNo === 1)) && (
                <div className="quickplay-cover-card">
                  <div className="quickplay-cover-badges">
                    <span className="quickplay-badge-accent">
                      {activeBook.genreLabel}
                    </span>
                    <span className="quickplay-badge-sub">
                      {activeBook.subGenre}
                    </span>
                    <span className="quickplay-badge-sub">{activeBook.mood}</span>
                    {activeBook.inspirationRef && (
                      <span
                        className="quickplay-badge-sub"
                        title="仅借鉴该作品的核心看点结构与开局节奏，书名、人物与情节均全新原创"
                      >
                        灵感源自：《{activeBook.inspirationRef.title}》（仅借看点与节奏 · 全新原创）
                      </span>
                    )}
                  </div>
                  <h1 className="quickplay-book-title">
                    《
                    {isStreamingThisBook && streamingChapterNo === 1 && streamingBookTitle
                      ? streamingBookTitle
                      : activeBook.title}
                    》
                  </h1>
                  {activeBook.tagline && (
                    <div className="quickplay-book-tagline">
                      “{activeBook.tagline}”
                    </div>
                  )}
                  {(isStreamingThisBook && streamingChapterNo === 1
                    ? streamingSynopsis
                    : activeBook.synopsis) && (
                    <p className="quickplay-book-synopsis">
                      {isStreamingThisBook && streamingChapterNo === 1
                        ? streamingSynopsis
                        : activeBook.synopsis}
                    </p>
                  )}
                </div>
              )}

              {/* Chapter Article */}
              <article className="quickplay-article">
                <header className="quickplay-chapter-header">
                  <h2>
                    第 {displayedChapterNo} 章 · {displayedTitle}
                  </h2>
                  <div className="quickplay-chapter-meta">
                    <span>本章 {displayedWords.toLocaleString()} 字</span>
                    {isStreamingThisBook && (
                      <span className="quickplay-streaming-pill">
                        <Loader2 size={12} className="spin" />
                        <span>
                          {busyPhase === 'planning'
                            ? stageHint || '正在快速构思开局…'
                            : displayedWords === 0 && reasoningChars > 0
                              ? `正在构思细节（已思考 ${reasoningChars} 字）…`
                              : stageHint || '正在流式现写中…'}
                        </span>
                      </span>
                    )}
                    {!isStreamingThisBook && displayedChapter?.directionUsed && (
                      <span className="quickplay-direction-tag">
                        点播走向：{displayedChapter.directionUsed}
                      </span>
                    )}
                  </div>
                </header>

                <div
                  className={`quickplay-prose font-${fontStyle}`}
                  style={{ fontSize: `${fontSize}px` }}
                >
                  {displayedParagraphs.length === 0 && isStreamingThisBook ? (
                    <div className="quickplay-prose-loading">
                      <Loader2 size={20} className="spin" />
                      <span>
                        {busyPhase === 'planning'
                          ? stageHint || '正在快速构思书名、开局与人物…'
                          : reasoningChars > 0
                            ? `正在构思场景与对白（已思考 ${reasoningChars} 字）…`
                            : stageHint || '正在落笔，马上就好…'}
                      </span>
                    </div>
                  ) : displayedParagraphs.length === 0 ? (
                    <div className="quickplay-prose-empty">
                      <p>这一章还没有生成正文</p>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => void handleGenerateChapter(activeBook, 'next')}
                      >
                        <Play size={14} />
                        <span>立即生成第一章</span>
                      </button>
                    </div>
                  ) : (
                    displayedParagraphs.map((para, idx) => (
                      <p key={idx}>{para}</p>
                    ))
                  )}
                  {isStreamingThisBook && displayedParagraphs.length > 0 && (
                    <span className="quickplay-cursor" aria-hidden="true" />
                  )}
                </div>
              </article>

              {/* Bottom Action Bar */}
              <div className="quickplay-bottom-bar">
                {isStreamingThisBook ? (
                  <div className="quickplay-streaming-footer">
                    <span>
                      {busyPhase === 'planning'
                        ? stageHint || '正在快速构思开局脑洞…'
                        : stageHint && stageHint.includes('截断')
                          ? stageHint
                          : `正在现写第 ${streamingChapterNo} 章（已写 ${displayedWords.toLocaleString()} 字）…`}
                    </span>
                    <button
                      type="button"
                      className="btn-danger-sm"
                      onClick={handleStopGeneration}
                    >
                      <Square size={12} />
                      <span>停止生成</span>
                    </button>
                  </div>
                ) : activeBook.chapters.length === 0 ? null : !isLastChapter ? (
                  <div className="quickplay-pager-footer">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={activeChapterIndex <= 0}
                      onClick={() => {
                        setActiveChapterIndex((i) => Math.max(0, i - 1));
                        scrollReaderToTop();
                      }}
                    >
                      <ChevronLeft size={15} />
                      <span>上一章</span>
                    </button>
                    <button
                      type="button"
                      className="btn-primary quickplay-next-btn"
                      onClick={() => {
                        setActiveChapterIndex((i) =>
                          Math.min(activeBook.chapters.length - 1, i + 1)
                        );
                        scrollReaderToTop();
                      }}
                    >
                      <span>翻到下一章（第 {activeChapterIndex + 2} 章）</span>
                      <ChevronRight size={15} />
                    </button>
                  </div>
                ) : (
                  <div className="quickplay-continue-box">
                    {(() => {
                      const nextNo = activeBook.chapters.length + 1;
                      const isPrefetched =
                        activeBook.nextChapterPlanForNo === nextNo &&
                        Boolean(activeBook.nextChapterPlan);
                      const isPrefetching =
                        bgPlanningFor?.bookId === activeBook.id &&
                        bgPlanningFor.chapterNo === nextNo;
                      if (!isPrefetched && !isPrefetching) return null;
                      return (
                        <div className="quickplay-chapter-meta">
                          {isPrefetched ? (
                            <span
                              className="quickplay-streaming-pill"
                              title={activeBook.nextChapterPlan}
                            >
                              <Sparkles size={12} />
                              <span>后台已构思好第 {nextNo} 章剧情，点一下即写</span>
                            </span>
                          ) : (
                            <span className="quickplay-direction-tag">
                              <Loader2 size={11} className="spin" /> 后台正在构思第{' '}
                              {nextNo} 章剧情…
                            </span>
                          )}
                        </div>
                      );
                    })()}
                    <div className="quickplay-continue-primary">
                      <button
                        type="button"
                        className="quickplay-continue-main-btn"
                        onClick={() => void handleGenerateChapter(activeBook, 'next')}
                      >
                        <Play size={16} />
                        <span>接着看第 {activeBook.chapters.length + 1} 章</span>
                      </button>

                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() =>
                          void handleGenerateChapter(activeBook, 'rewrite')
                        }
                        title="对这一章不满意？按原设定重新写一遍"
                      >
                        <RefreshCw size={14} />
                        <span>重写本章</span>
                      </button>
                    </div>

                    <div className="quickplay-twists-row">
                      <span className="quickplay-twists-label">或点播走向：</span>
                      {QUICK_PLAY_PLOT_TWISTS.map((tw, idx) => {
                        const Icon = TWIST_ICONS[idx] ?? Sparkles;
                        return (
                          <button
                            key={tw.id}
                            type="button"
                            className="quickplay-twist-btn"
                            onClick={() =>
                              void handleGenerateChapter(
                                activeBook,
                                'next',
                                tw.prompt
                              )
                            }
                          >
                            <Icon size={13} />
                            <span>{tw.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="quickplay-custom-dir-row">
                      <input
                        type="text"
                        className="quickplay-custom-dir-input"
                        value={customDirection}
                        onChange={(e) => setCustomDirection(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            void handleGenerateChapter(activeBook, 'next');
                          }
                        }}
                        placeholder="想看后面发生什么？（留空顺着写，比如：让神秘师姐突然现身 / 主角发现惊人秘密…）"
                      />
                      <button
                        type="button"
                        className="btn-secondary-sm"
                        onClick={() => void handleGenerateChapter(activeBook, 'next')}
                      >
                        <Send size={13} />
                        <span>按此续看</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

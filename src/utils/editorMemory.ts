import { readLocalPref } from './appHelpers';

export interface EditorPosition {
  cursor: number;
  scrollTop: number;
  paneScrollTop: number;
}

type EditorPositionMap = Record<string, EditorPosition>;

const STORAGE_KEY = 'inkforge.editorPos.v1';
const MAX_ENTRIES = 200;

function positionKey(projectId: string, chapterId: string): string {
  return `${projectId}:${chapterId}`;
}

export function loadEditorPositions(): EditorPositionMap {
  const raw = readLocalPref<EditorPositionMap>(STORAGE_KEY, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw;
}

export function saveEditorPosition(
  projectId: string,
  chapterId: string,
  pos: EditorPosition
): void {
  if (!projectId || !chapterId) return;
  try {
    const map = loadEditorPositions();
    const key = positionKey(projectId, chapterId);
    if (key in map) delete map[key];
    map[key] = {
      cursor: Math.max(0, Math.floor(Number(pos.cursor) || 0)),
      scrollTop: Math.max(0, Number(pos.scrollTop) || 0),
      paneScrollTop: Math.max(0, Number(pos.paneScrollTop) || 0),
    };
    const keys = Object.keys(map);
    if (keys.length > MAX_ENTRIES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_ENTRIES)) {
        delete map[oldKey];
      }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function getEditorPosition(
  projectId: string,
  chapterId: string
): EditorPosition | null {
  if (!projectId || !chapterId) return null;
  const map = loadEditorPositions();
  const found = map[positionKey(projectId, chapterId)];
  return found ?? null;
}

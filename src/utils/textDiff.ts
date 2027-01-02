export type DiffLineType = 'equal' | 'add' | 'del';

export interface DiffLine {
  type: DiffLineType;
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffSkipMarker {
  type: 'skip';
  count: number;
}

export type DisplayDiffItem = DiffLine | DiffSkipMarker;

export interface DiffSummary {
  lines: DiffLine[];
  added: number;
  removed: number;
}

const MAX_LCS_CELLS = 2_000_000;

function splitLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, '\n').split('\n');
}

/**
 * 计算按行 Diff：以 oldText（当前正文）→ newText（目标快照）为方向。
 * - `add` 表示恢复快照后会补回的行
 * - `del` 表示恢复快照后会移除的行
 */
export function computeLineDiff(oldText: string, newText: string): DiffSummary {
  const a = splitLines(oldText);
  const b = splitLines(newText);

  // 裁剪公共前缀
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }

  // 裁剪公共后缀
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);

  const lines: DiffLine[] = [];
  for (let i = 0; i < prefix; i += 1) {
    lines.push({ type: 'equal', text: a[i], oldLine: i + 1, newLine: i + 1 });
  }

  let added = 0;
  let removed = 0;

  if (midA.length === 0 && midB.length === 0) {
    // 无差异
  } else if (midA.length === 0) {
    for (let j = 0; j < midB.length; j += 1) {
      lines.push({ type: 'add', text: midB[j], newLine: prefix + j + 1 });
      added += 1;
    }
  } else if (midB.length === 0) {
    for (let i = 0; i < midA.length; i += 1) {
      lines.push({ type: 'del', text: midA[i], oldLine: prefix + i + 1 });
      removed += 1;
    }
  } else if (midA.length * midB.length <= MAX_LCS_CELLS) {
    // 标准 LCS 动态规划
    const m = midA.length;
    const n = midB.length;
    const dp = new Int32Array((m + 1) * (n + 1));
    const stride = n + 1;

    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midA[i] === midB[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        lines.push({
          type: 'equal',
          text: midA[i],
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        lines.push({ type: 'del', text: midA[i], oldLine: prefix + i + 1 });
        removed += 1;
        i += 1;
      } else {
        lines.push({ type: 'add', text: midB[j], newLine: prefix + j + 1 });
        added += 1;
        j += 1;
      }
    }
    while (i < m) {
      lines.push({ type: 'del', text: midA[i], oldLine: prefix + i + 1 });
      removed += 1;
      i += 1;
    }
    while (j < n) {
      lines.push({ type: 'add', text: midB[j], newLine: prefix + j + 1 });
      added += 1;
      j += 1;
    }
  } else {
    // 大文档退化策略：按局部前瞻窗口同步，避免阻塞主线程
    const indexMap = new Map<string, number[]>();
    for (let j = 0; j < midB.length; j += 1) {
      const key = midB[j];
      const bucket = indexMap.get(key);
      if (bucket) {
        if (bucket.length < 32) bucket.push(j);
      } else {
        indexMap.set(key, [j]);
      }
    }

    let i = 0;
    let j = 0;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        lines.push({
          type: 'equal',
          text: midA[i],
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        });
        i += 1;
        j += 1;
        continue;
      }
      const candidates = indexMap.get(midA[i]) ?? [];
      const nextB = candidates.find((pos) => pos >= j && pos - j <= 16);
      if (nextB !== undefined) {
        while (j < nextB) {
          lines.push({ type: 'add', text: midB[j], newLine: prefix + j + 1 });
          added += 1;
          j += 1;
        }
      } else {
        lines.push({ type: 'del', text: midA[i], oldLine: prefix + i + 1 });
        removed += 1;
        i += 1;
      }
    }
    while (i < midA.length) {
      lines.push({ type: 'del', text: midA[i], oldLine: prefix + i + 1 });
      removed += 1;
      i += 1;
    }
    while (j < midB.length) {
      lines.push({ type: 'add', text: midB[j], newLine: prefix + j + 1 });
      added += 1;
      j += 1;
    }
  }

  for (let s = 0; s < suffix; s += 1) {
    const oldIdx = a.length - suffix + s;
    const newIdx = b.length - suffix + s;
    lines.push({
      type: 'equal',
      text: a[oldIdx],
      oldLine: oldIdx + 1,
      newLine: newIdx + 1,
    });
  }

  return { lines, added, removed };
}

/**
 * 折叠未变化的连续行，仅保留差异行及其上下各 `contextLines` 行上下文。
 */
export function collapseEqualLines(lines: DiffLine[], contextLines = 2): DisplayDiffItem[] {
  if (lines.length === 0) return [];
  const keep = new Uint8Array(lines.length);
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].type !== 'equal') {
      const start = Math.max(0, i - contextLines);
      const end = Math.min(lines.length - 1, i + contextLines);
      for (let k = start; k <= end; k += 1) {
        keep[k] = 1;
      }
    }
  }

  const out: DisplayDiffItem[] = [];
  let skipCount = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (keep[i]) {
      if (skipCount > 0) {
        out.push({ type: 'skip', count: skipCount });
        skipCount = 0;
      }
      out.push(lines[i]);
    } else {
      skipCount += 1;
    }
  }
  if (skipCount > 0) {
    out.push({ type: 'skip', count: skipCount });
  }
  return out;
}

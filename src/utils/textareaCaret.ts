export interface CaretCoordinates {
  top: number;
  left: number;
  height: number;
}

/**
 * 经典「镜像 div」算法：计算 textarea 内指定字符偏移量在文本框坐标系中的位置。
 * 返回相对 textarea 左上角（含边框/内边距）的坐标；失败时返回 null。
 */
export function getCaretCoordinates(
  textarea: HTMLTextAreaElement,
  position: number
): CaretCoordinates | null {
  try {
    if (!textarea || !textarea.isConnected) return null;

    const computed = window.getComputedStyle(textarea);
    const div = document.createElement('div');
    const style = div.style;

    style.position = 'absolute';
    style.visibility = 'hidden';
    style.top = '0';
    style.left = '-9999px';
    style.whiteSpace = 'pre-wrap';
    style.wordWrap = 'break-word';
    style.overflowWrap = 'break-word';
    style.overflow = 'hidden';

    const copyProps: string[] = [
      'direction',
      'boxSizing',
      'width',
      'height',
      'overflowX',
      'overflowY',
      'borderTopWidth',
      'borderRightWidth',
      'borderBottomWidth',
      'borderLeftWidth',
      'borderStyle',
      'borderColor',
      'paddingTop',
      'paddingRight',
      'paddingBottom',
      'paddingLeft',
      'fontStyle',
      'fontVariant',
      'fontWeight',
      'fontStretch',
      'fontSize',
      'fontSizeAdjust',
      'lineHeight',
      'fontFamily',
      'textAlign',
      'textTransform',
      'textIndent',
      'textDecoration',
      'letterSpacing',
      'wordSpacing',
      'tabSize',
    ];

    for (const prop of copyProps) {
      const value = (computed as unknown as Record<string, string>)[prop];
      if (typeof value === 'string') {
        (style as unknown as Record<string, string>)[prop] = value;
      }
    }

    // 镜像 div 与 textarea 同宽（border-box 时对齐内部换行宽度）
    style.width = `${textarea.offsetWidth}px`;
    style.height = 'auto';

    div.textContent = textarea.value.substring(0, position);
    const span = document.createElement('span');
    const rest = textarea.value.substring(position);
    span.textContent = rest.length > 0 ? rest.substring(0, 1) : '.';
    if (span.textContent === '\n') {
      span.textContent = '.';
      // 行尾换行符：用一个零宽占位点测量，位置落在当前行末尾
      span.style.display = 'inline-block';
      span.style.width = '0';
      span.style.overflow = 'hidden';
    }
    div.appendChild(span);
    document.body.appendChild(div);

    const coords: CaretCoordinates = {
      top: span.offsetTop + (parseFloat(computed.borderTopWidth) || 0),
      left: span.offsetLeft + (parseFloat(computed.borderLeftWidth) || 0),
      height: span.offsetHeight || parseFloat(computed.lineHeight) || 24,
    };

    document.body.removeChild(div);
    return coords;
  } catch {
    return null;
  }
}

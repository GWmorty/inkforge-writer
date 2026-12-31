export interface Book {
  platform: string;
  board: string;
  rank: number;
  title: string;
  author: string;
  genre: string;
  tags: string;
  heat: string;
  words: string;
  intro: string;
  status: string;
  url: string;
}
export interface Topic {
  title: string;
  idea: string;
  genre: string;
  tags: string;
  evidence: string;
  risk: string;
}
export interface Part {
  title: string;
  report: string;
  emotion: number;
  hook: string;
  payoff: string;
  clues: string;
  anchor: string;
  opening?: {
    start: string;
    conflict: string;
    conflictQuote: string;
    promise: string;
    turns: string[];
    questions: string[];
    technique: string;
  };
}
export interface Study {
  id: string;
  name: string;
  date: string;
  short: boolean;
  mode: '扫榜' | '简介' | '黄金三章' | '深度拆书' | '作品' | '选题';
  books: Book[];
  topics: Topic[];
  parts: Part[];
  report: string;
  source: string;
  brief: string;
  scope: string;
  chapterCount?: number;
  origin?: string;
  complete: boolean;
  model: string;
}
export type Summary = Pick<Study, 'id' | 'name' | 'date' | 'mode' | 'complete' | 'short'>;
export type Operation =
  | 'list'
  | 'load'
  | 'save'
  | 'delete'
  | 'collect'
  | 'stop'
  | 'reader'
  | 'trial';
export interface ResearchBridge {
  research: (op: Operation, value?: Study | string) => Promise<unknown>;
}
export function fresh(mode: Study['mode'], short = false): Study {
  return {
    mode,
    short,
    id: crypto.randomUUID(),
    date: new Date().toISOString(),
    name: '',
    books: [],
    topics: [],
    parts: [],
    report: '',
    source: '',
    brief: '',
    scope: '',
    complete: false,
    model: '',
  };
}
export const boards: Record<string, string> = {
  '起点 · 畅销榜': 'https://www.qidian.com/rank/hotsales/',
  '起点 · 月票榜': 'https://www.qidian.com/rank/yuepiao/',
  '起点 · 新书榜': 'https://www.qidian.com/rank/newsign/',
  '番茄 · 男频阅读榜（西方奇幻）': 'https://fanqienovel.com/rank/1_2_1141',
  '番茄 · 女频阅读榜（古风世情）': 'https://fanqienovel.com/rank/0_2_1139',
  '番茄 · 男频新书榜（西方奇幻）': 'https://fanqienovel.com/rank/1_1_1141',
  '番茄 · 女频新书榜（古风世情）': 'https://fanqienovel.com/rank/0_1_1139',
  '七猫 · 排行页': 'https://www.qimao.com/paihang',
  '七猫 · 新书库': 'https://www.qimao.com/shuku/a-a-a-1-1-a-0-click-1/',
  '晋江 · 收入金榜': 'https://www.jjwxc.net/topten.php?orderstr=12&t=0',
  '晋江 · 月榜': 'https://www.jjwxc.net/topten.php?orderstr=7&t=0',
  '刺猬猫 · 排行页': 'https://www.ciweimao.com/rank-index',
  '点众 · 男频书库': 'https://www.ishugui.com/browse',
  '点众 · 女频书库': 'https://www.ishugui.com/browse/on3',
};

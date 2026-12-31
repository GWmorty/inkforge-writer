import type { Study } from '../../types/research';
export function exported(d: Study) {
  return [
    '# ' + d.name,
    d.date + ' · ' + d.mode + ' · ' + d.model,
    d.origin || '',
    d.brief,
    ...d.books.map((b) =>
      [
        b.platform,
        b.board,
        b.rank,
        b.title,
        b.author,
        b.genre,
        b.tags,
        b.words,
        b.heat,
        b.intro,
        b.url,
      ].join(' '),
    ),
    d.report,
    ...d.parts.map((p) =>
      [
        '## ' + p.title,
        p.report,
        ...(p.opening
          ? [
              p.opening.start,
              p.opening.conflict,
              p.opening.conflictQuote,
              p.opening.promise,
              ...p.opening.turns,
              ...p.opening.questions,
              p.opening.technique,
            ]
          : []),
        '情绪 ' + p.emotion,
        p.hook,
        p.payoff,
        p.clues,
        p.anchor,
      ].join('\n'),
    ),
    ...d.topics.map((t) =>
      ['## ' + t.title, t.genre, t.tags, t.idea, t.evidence, t.risk].join('\n'),
    ),
  ].join('\n\n');
}

import type { Chapter, ProjectData } from '../types/models';

export function formatChapterExport(
  chapter: Chapter,
  format: 'txt' | 'md'
): string {
  if (format === 'md') {
    const blocks = [`# ${chapter.title}`];
    if (chapter.notes.trim()) {
      blocks.push(`> 大纲/备注：${chapter.notes.trim()}`);
    }
    blocks.push(chapter.content);
    return blocks.join('\n\n') + '\n';
  }
  return `${chapter.title}\n\n${chapter.content}\n`;
}

export function formatBookExport(
  project: ProjectData,
  format: 'txt' | 'md'
): string {
  const volumes = [...project.volumes].sort((a, b) => a.order - b.order);
  const sections: string[] = [];

  if (format === 'md') {
    sections.push(`# ${project.title}`);
    if (project.description.trim()) {
      sections.push(`> ${project.description.trim()}`);
    }
  } else {
    sections.push(project.title);
    if (project.description.trim()) {
      sections.push(project.description.trim());
    }
  }

  for (const vol of volumes) {
    const volChapters = project.chapters
      .filter((ch) => ch.volumeId === vol.id)
      .sort((a, b) => a.order - b.order);

    if (project.kind !== 'article' && volumes.length > 0) {
      sections.push(format === 'md' ? `## ${vol.title}` : `\n======== ${vol.title} ========`);
    }

    for (const ch of volChapters) {
      if (format === 'md') {
        sections.push(`### ${ch.title}\n\n${ch.content}`);
      } else {
        sections.push(`${ch.title}\n\n${ch.content}`);
      }
    }
  }

  return sections.join('\n\n') + '\n';
}

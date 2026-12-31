import type { Topic } from '../../types/research';
import type { WizardDraftState, TargetPlatform } from '../../types/bookCreation';
export function seed(t: Topic, p: string, audience: string): Partial<WizardDraftState> {
  const platforms: Record<string, TargetPlatform> = {
    起点: 'qidian',
    番茄: 'fanqie',
    七猫: 'qimao',
    晋江: 'jjwxc',
  };
  return {
    entryMode: 'full_idea',
    ideaText: t.title + '\n' + t.idea,
    category: t.genre,
    tags: t.tags.split(/[、，, ]+/).filter(Boolean),
    platform: platforms[p] || 'custom',
    platformCustomName: p,
    audience,
  };
}

import type { ComponentProps } from 'react';
import type { ProjectData } from '../types/models';
import { BookWizardModal } from './BookWizard/BookWizardModal';
import { ExportDialog } from './ExportDialog';
import { FindReplaceDialog } from './FindReplaceDialog';
import { LogicReviewDialog } from './LogicReviewDialog';
import { ProjectDialog } from './ProjectDialog';
import { SettingsCenterDialog } from './SettingsCenterDialog';
import { SnapshotDialog } from './SnapshotDialog';
import { StoryBibleModal } from './StoryBible/StoryBibleModal';
import { TrashDialog } from './TrashDialog';

export interface AppDialogsProps {
  projectDialog: ComponentProps<typeof ProjectDialog>;
  bookWizard: ComponentProps<typeof BookWizardModal>;
  storyBible: Omit<ComponentProps<typeof StoryBibleModal>, 'project'> & {
    project: ProjectData | null;
  };
  exportDialog: Omit<ComponentProps<typeof ExportDialog>, 'project'> & {
    project: ProjectData | null;
  };
  settingsCenter: ComponentProps<typeof SettingsCenterDialog>;
  snapshot: ComponentProps<typeof SnapshotDialog>;
  trash: ComponentProps<typeof TrashDialog>;
  findReplace?: Omit<ComponentProps<typeof FindReplaceDialog>, 'project'> & {
    project: ProjectData | null;
  };
  logicReview?: Omit<ComponentProps<typeof LogicReviewDialog>, 'project'> & {
    project: ProjectData | null;
  };
}

export function AppDialogs({
  projectDialog,
  bookWizard,
  storyBible,
  exportDialog,
  settingsCenter,
  snapshot,
  trash,
  findReplace,
  logicReview,
}: AppDialogsProps) {
  return (
    <>
      <ProjectDialog {...projectDialog} />
      <BookWizardModal {...bookWizard} />
      {storyBible.project && (
        <StoryBibleModal {...(storyBible as ComponentProps<typeof StoryBibleModal>)} />
      )}
      {exportDialog.project && (
        <ExportDialog {...(exportDialog as ComponentProps<typeof ExportDialog>)} />
      )}
      {findReplace?.project && (
        <FindReplaceDialog {...(findReplace as ComponentProps<typeof FindReplaceDialog>)} />
      )}
      {logicReview?.project && (
        <LogicReviewDialog {...(logicReview as ComponentProps<typeof LogicReviewDialog>)} />
      )}
      <SettingsCenterDialog {...settingsCenter} />
      <SnapshotDialog {...snapshot} />
      <TrashDialog {...trash} />
    </>
  );
}

import { createBlock, serializeBlocks } from '../editor/model';

export const SHEET_CONTENT_MAX = 100000;

export const SHEET_EMOJIS = [
  '📄',
  '🗺️',
  '🎯',
  '📋',
  '🚀',
  '💡',
  '📊',
  '📅',
  '🧩',
  '✅',
  '🔥',
  '📝',
  '🧠',
  '🛠️',
  '📌',
  '📐',
] as const;

export interface SheetTemplate {
  id: string;
  label: string;
  description: string;
  icon: string;
  title: string;
  buildContent: () => string;
}

export const SHEET_TEMPLATES: SheetTemplate[] = [
  {
    id: 'blank',
    label: 'Blank Sheet',
    description: 'Start fresh with an empty canvas',
    icon: '📄',
    title: 'Untitled Sheet',
    buildContent: () => '',
  },
  {
    id: 'project-plan',
    label: 'Project Plan',
    description: 'Goals, deliverables, milestones & risks',
    icon: '🗺️',
    title: 'Project Plan',
    buildContent: () =>
      serializeBlocks([
        createBlock({ type: 'callout', emoji: '🎯', html: '<strong>Objective:</strong> Summarize what this plan aims to achieve and why it matters.' }),
        createBlock({ type: 'h2', html: 'Scope &amp; Deliverables' }),
        createBlock({ type: 'bullet', html: 'Core deliverable 1' }),
        createBlock({ type: 'bullet', html: 'Core deliverable 2' }),
        createBlock({ type: 'h2', html: 'Milestones' }),
        createBlock({ type: 'todo', html: 'Kickoff &amp; requirements alignment', checked: false }),
        createBlock({ type: 'todo', html: 'Design / technical review', checked: false }),
        createBlock({ type: 'todo', html: 'Launch &amp; handoff', checked: false }),
        createBlock({ type: 'divider' }),
        createBlock({ type: 'toggle', html: 'Risks &amp; Open Questions', body: 'List dependencies, blockers, or decisions needed from stakeholders.' }),
      ]),
  },
  {
    id: 'sprint-roadmap',
    label: 'Sprint Planning',
    description: 'Sprint focus, checklist & blockers',
    icon: '🚀',
    title: 'Sprint Plan',
    buildContent: () =>
      serializeBlocks([
        createBlock({ type: 'callout', emoji: '🚀', html: '<strong>Sprint Goal:</strong> Define the single most important outcome for this sprint.' }),
        createBlock({ type: 'h2', html: 'Top Priorities' }),
        createBlock({ type: 'todo', html: 'Priority item 1', checked: false }),
        createBlock({ type: 'todo', html: 'Priority item 2', checked: false }),
        createBlock({ type: 'todo', html: 'Priority item 3', checked: false }),
        createBlock({ type: 'h2', html: 'Dependencies &amp; Notes' }),
        createBlock({ type: 'bullet', html: 'Key dependency or handoff' }),
      ]),
  },
  {
    id: 'meeting-notes',
    label: 'Meeting Notes',
    description: 'Agenda, key decisions & action items',
    icon: '📝',
    title: 'Meeting Notes',
    buildContent: () =>
      serializeBlocks([
        createBlock({ type: 'h2', html: 'Agenda' }),
        createBlock({ type: 'numbered', html: 'Topic 1' }),
        createBlock({ type: 'numbered', html: 'Topic 2' }),
        createBlock({ type: 'h2', html: 'Key Decisions' }),
        createBlock({ type: 'callout', emoji: '📌', html: 'Record important agreements and decisions here.' }),
        createBlock({ type: 'h2', html: 'Action Items' }),
        createBlock({ type: 'todo', html: 'Owner — follow-up task', checked: false }),
      ]),
  },
];

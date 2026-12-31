/** The Strategy maker's three steps: the tabs under its header, kept in the address hash. */
import type { ReattachPlan } from './reattach.ts';

export const STEPS = [
  { id: 'mark', label: 'Mark trades' },
  { id: 'find', label: 'Find a strategy' },
  { id: 'search', label: 'Search markets' },
] as const;

export type StepId = (typeof STEPS)[number]['id'];

export const hashFor = (step: StepId): string => `#${step}`;

/** The step an address hash names; an empty or unknown one opens the first step. */
export const stepFromHash = (hash: string): StepId => STEPS.find((s) => hashFor(s.id) === hash)?.id ?? STEPS[0].id;

/** The step that shows a run picked up after a reload: a market search its own, a Find or a Retrain the Find step. */
export const stepForPlan = (plan: Extract<ReattachPlan, { record: unknown }>): StepId => (plan.record.kind === 'sweep' ? 'search' : 'find');

// The row of sections under the Assignments, Classroom, People and Planning tabs.
import { SectionLayout, SectionRedirect } from './parts';
import { ASSIGNMENTS, CLASSROOM, PEOPLE, PLANNING } from './sections';

const SECTIONS = {
  assignments: { label: 'Assignments', items: ASSIGNMENTS },
  classroom: { label: 'Classroom', items: CLASSROOM },
  people: { label: 'People', items: PEOPLE },
  planning: { label: 'Planning', items: PLANNING },
};
type Name = keyof typeof SECTIONS;

export default function TrainingSection({ name }: { name: Name }) {
  return <SectionLayout {...SECTIONS[name]} />;
}
export function TrainingSectionRedirect({ name }: { name: Name }) {
  return <SectionRedirect items={SECTIONS[name].items} />;
}

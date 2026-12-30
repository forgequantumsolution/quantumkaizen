import { BriefcaseBusiness, CalendarRange, ClipboardCheck, FileBadge, ListChecks, MessageSquarePlus, Presentation, Settings2, UserCheck, Users } from 'lucide-react';
import { PERM } from './api';
import type { SectionItem } from './parts';

export const ASSIGNMENTS: SectionItem[] = [
  { to: '/lms/admin/assignments', label: 'Register', icon: Users, permission: [PERM.assignments] },
  { to: '/lms/admin/grading', label: 'Exams to grade', icon: ClipboardCheck, permission: ['lms_assessment.grade'] },
];
export const CLASSROOM: SectionItem[] = [
  { to: '/lms/classroom/sessions', label: 'Sessions', icon: Presentation, permission: [PERM.sessions] },
  { to: '/lms/classroom/trainers', label: 'Trainers', icon: UserCheck, permission: [PERM.sessions] },
  { to: '/lms/classroom/external', label: 'Outside training', icon: FileBadge, permission: [PERM.assignments] },
];
export const PEOPLE: SectionItem[] = [
  { to: '/lms/people/team', label: 'Training files', icon: Users, permission: [PERM.my, PERM.report] },
  { to: '/lms/people/jobs', label: 'Job descriptions', icon: BriefcaseBusiness, permission: [PERM.assignments] },
  { to: '/lms/people/inductions', label: 'Induction', icon: ListChecks, permission: [PERM.assignments] },
];
export const PLANNING: SectionItem[] = [
  { to: '/lms/planning/requests', label: 'Requests', icon: MessageSquarePlus, permission: [PERM.my, PERM.assignments] },
  { to: '/lms/planning/plans', label: 'Annual plan', icon: CalendarRange, permission: [PERM.assignments] },
  { to: '/lms/planning/effectiveness', label: 'Effectiveness', icon: ClipboardCheck, permission: [PERM.report, PERM.assign, PERM.my] },
  { to: '/lms/planning/rules', label: 'Follow-up rules', icon: Settings2, permission: [PERM.assignments] },
];

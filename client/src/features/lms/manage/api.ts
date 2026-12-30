// Training management: assignment register, classroom, people, planning.
// One query hook and one action hook over /lms/manage; every action re-reads what is on screen.
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { retryUnlessRefused } from '@/components/record/recordApi';
import type { Tone } from '@/components/record/RecordParts';

export const PERM = {
  my: 'lms_my.read', assignments: 'lms_enrollment.read', assign: 'lms_enrollment.assign', sessions: 'lms_session.read', runSessions: 'lms_session.write',
  setUp: 'lms_matrix.write', bank: 'lms_assessment.read', writeBank: 'lms_assessment.write', report: 'lms_report.read',
} as const;

const BASE = '/lms/manage';
type Params = Record<string, string | number | boolean | undefined | null>;

export const useManage = <T,>(path: string | null, params: Params = {}): UseQueryResult<T> =>
  useQuery<T>({ queryKey: ['lms', 'manage', path, params], queryFn: () => api.get(`${BASE}${path}`, { params }).then((r) => r.data), enabled: !!path, retry: retryUnlessRefused, placeholderData: (prev, q) => (q?.queryKey[2] === path ? prev : undefined) });

export interface Act { method?: 'post' | 'put' | 'patch' | 'delete'; path: string; body?: unknown }
export const useAct = <R = { ok: boolean },>() => {
  const qc = useQueryClient();
  return useMutation<R, unknown, Act>({
    mutationFn: ({ method = 'post', path, body }) => api.request({ method, url: `${BASE}${path}`, data: body ?? (method === 'delete' ? undefined : {}) }).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lms'] }),
  });
};

// ── Types ──
export interface Person { name: string; employee_id: string | null; designation: string | null; department: string | null }
export interface CourseRef { id: string; code: string; title: string; type?: string }
export interface UserOption { id: string; name: string; employee_id: string | null; designation: string | null; department_id: string | null; department: string | null }

export interface Assignment {
  id: string; user_id: string; person: Person | null; course_id: string; course_code: string; course_title: string; course_type: string; course_version: number; status: string; source: string; progress_pct: number; score: number | null;
  assigned_at: string; due_date: string | null; completed_at: string | null; valid_until: string | null; waiver_reason: string | null; waived_by_name: string | null; cycle: number; extra_attempts: number;
}
export interface Register { data: Assignment[]; total: number; page: number; page_size: number; totals: { open: number; overdue: number; completed: number; failed: number; waived: number } }
export interface AssignmentHistory {
  assigned_by_name: string | null;
  trail: { id: string; at: string; by: string | null; action: string; field: string | null; old_value: string | null; new_value: string | null; reason: string | null }[];
  attempts: { id: string; title: string; attempt_no: number; status: string; score: number | null; passed: boolean | null; started_at: string; submitted_at: string | null }[];
  earlier: { id: string; record_no: string; cycle: number | null; completed_at: string; score: number | null; expires_at: string | null }[];
}

export interface Trainer {
  id: string; trainer_no: string; user_id: string | null; name: string; external: boolean; organisation: string | null; qualification: string | null; experience_years: number | null; subjects: string[]; course_codes: string[];
  status: string; valid_until: string | null; expired: boolean; remarks: string | null; created_by_id: string | null; approved_by_name: string | null; approved_at: string | null; sessions: number; rating: number | null;
}
export interface SessionRow {
  id: string; session_no: string | null; title: string; status: string; mode: 'CLASSROOM' | 'VIRTUAL'; location: string | null; starts_at: string; ends_at: string | null; capacity: number | null; passing_score: number | null; course: CourseRef;
  trainer_id: string | null; trainer_name: string | null; registered: number; attended: number; absent: number; rating: number | null; to_close?: boolean;
}
export interface RosterLine { user_id: string; person: Person | null; status: 'REGISTERED' | 'ATTENDED' | 'ABSENT' | 'EXCUSED'; score: number | null; remarks: string | null; passed: boolean; marked_at: string | null; marked_by_name: string | null; feedback_rating: number | null; feedback_comment: string | null; is_me: boolean }
export interface SessionDetail extends SessionRow {
  agenda: string | null; meeting_url: string | null; cancel_reason: string | null; closed_at: string | null; closed_by_name: string | null; signature: { name: string; meaning: string; signed_at: string } | null; close_block: string | null;
  can: { edit: boolean; mark: boolean; feedback: boolean }; roster: RosterLine[];
}
export interface ExternalRecord { id: string; record_no: string; user_id: string; person: Person | null; title: string; provider: string | null; completed_at: string; expires_at: string | null; hours: number | null; score: number | null; remarks: string | null; status: string; created_by_id: string | null; created_by_name: string | null; verified_by_name: string | null; verified_at: string | null; verify_note: string | null }

export interface PersonRow { user_id: string; name: string; employee_id: string | null; designation: string | null; department: string | null; assigned: number; completed: number; open: number; overdue: number; percent: number | null; last_completed_at: string | null; job: { title: string; accepted: boolean } | null; in_induction: boolean }
export interface Job {
  id: string; code: string; version: number; title: string; department_id: string | null; department_name: string | null; reports_to: string | null; purpose: string | null; responsibilities: string[]; qualification: string | null; experience: string | null;
  course_ids: string[]; curriculum_ids: string[]; due_within_days: number; status: string; created_by_id: string | null; created_by_name: string | null; approved_by_name: string | null; approved_at: string | null; accepted: number; waiting: number;
}
export interface JobDetail extends Job {
  courses: CourseRef[]; curricula: CourseRef[]; versions: { id: string; version: number; status: string; approved_at: string | null }[];
  holders: { id: string; user_id: string; person: Person | null; status: string; assigned_at: string; accepted_at: string | null; ended_at: string | null; end_reason: string | null; is_me: boolean }[];
}
export interface TemplateItem { title: string; area: string | null; course_id: string | null }
export interface InductionTemplate { id: string; name: string; department_id: string | null; department_name: string | null; is_active: boolean; items: TemplateItem[] }
export interface InductionRow { id: string; induction_no: string; user_id: string; person: Person | null; template_name: string; due_date: string | null; status: string; total: number; done: number; overdue: boolean }
export interface InductionDetail {
  id: string; induction_no: string; user_id: string; person: Person | null; template_name: string; due_date: string | null; status: string; created_at: string; completed_at: string | null; completed_by_name: string | null; left: number; is_mine: boolean; can: { conduct: boolean; complete: boolean };
  items: { id: string; seq: number; title: string; area: string | null; course_id: string | null; done: boolean; done_at: string | null; done_by_name: string | null; remarks: string | null; acknowledged_at: string | null; needs_acknowledgement: boolean }[];
}
export interface TrainingFile {
  as_of: string;
  person: { id: string; name: string; employee_id: string | null; designation: string | null; department: string | null; site: string | null; manager: string | null; join_date: string | null };
  summary: { assigned: number; completed: number; open: number; overdue: number; hours_external: number };
  jobs: { id: string; job_id: string; code: string; version: number; title: string; status: string; assigned_at: string; accepted_at: string | null; ended_at: string | null; end_reason: string | null }[];
  inductions: { id: string; induction_no: string; name: string; status: string; completed_at: string | null; completed_by_name: string | null }[];
  courses: { id: string; code: string; title: string; type: string; version: number; status: string; assigned_at: string; due_date: string | null; completed_at: string | null; score: number | null; valid_until: string | null; certificate_id: string | null; certificate: string | null; waiver_reason: string | null; waived_by_name: string | null }[];
  earlier: { id: string; record_no: string; code: string | null; title: string; version: number | null; cycle: number | null; completed_at: string; score: number | null; valid_until: string | null }[];
  external: { id: string; record_no: string; title: string; provider: string | null; completed_at: string; hours: number | null; score: number | null; valid_until: string | null; status: string; verified_by_name: string | null }[];
  sessions: { id: string; session_no: string | null; title: string; starts_at: string; trainer: string | null; status: string; score: number | null }[];
  on_the_job: { id: string; qualification_no: string; title: string; status: string; qualified_at: string | null; expires_at: string | null }[];
  effectiveness: { id: string; check_no: string; title: string; status: string; method: string | null; evaluated_at: string | null; evaluated_by_name: string | null }[];
  trainer: { trainer_no: string; status: string; valid_until: string | null } | null;
}

export type TodoKind = 'JOB' | 'INDUCTION' | 'COURSE' | 'SESSION' | 'FEEDBACK' | 'EVALUATE';
export interface Todo { kind: TodoKind; id: string; title: string; detail: string; due: string | null; late: boolean; progress: number | null; to: string }
export interface MyTodo { items: Todo[]; late: number; team: number; sessions: { id: string; title: string; session_no: string | null; starts_at: string; ends_at: string | null; location: string | null; mode: string; meeting_url: string | null; role: 'PARTICIPANT' | 'TRAINER' }[] }

export interface BankQuestion { id: string; question_no: string; topic: string; difficulty: string; type: string; prompt: string; points: number; explanation: string | null; options: { text: string; is_correct: boolean }[]; status: string; times_used: number; created_by_id: string | null; created_by_name: string | null; approved_by_name: string | null }
export interface Bank { data: BankQuestion[]; topics: { topic: string; count: number }[] }

export interface Need { id: string; need_no: string; title: string; reason: string; source: string; source_id: string | null; source_number: string | null; source_type: string | null; course: CourseRef | null; priority: string; needed_by: string | null; status: string; people: string[]; requested_by_id: string | null; requested_by_name: string | null; created_at: string; decided_by_name: string | null; decided_at: string | null; decision_reason: string | null }
export interface PlanRow { id: string; plan_no: string; year: number; title: string; department_name: string | null; status: string; total: number; done: number; late: number }
export interface PlanItem { id: string; topic: string; course: CourseRef | null; audience: string | null; month: number; status: 'PLANNED' | 'DONE' | 'DROPPED'; late: boolean; session: { id: string; session_no: string | null; starts_at: string } | null; completed_on: string | null; remarks: string | null }
export interface PlanDetail { id: string; plan_no: string; year: number; title: string; department_name: string | null; status: string; created_by_id: string | null; created_by_name: string | null; approved_by_name: string | null; approved_at: string | null; items: PlanItem[] }
export interface Check { id: string; check_no: string; user_id: string; person: Person | null; course: CourseRef | null; due_date: string; late: boolean; status: string; method: string | null; findings: string | null; evaluator_name: string | null; evaluated_by_name: string | null; evaluated_at: string | null; can_evaluate: boolean }
export interface CourseRule { course_code: string; title: string; type: string; has_document: boolean; validity_months: number | null; effectiveness_days: number | null; retrain_on_revision: boolean; retrain_days: number }

// ── Words and colours ──
type Words = Record<string, { label: string; tone: Tone }>;
export const STATUS: Words = {
  ASSIGNED: { label: 'Not started', tone: 'neutral' }, IN_PROGRESS: { label: 'In progress', tone: 'info' }, OVERDUE: { label: 'Overdue', tone: 'bad' }, COMPLETED: { label: 'Completed', tone: 'good' }, FAILED: { label: 'Failed', tone: 'bad' }, WAIVED: { label: 'Waived', tone: 'neutral' },
  SCHEDULED: { label: 'Scheduled', tone: 'info' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' }, TO_CLOSE: { label: 'Waiting to be closed', tone: 'warn' },
  REGISTERED: { label: 'Registered', tone: 'neutral' }, ATTENDED: { label: 'Attended', tone: 'good' }, ABSENT: { label: 'Absent', tone: 'bad' }, EXCUSED: { label: 'Excused', tone: 'warn' },
  PROPOSED: { label: 'Waiting for approval', tone: 'warn' }, APPROVED: { label: 'Approved', tone: 'good' }, SUSPENDED: { label: 'Suspended', tone: 'bad' }, EXPIRED: { label: 'Expired', tone: 'bad' }, DRAFT: { label: 'Draft', tone: 'warn' }, SUPERSEDED: { label: 'Replaced', tone: 'neutral' }, RETIRED: { label: 'Retired', tone: 'neutral' },
  PENDING: { label: 'Pending', tone: 'warn' }, VERIFIED: { label: 'Verified', tone: 'good' }, REJECTED: { label: 'Rejected', tone: 'bad' }, REQUESTED: { label: 'Waiting for a decision', tone: 'warn' }, CLOSED: { label: 'Closed', tone: 'neutral' },
  PLANNED: { label: 'Planned', tone: 'info' }, DONE: { label: 'Done', tone: 'good' }, DROPPED: { label: 'Dropped', tone: 'neutral' }, EFFECTIVE: { label: 'Effective', tone: 'good' }, NOT_EFFECTIVE: { label: 'Not effective', tone: 'bad' },
  TO_ACCEPT: { label: 'To be accepted', tone: 'warn' }, ACCEPTED: { label: 'Accepted', tone: 'good' }, ENDED: { label: 'Ended', tone: 'neutral' },
  HIGH: { label: 'High', tone: 'bad' }, MEDIUM: { label: 'Medium', tone: 'neutral' }, LOW: { label: 'Low', tone: 'neutral' },
  QUALIFIED: { label: 'Qualified', tone: 'good' }, NOT_STARTED: { label: 'Not started', tone: 'neutral' }, IN_TRAINING: { label: 'In training', tone: 'info' }, DISQUALIFIED: { label: 'Disqualified', tone: 'bad' },
};
export const COURSE_TYPE: Record<string, string> = { ELEARNING: 'E-learning', DOC_ACK: 'Read and acknowledge', CLASSROOM: 'Classroom', BLENDED: 'Blended' };
export const SOURCE: Record<string, string> = { DIRECT: 'Direct', ROLE: 'Role', DEPARTMENT: 'Department', SITE: 'Site', CURRICULUM: 'Program', MATRIX: 'Qualification matrix', SELF: 'Self-enrolled' };
export const NEED_SOURCE: Record<string, string> = { REQUEST: 'Request', SKILL_GAP: 'Skill gap', QUALITY_RECORD: 'Quality record (deviation, CAPA, change control…)', REGULATORY: 'New or changed regulation', NEW_EQUIPMENT: 'New equipment or process' };
export const QUESTION_TYPE: Record<string, string> = { SINGLE: 'One correct answer', MULTI: 'Several correct answers', TRUE_FALSE: 'True or false', SHORT_TEXT: 'Short written answer', LONG_TEXT: 'Long written answer' };
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const fmtWhen = (from: string, to?: string | null) => {
  const day = (d: Date) => d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const time = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const a = new Date(from);
  if (!to) return `${day(a)}, ${time(a)}`;
  const b = new Date(to);
  return day(a) === day(b) ? `${day(a)}, ${time(a)} to ${time(b)}` : `${day(a)}, ${time(a)} to ${day(b)}, ${time(b)}`;
};

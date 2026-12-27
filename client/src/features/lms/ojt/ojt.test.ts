// On-the-job training: the board's alerts and worklist, and the progress text.
import { describe, expect, it } from 'vitest';
import { ojtActions, ojtAlerts } from './OjtBoardPage';
import { CELL, STATUS, STATUSES, progressText, type BoardData, type BoardLine } from './api';

const line = (over: Partial<BoardLine>): BoardLine => ({
  id: 'q1', qualification_no: 'OJT-2026-0001', user_name: 'A. Analyst', department_name: 'QC', task_title: 'Line clearance', gxp_critical: true,
  status: 'IN_TRAINING', status_name: 'In training', expires_at: null, due_date: null, sent_for_assessment_at: null, ...over,
});
const board = (summary: Partial<BoardData['summary']>, lists: Partial<Pick<BoardData, 'expiring' | 'overdue' | 'awaiting_assessment'>> = {}): BoardData => ({
  as_of: '2026-06-01T00:00:00Z',
  summary: {
    total: 10, qualified: 6, in_training: 2, not_started: 1, awaiting_assessment: 0, expired: 0, disqualified: 0, expiring_60d: 0, expiring_30d: 0, overdue: 0,
    pending_acknowledgement: 0, required_not_assigned: 0, gxp_critical_not_qualified: 0, ...summary,
  },
  by_department: [], observations_by_month: [], expiring: [], overdue: [], awaiting_assessment: [], ...lists,
});

describe('ojtAlerts', () => {
  it('is empty when nothing needs attention', () => {
    expect(ojtAlerts(board({}))).toEqual([]);
  });
  it('an expired qualification is critical; the rest are warnings', () => {
    const a = ojtAlerts(board({ expired: 1, overdue: 2, expiring_30d: 3, required_not_assigned: 4, awaiting_assessment: 1 }));
    expect(a.filter((x) => x.severity === 'critical')).toHaveLength(1);
    expect(a[0]!.text).toContain('1 qualification expired');
    expect(a).toHaveLength(5);
    expect(a.every((x) => x.to.startsWith('/lms/ojt/'))).toBe(true);
  });
});

describe('ojtActions', () => {
  const now = new Date('2026-06-01T00:00:00Z').getTime();
  it('marks overdue rows late and links each row to its record', () => {
    const rows = ojtActions(board({}, {
      overdue: [line({ id: 'a', due_date: '2026-05-20T00:00:00Z' })],
      awaiting_assessment: [line({ id: 'b', status: 'AWAITING_ASSESSMENT', status_name: 'Awaiting assessment', sent_for_assessment_at: '2026-05-28T00:00:00Z' })],
      expiring: [line({ id: 'c', status: 'QUALIFIED', expires_at: '2026-06-20T00:00:00Z' })],
    }), now);
    expect(rows.map((r) => r.queue)).toEqual(['Overdue', 'Assessment', 'Expiring']);
    expect(rows.map((r) => r.late)).toEqual([true, false, false]);
    expect(rows[2]!.to).toBe('/lms/ojt/qualifications/c');
    expect(rows[2]!.sort).toBe(19);
    expect(new Set(rows.map((r) => r.id)).size).toBe(3);
  });
});

describe('labels', () => {
  it('every status has a label, and the matrix has one for each cell state', () => {
    for (const s of STATUSES) { expect(STATUS[s].label).toBeTruthy(); expect(CELL[s].short).toBeTruthy(); }
    expect(CELL.REQUIRED.label).toBe('Required, not assigned');
    expect(CELL.EXPIRING.tone).toBe('warn');
  });
  it('shows progress as n of N, never above what is required', () => {
    const p = { observations: 4, demonstrations: 0, required: { observations: 3, demonstrations: 1 }, awaitingAck: 0, failed: 0, observationsLeft: 0, demonstrationsLeft: 1, complete: false };
    expect(progressText(p)).toBe('3/3 observed · 0/1 independent');
    expect(progressText({ ...p, observations: 1, required: { observations: 2, demonstrations: 0 } })).toBe('1/2 observed');
  });
});

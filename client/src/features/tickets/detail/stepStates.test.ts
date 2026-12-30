import { describe, expect, it } from 'vitest';
import type { TrackingRow } from '@/lib/api/ticket';
import { stepStates } from './stepStates';

const at = (min: number) => new Date(Date.UTC(2026, 0, 1, 9, min)).toISOString();
const row = (stageId: string, inAt: number, outAt: number | null, from?: string): TrackingRow => ({
  id: `${stageId}${inAt}`, stageId, stageName: stageId, enteredAt: at(inAt), exitedAt: outAt === null ? null : at(outAt), durationSec: null,
  isActive: outAt === null, isOnHold: false, holdReason: null, remarks: null, performedBy: null, postAction: null,
  returnedFromStage: from ? { id: from, name: from } : null,
});
const states = (rows: TrackingRow[], rejected = false) => Object.fromEntries([...stepStates(rows, rejected)].map(([k, v]) => [k, v.state]));

describe('stepStates', () => {
  it('marks only steps the ticket was on', () => {
    expect(states([row('a', 0, 1), row('b', 1, null)])).toEqual({ a: 'done', b: 'done' });
  });
  it('marks work undone by a send-back as to be done again', () => {
    expect(states([row('a', 0, 1), row('b', 1, 2), row('c', 2, 3, 'c'), row('b', 3, null)])).toEqual({ a: 'done', b: 'done', c: 'returned' });
  });
  it('marks it done once it has been done again', () => {
    expect(states([row('a', 0, 1), row('b', 1, 2, 'b'), row('a', 2, 3), row('b', 3, 4), row('c', 4, null)])).toEqual({ a: 'done', b: 'done', c: 'done' });
  });
  it('shows a rejected ticket as stopped on its last step only', () => {
    expect(states([row('a', 0, 1), row('b', 1, 2)], true)).toEqual({ a: 'done', b: 'rejected' });
  });
});

import { describe, expect, it } from 'vitest';
import { batchUsable, specFor } from './SampleRegisterPage';
import type { SpecSummary } from '@/lib/api/lims';

const spec = (id: string, product_name: string, status: SpecSummary['status'] = 'APPROVED') => ({ id, product_name, status }) as SpecSummary;

describe('register sample rules', () => {
  it('takes only follow-up samples against a closed batch, as the server does', () => {
    expect(batchUsable({ status: 'UNDER_TEST' }, null)).toBe(true);
    expect(batchUsable({ status: 'RELEASED' }, 'Finished Product')).toBe(false);
    expect(batchUsable({ status: 'RELEASED' }, null)).toBe(false);
    expect(batchUsable({ status: 'REJECTED' }, 'Investigation')).toBe(true);
  });

  it('fills in a specification only when one approved match exists', () => {
    const list = [spec('a', 'Paracetamol Tablets 500 mg'), spec('b', 'Ibuprofen', 'DRAFT'), spec('c', 'Twice'), spec('d', 'Twice')];
    expect(specFor(list, 'paracetamol tablets 500 mg ')).toBe('a');
    expect(specFor(list, 'Ibuprofen')).toBeNull();
    expect(specFor(list, 'Twice')).toBeNull();
  });
});

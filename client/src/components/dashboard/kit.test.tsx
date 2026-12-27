// The helpers and the small widgets every dashboard is built from.
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AlertsWidget, Bars, Donut, SnapshotWidget, WorklistWidget, monthLabel, plural, pretty, shortDate, weeks, type Action } from './kit';

describe('plural', () => {
  it('uses the singular for exactly one', () => {
    expect(plural(1, 'sample')).toBe('1 sample');
    expect(plural(0, 'sample')).toBe('0 samples');
    expect(plural(2, 'sample')).toBe('2 samples');
  });
  it('takes an irregular plural', () => {
    expect(plural(3, 'batch', 'batches')).toBe('3 batches');
    expect(plural(1, 'batch', 'batches')).toBe('1 batch');
  });
});

describe('pretty', () => {
  it('turns a code into words', () => {
    expect(pretty('IN_PROGRESS')).toBe('In progress');
    expect(pretty('OOS')).toBe('Oos');
    expect(pretty('pending_qa_review')).toBe('Pending qa review');
    expect(pretty('')).toBe('');
  });
});

describe('dates (tests run in UTC)', () => {
  it('shortDate gives day and month', () => {
    expect(shortDate('2026-03-05T12:00:00Z')).toBe('05 Mar');
    expect(shortDate(new Date('2026-12-31T00:00:00Z'))).toBe('31 Dec');
  });
  it('monthLabel reads YYYY-MM and leaves anything else alone', () => {
    // Newer ICU data writes an apostrophe before the two-digit year.
    expect(monthLabel('2026-01')).toMatch(/^Jan ’?26$/);
    expect(monthLabel('2025-12')).toMatch(/^Dec ’?25$/);
    expect(monthLabel('Q1 2026')).toBe('Q1 2026');
    expect(monthLabel('2026-1')).toBe('2026-1');
  });
  it('weeks adds a label and keeps every other field', () => {
    expect(weeks([{ week: '2026-06-01T00:00:00Z', opened: 4 }, { week: '2026-06-08T00:00:00Z', opened: 0 }])).toEqual([
      { week: '2026-06-01T00:00:00Z', opened: 4, label: '01 Jun' },
      { week: '2026-06-08T00:00:00Z', opened: 0, label: '08 Jun' },
    ]);
    expect(weeks([])).toEqual([]);
  });
});

describe('Bars', () => {
  it('shows the empty text when every value is zero or there are no rows', () => {
    const { rerender } = render(<Bars rows={[['Open', 0], ['Closed', 0]]} empty="No records yet" />);
    expect(screen.getByText('No records yet')).toBeInTheDocument();
    rerender(<Bars rows={[]} empty="No records yet" />);
    expect(screen.getByText('No records yet')).toBeInTheDocument();
  });
  it('scales each bar to the largest value', () => {
    render(<Bars rows={[['Open', 10], ['Closed', 5], ['Void', 0]]} empty="none" />);
    const width = (title: string) => (screen.getByTitle(title).querySelector('span > span') as HTMLElement).style.width;
    expect(width('Open: 10')).toBe('100%');
    expect(width('Closed: 5')).toBe('50%');
    expect(width('Void: 0')).toBe('0%');
    expect(screen.queryByText('none')).not.toBeInTheDocument();
  });
});

describe('Donut', () => {
  it('shows the empty text when the total is zero', () => {
    render(<Donut data={[{ name: 'Pass', value: 0, color: '#0a0' }]} unit="results" empty="No results" />);
    expect(screen.getByText('No results')).toBeInTheDocument();
  });
  it('shows the total and each share as a whole percentage', () => {
    render(<Donut data={[{ name: 'Pass', value: 3, color: '#0a0' }, { name: 'Fail', value: 1, color: '#a00' }, { name: 'Void', value: 0, color: '#999' }]} unit="results" empty="No results" />);
    expect(screen.getByText('results').previousElementSibling).toHaveTextContent('4');
    const row = (name: string) => screen.getByText(name).closest('li')!;
    expect(row('Pass')).toHaveTextContent('Pass375%');
    expect(row('Fail')).toHaveTextContent('Fail125%');
    expect(row('Void')).toHaveTextContent('Void00%');
  });
});

describe('AlertsWidget', () => {
  it('says so when there is nothing to do', () => {
    render(<MemoryRouter><AlertsWidget items={[]} /></MemoryRouter>);
    expect(screen.getByText('Nothing needs attention right now.')).toBeInTheDocument();
  });
  it('counts by severity and lists critical alerts first', () => {
    render(
      <MemoryRouter>
        <AlertsWidget items={[
          { severity: 'warning', text: 'Calibration due in 5 days', to: '/calibration' },
          { severity: 'critical', text: 'OOS open for 40 days', to: '/lims/oos' },
          { severity: 'warning', text: '3 SOPs awaiting review', to: '/dms' },
        ]} />
      </MemoryRouter>,
    );
    expect(screen.getByText('1 critical · 2 warning')).toBeInTheDocument();
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/lims/oos', '/calibration', '/dms']);
    expect(within(links[0]!).getByText('Critical')).toBeInTheDocument();
    expect(within(links[1]!).getByText('Warning')).toBeInTheDocument();
  });
});

describe('WorklistWidget', () => {
  const action = (over: Partial<Action> & Pick<Action, 'id' | 'record'>): Action => ({ queue: 'CAPA', type: 'CAPA', detail: '', status: 'Open', when: '2 d', late: false, to: `/r/${over.id}`, sort: 0, ...over });

  it('renders nothing without rows', () => {
    const { container } = render(<MemoryRouter><WorklistWidget rows={[]} /></MemoryRouter>);
    expect(container).toBeEmptyDOMElement();
  });
  it('puts late records first, then follows the given order', () => {
    render(
      <MemoryRouter>
        <WorklistWidget rows={[
          action({ id: 'a', record: 'CAPA-003', sort: 3 }),
          action({ id: 'b', record: 'CAPA-001', sort: 1 }),
          action({ id: 'c', record: 'DEV-009', sort: 9, late: true, queue: 'Deviation' }),
          action({ id: 'd', record: 'DEV-002', sort: 2, late: true, queue: 'Deviation' }),
        ]} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['DEV-002', 'DEV-009', 'CAPA-001', 'CAPA-003']);
    expect(screen.getByText('4 shown, late first')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Late')).toHaveLength(2);
  });
});

describe('SnapshotWidget', () => {
  it('renders nothing without rows', () => {
    const { container } = render(<MemoryRouter><SnapshotWidget rows={[]} /></MemoryRouter>);
    expect(container).toBeEmptyDOMElement();
  });
  it('gives every figure a state in words, and links only the rows that have somewhere to go', () => {
    render(
      <MemoryRouter>
        <SnapshotWidget rows={[
          { label: 'Overdue calibrations', value: 4, state: 'bad', to: '/calibration' },
          { label: 'Training compliance', value: '97%', state: 'ok' },
          { label: 'SOPs due for review', value: 2, state: 'warn' },
        ]} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link')).toHaveTextContent('Overdue calibrations4');
    expect(within(screen.getByRole('link')).getByLabelText('Action needed')).toBeInTheDocument();
    expect(screen.getByLabelText('In order')).toBeInTheDocument();
    expect(screen.getByLabelText('Attention')).toBeInTheDocument();
  });
});

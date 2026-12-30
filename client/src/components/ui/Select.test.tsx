import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Select from './Select';
import Modal from './Modal';

const few = ['Audit', 'CAPA', 'Risk'].map((l) => ({ value: l.toLowerCase(), label: l }));
const many = Array.from({ length: 12 }, (_, i) => ({ value: `p${i}`, label: `Person ${i}` }));

function Demo({ options = few, onPick }: { options?: typeof few; onPick?: (v: string) => void }) {
  const [v, setV] = useState('');
  return (
    <Select label="Type" placeholder="Pick one" value={v} options={options}
      onChange={(e) => { setV(e.target.value); onPick?.(e.target.value); }} />
  );
}

describe('Select', () => {
  it('picks with the mouse and shows the choice', async () => {
    const onPick = vi.fn();
    render(<Demo onPick={onPick} />);
    const field = screen.getByRole('combobox', { name: 'Type' });
    expect(field).toHaveTextContent('Pick one');
    await userEvent.click(field);
    await userEvent.click(screen.getByRole('option', { name: 'CAPA' }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith('capa');
    expect(field).toHaveTextContent('CAPA');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('picks with arrow keys and by typing', async () => {
    render(<Demo />);
    const field = screen.getByRole('combobox');
    field.focus();
    await userEvent.keyboard('{Enter}{ArrowDown}{Enter}');
    expect(field).toHaveTextContent('CAPA');
    await userEvent.keyboard('{ArrowDown}ri{Enter}');
    expect(field).toHaveTextContent('Risk');
  });

  it('searches long lists', async () => {
    render(<Demo options={many} />);
    await userEvent.click(screen.getByRole('combobox'));
    await userEvent.keyboard('person 11{Enter}');
    expect(screen.getByRole('combobox')).toHaveTextContent('Person 11');
  });

  it('Escape closes the list but not the dialog around it', async () => {
    const onClose = vi.fn();
    render(<Modal isOpen onClose={onClose} title="New"><Demo /></Modal>);
    await userEvent.click(screen.getByRole('combobox'));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});

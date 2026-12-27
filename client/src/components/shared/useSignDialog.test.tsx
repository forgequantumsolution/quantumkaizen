import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App, Button } from 'antd';
import { useSignDialog, type SignValues } from './useSignDialog';

function Harness({ run }: { run: (v: SignValues) => Promise<unknown> }) {
  const signer = useSignDialog();
  return (
    <>
      <Button onClick={() => signer.ask({ title: 'Approve & issue certificate', confirmLabel: 'Sign approval', run })}>Approve</Button>
      {signer.element}
    </>
  );
}
const mount = (run: (v: SignValues) => Promise<unknown>) => render(<App><Harness run={run} /></App>);
const fill = (reason: string, password: string) => {
  fireEvent.change(screen.getByPlaceholderText('Why is this step being taken?'), { target: { value: reason } });
  fireEvent.change(screen.getByPlaceholderText('Your e-signature'), { target: { value: password } });
};
const confirmButton = () => screen.getByRole('button', { name: 'Sign approval' });

describe('useSignDialog', () => {
  it('sends nothing until a reason of ten characters and a password are entered', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    mount(run);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Approve & issue certificate')).toBeTruthy();
    expect(confirmButton()).toHaveProperty('disabled', true);
    fill('too short', 'secret');
    expect(confirmButton()).toHaveProperty('disabled', true);
    fill('Readings checked against the certificate', '');
    expect(confirmButton()).toHaveProperty('disabled', true);
    expect(run).not.toHaveBeenCalled();
  });

  it('passes the trimmed reason and the password to the step', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    mount(run);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await screen.findByText('Approve & issue certificate');
    fill('  Readings checked against the certificate  ', 'secret');
    fireEvent.click(confirmButton());
    await waitFor(() => expect(run).toHaveBeenCalledWith({ credential: 'secret', reason: 'Readings checked against the certificate' }));
  });

  it('keeps the dialog open and shows the server message when the signature is refused', async () => {
    const run = vi.fn().mockRejectedValue({ response: { data: { error: { message: 'Signature credential is incorrect.' } } } });
    mount(run);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await screen.findByText('Approve & issue certificate');
    fill('Readings checked against the certificate', 'wrong');
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Signature credential is incorrect.')).toBeTruthy();
    expect(screen.getByText('Approve & issue certificate')).toBeTruthy();
  });
});

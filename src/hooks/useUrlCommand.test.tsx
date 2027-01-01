import React from 'react';
import { act, create } from 'react-test-renderer';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { useUrlCommand } from './useUrlCommand';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('команда из адреса применяется на каждый приход и убирает свой параметр', async () => {
  const apply = vi.fn();
  const seen = { address: '', go: (_to: string) => {} };
  const Probe = () => {
    useUrlCommand('statusFilter', apply);
    const location = useLocation();
    seen.address = location.pathname + location.search;
    seen.go = useNavigate();
    return null;
  };
  await act(async () => { create(<MemoryRouter initialEntries={['/invoices?statusFilter=overdue&tab=all']}><Probe /></MemoryRouter>); });
  expect(apply.mock.calls).toEqual([['overdue']]);
  expect(seen.address).toBe('/invoices?tab=all');

  await act(async () => { seen.go('/invoices?open=1'); });
  expect(apply).toHaveBeenCalledTimes(1);
  expect(seen.address).toBe('/invoices?open=1');

  // Тот же переход второй раз: параметр убран после первого, поэтому команда срабатывает снова.
  await act(async () => { seen.go('/invoices?statusFilter=overdue'); });
  expect(apply.mock.calls).toEqual([['overdue'], ['overdue']]);
  expect(seen.address).toBe('/invoices');
});

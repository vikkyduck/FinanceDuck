import { create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { formatCurrency } from '@/lib/invoiceCalculations';

const h = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: h.success, error: h.error, info: () => {} } }));
vi.mock('@/hooks/useVisibilityAwareInterval', () => ({ useVisibilityAwareInterval: () => false }));
vi.mock('@/components/ui/alert-dialog');
vi.mock('./CreateRecurringInvoiceDialog', () => ({ CreateRecurringInvoiceDialog: () => null }));
import { RecurringInvoicesManager } from './RecurringInvoicesManager';

const schedule = (n: number, client: string, partner: string, amount: string) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, clientId: `00000000-0000-4000-8000-00000000010${n}`,
  partnerId: `00000000-0000-4000-8000-00000000020${n}`, scheme: 'commission_based', partnerCommissionRate: '10.00', amount,
  description: null, frequency: 'monthly', dayOfMonth: '5', startDate: '2026-01-05', endDate: null, isActive: true,
  nextInvoiceDate: '2099-01-05', notes: null, hideFromAssistant: false, clients: { name: client }, partners: { name: partner },
});
const [first, second] = [schedule(1, 'ООО Ромашка', 'ИП Иванов', '50000.00'), schedule(2, 'ООО Лютик', 'ИП Петров', '70000.00')];
const server = { schedules: [first, second], deletes: [] as string[], error: null as string | null };
let tree: ReactTestRenderer, client: QueryClient;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const byTestId = (testId: string) => tree.root.findAll(node => node.props['data-testid'] === testId && typeof node.type === 'string')[0];
const text = (testId: string) => [byTestId(testId).props.children].flat().join('');
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const open = async () => {
  tree = create(<QueryClientProvider client={client}><RecurringInvoicesManager /></QueryClientProvider>);
  await wait(100);
};

beforeEach(() => {
  // Без act, как в тестах окна и страницы счёта: планировщик React сам отдаёт управление таймерам.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  vi.stubGlobal('localStorage', { getItem: () => 'test' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  Object.assign(server, { schedules: [first, second], deletes: [], error: null });
  h.success.mockClear();
  h.error.mockClear();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      server.deletes.push(url);
      if (server.error) return reply({ error: server.error }, 500);
      server.schedules = server.schedules.filter(item => !url.endsWith(`/${item.id}`));
      return reply({ success: true });
    }
    return reply(url === '/api/recurring-invoices' ? server.schedules : []);
  }));
});
afterEach(async () => {
  tree?.unmount();
  await wait(20);
  client.clear(); vi.unstubAllGlobals();
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
});

it('asks before deleting a schedule and names it', async () => {
  await open();
  byTestId(`button-delete-${first.id}`).props.onClick();
  await wait(20);
  expect(server.deletes).toEqual([]);
  expect(text('alert-dialog-title')).toBe('Удалить расписание?');
  expect(text('alert-dialog-text')).toContain(`"ООО Ромашка → ИП Иванов, ${formatCurrency(50000)}"`);

  byTestId('alert-dialog-cancel').props.onClick();
  await wait(100);
  expect(byTestId('alert-dialog')).toBeUndefined();
  expect(server.deletes).toEqual([]);
  expect(byTestId(`recurring-invoice-${first.id}`)).toBeDefined();
});

it('deletes the schedule after the confirmation', async () => {
  await open();
  byTestId(`button-delete-${first.id}`).props.onClick();
  await wait(20);
  byTestId('alert-dialog-confirm').props.onClick();
  await wait(200);
  expect(server.deletes).toEqual([`/api/recurring-invoices/${first.id}`]);
  expect(h.success).toHaveBeenCalledWith('Расписание удалено');
  expect(byTestId('alert-dialog')).toBeUndefined();
  expect(byTestId(`recurring-invoice-${first.id}`)).toBeUndefined();
  expect(byTestId(`recurring-invoice-${second.id}`)).toBeDefined();
});

it('keeps the schedule and reports the reason when the server rejects the deletion', async () => {
  await open();
  server.error = 'Failed to delete recurring invoice';
  byTestId(`button-delete-${first.id}`).props.onClick();
  await wait(20);
  byTestId('alert-dialog-confirm').props.onClick();
  await wait(200);
  expect(h.error).toHaveBeenCalledWith('Ошибка', { description: 'Failed to delete recurring invoice' });
  expect(byTestId(`recurring-invoice-${first.id}`)).toBeDefined();
});

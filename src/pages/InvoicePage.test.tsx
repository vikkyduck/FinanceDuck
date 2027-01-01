import React from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanText } from '@shared/safeText';
import { formatCurrency } from '@/lib/invoiceCalculations';

const h = vi.hoisted(() => ({
  id: '00000000-0000-4000-8000-000000000001',
  toast: vi.fn(),
  auth: { role: 'admin' as string | null, partnerId: null as string | null, clientId: null as string | null },
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => h.auth }));
vi.mock('react-router-dom', () => ({ useParams: () => ({ id: h.id }), useNavigate: () => () => {} }));
vi.mock('@/components/invoices/SignedActsSection', () => ({ SignedActsSection: () => null }));
vi.mock('@/components/ui/alert-dialog', () => {
  const Pass = ({ children }: React.PropsWithChildren) => <div>{children}</div>;
  return { AlertDialog: ({ open, onOpenChange, children }: React.PropsWithChildren<{ open: boolean; onOpenChange: (open: boolean) => void }>) =>
      open ? <div><button data-testid="status-dialog-dismiss" onClick={() => onOpenChange(false)} />{children}</div> : null,
    AlertDialogContent: Pass, AlertDialogHeader: Pass, AlertDialogTitle: Pass, AlertDialogDescription: Pass, AlertDialogFooter: Pass,
    AlertDialogCancel: Pass,
    AlertDialogAction: ({ onClick, disabled, children }: React.PropsWithChildren<{ onClick?: () => void; disabled?: boolean }>) =>
      <button data-testid="status-dialog-confirm" onClick={onClick} disabled={disabled}>{children}</button> };
});
vi.mock('@/components/shared/ReportPreviewDialog', () => ({ ReportPreviewDialog: () => null }));
vi.mock('@/hooks/useDownloadReport', () => ({ useDownloadReport: () => ({ download: () => {}, isDownloadingKey: () => false }) }));
vi.mock('@/hooks/useReportPreview', () => ({ useReportPreview: () => ({
  previewing: false, previewOpen: false, preview: null, fetchPreview: () => {}, closePreview: () => {}, confirmDownload: () => {},
}) }));
import InvoicePage from './InvoicePage';

const invoice = { id: h.id, invoiceNumber: 'N7-1', scheme: 'commission_based', status: 'sent', createdAt: '2026-10-01T00:00:00.000Z',
  clientBill: '1000.00', plannedExpenses: '0', paymentDate: '2026-11-01', partnerCommissionRate: '10.00',
  calculations: { clientBill: '1000.00', commissionRate: '10.00', commissionAmount: '100.00', netProfitAdmin: '900.00' } };
const expense = (n: number, amount: string, paidByAdmin: boolean) => ({ id: `00000000-0000-4000-8000-00000000001${n}`, invoiceId: h.id,
  description: `Расход ${n}`, amount, date: '2026-10-05', paidByAdmin });
const server = { notes: 'old' as string | null, status: 'sent', plannedExpenses: '0', expenses: [] as Array<ReturnType<typeof expense>>,
  patches: [] as Array<{ notes?: string | null; status?: string }>, error: null as string | null };
let tree: ReactTestRenderer, client: QueryClient;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const byTestId = (testId: string) => tree.root.findAll(node => node.props['data-testid'] === testId && typeof node.type === 'string')[0];
const field = () => byTestId('textarea-invoice-notes');
const save = () => byTestId('button-save-invoice-notes');
const confirm = () => byTestId('status-dialog-confirm');
const page = () => JSON.stringify(tree.toJSON());
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const open = async (role: string) => {
  h.auth.role = role;
  tree = create(<QueryClientProvider client={client}><InvoicePage /></QueryClientProvider>);
  await wait(100);
};

beforeEach(() => {
  // Без act, как в тесте окна счёта: планировщик React сам отдаёт управление таймерам.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  vi.stubGlobal('localStorage', { getItem: () => 'test' });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout, history: { length: 1 } }));
  vi.stubGlobal('HTMLFormElement', class HTMLFormElement {});
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  Object.assign(server, { notes: 'old', status: 'sent', plannedExpenses: '0', expenses: [], patches: [], error: null });
  h.toast.mockClear();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/expenses')) return reply(server.expenses);
    if (init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as { notes?: string | null; status?: string };
      server.patches.push(body);
      if (server.error) return reply({ error: server.error }, 400);
      // Сервер хранит очищенный текст: страница показывает его, а не набранное.
      if ('notes' in body) server.notes = typeof body.notes === 'string' ? cleanText(body.notes, { multiline: true }) : null;
      if (body.status) server.status = body.status;
    }
    return reply({ ...invoice, notes: server.notes, status: server.status, plannedExpenses: server.plannedExpenses });
  }));
});
afterEach(async () => {
  tree?.unmount();
  await wait(20);
  client.clear(); vi.unstubAllGlobals();
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
});

it('lets an admin edit the comment on the invoice page and shows what the server stored', async () => {
  await open('admin');
  expect(field().props.value).toBe('old');
  expect(save().props.disabled).toBe(true);
  // Поле заменяет строку «Примечания», а не дублирует её.
  expect(page()).not.toContain('Примечания');

  field().props.onChange({ target: { value: '<b>тест</b> 5 < 7' } });
  await wait(20);
  expect(field().props.value).toBe('<b>тест</b> 5 < 7');
  expect(save().props.disabled).toBe(false);

  save().props.onClick();
  await wait(200);
  expect(server.patches).toEqual([{ notes: '<b>тест</b> 5 < 7' }]);
  expect(field().props.value).toBe('тест 5 < 7');
  expect(save().props.disabled).toBe(true);
  expect(h.toast).toHaveBeenCalledWith({ title: 'Успешно', description: 'Комментарий обновлён' });
});

it('saves an emptied comment as no comment', async () => {
  await open('admin');
  field().props.onChange({ target: { value: '   ' } });
  await wait(20);
  save().props.onClick();
  await wait(200);
  expect(server.patches).toEqual([{ notes: null }]);
  expect(field().props.value).toBe('');
});

it('keeps the typed text and reports the reason when the server rejects the comment', async () => {
  await open('admin');
  server.error = 'Некорректный комментарий';
  field().props.onChange({ target: { value: 'новый текст' } });
  await wait(20);
  save().props.onClick();
  await wait(200);
  expect(field().props.value).toBe('новый текст');
  expect(save().props.disabled).toBe(false);
  expect(h.toast).toHaveBeenCalledWith({ title: 'Ошибка', description: 'Некорректный комментарий', variant: 'destructive' });
});

it.each(['assistant', 'accountant'])('gives the %s the same comment field as in the details dialog', async role => {
  await open(role);
  expect(field().props.value).toBe('old');
});

it.each(['partner', 'client'])('leaves the comment read-only for the %s', async role => {
  await open(role);
  expect(field()).toBeUndefined();
  expect(save()).toBeUndefined();
  expect(page()).toContain('Примечания');
  expect(page()).toContain('old');
});

it('asks before marking the invoice paid, as the details dialog does', async () => {
  await open('admin');
  byTestId('button-mark-paid').props.onClick();
  await wait(20);
  expect(server.patches).toEqual([]);
  expect(page()).toContain('Изменить статус счёта?');
  expect(page()).toContain('оплата получена от клиента');

  byTestId('status-dialog-dismiss').props.onClick();
  await wait(20);
  expect(confirm()).toBeUndefined();
  expect(server.patches).toEqual([]);

  byTestId('button-mark-paid').props.onClick();
  await wait(20);
  confirm().props.onClick();
  await wait(200);
  expect(server.patches).toEqual([{ status: 'paid' }]);
  expect(h.toast).toHaveBeenCalledWith({ title: 'Успешно', description: 'Статус обновлён' });
  expect(confirm()).toBeUndefined();
  // Оплаченный счёт: значок статуса новый, блока «Действия» больше нет.
  expect(page()).toContain('Оплачен');
  expect(byTestId('button-mark-paid')).toBeUndefined();
  expect(byTestId('button-cancel')).toBeUndefined();
});

it('warns about the unspent reserve before marking the invoice paid', async () => {
  // Резерв 500, партнёр потратил из него 200; расход администратора резерв не уменьшает.
  Object.assign(server, { plannedExpenses: '500.00', expenses: [expense(1, '200.00', false), expense(2, '100.00', true)] });
  await open('admin');
  byTestId('button-mark-paid').props.onClick();
  await wait(20);
  expect(page()).toContain('Работы ещё не завершены!');
  expect(page()).toContain(formatCurrency(300));
  expect(page()).toContain('Всё равно отметить оплаченным');
  expect(server.patches).toEqual([]);
});

it('asks before cancelling the invoice', async () => {
  await open('admin');
  byTestId('button-cancel').props.onClick();
  await wait(20);
  expect(server.patches).toEqual([]);
  expect(page()).toContain('не будет учитываться в расчётах');

  confirm().props.onClick();
  await wait(200);
  expect(server.patches).toEqual([{ status: 'cancelled' }]);
  expect(byTestId('button-cancel')).toBeUndefined();
});

it('sends a draft without a confirmation, as the details dialog does', async () => {
  server.status = 'draft';
  await open('admin');
  byTestId('button-mark-sent').props.onClick();
  await wait(200);
  expect(server.patches).toEqual([{ status: 'sent' }]);
  expect(confirm()).toBeUndefined();
  expect(h.toast).toHaveBeenCalledWith({ title: 'Успешно', description: 'Статус обновлен' });
  expect(byTestId('button-mark-paid')).toBeDefined();
});

it('keeps the status and reports the reason when the server rejects the change', async () => {
  await open('admin');
  server.error = 'Счёт закрыт для изменений';
  byTestId('button-mark-paid').props.onClick();
  await wait(20);
  confirm().props.onClick();
  await wait(200);
  expect(server.patches).toEqual([{ status: 'paid' }]);
  expect(h.toast).toHaveBeenCalledWith({ title: 'Ошибка', description: 'Счёт закрыт для изменений', variant: 'destructive' });
  expect(confirm()).toBeUndefined();
  expect(byTestId('button-mark-paid')).toBeDefined();
});

import React from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanText } from '@shared/safeText';

const h = vi.hoisted(() => ({
  id: '00000000-0000-4000-8000-000000000001',
  toast: vi.fn(),
  auth: { role: 'admin' as string | null, partnerId: null as string | null, clientId: null as string | null },
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => h.auth }));
vi.mock('react-router-dom', () => ({ useParams: () => ({ id: h.id }), useNavigate: () => () => {} }));
vi.mock('@/components/invoices/SignedActsSection', () => ({ SignedActsSection: () => null }));
vi.mock('@/components/shared/ReportPreviewDialog', () => ({ ReportPreviewDialog: () => null }));
vi.mock('@/hooks/useDownloadReport', () => ({ useDownloadReport: () => ({ download: () => {}, isDownloadingKey: () => false }) }));
vi.mock('@/hooks/useReportPreview', () => ({ useReportPreview: () => ({
  previewing: false, previewOpen: false, preview: null, fetchPreview: () => {}, closePreview: () => {}, confirmDownload: () => {},
}) }));
import InvoicePage from './InvoicePage';

const invoice = { id: h.id, invoiceNumber: 'N7-1', scheme: 'commission_based', status: 'sent', createdAt: '2026-10-01T00:00:00.000Z',
  clientBill: '1000.00', plannedExpenses: '0', paymentDate: '2026-11-01', partnerCommissionRate: '10.00',
  calculations: { clientBill: '1000.00', commissionRate: '10.00', commissionAmount: '100.00', netProfitAdmin: '900.00' } };
const server = { notes: 'old' as string | null, patches: [] as Array<{ notes: string | null }>, reject: false };
let tree: ReactTestRenderer, client: QueryClient;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const byTestId = (testId: string) => tree.root.findAll(node => node.props['data-testid'] === testId && typeof node.type === 'string')[0];
const field = () => byTestId('textarea-invoice-notes');
const save = () => byTestId('button-save-invoice-notes');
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
  Object.assign(server, { notes: 'old', patches: [], reject: false });
  h.toast.mockClear();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/expenses')) return reply([]);
    if (init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as { notes: string | null };
      server.patches.push(body);
      if (server.reject) return reply({ error: 'Некорректный комментарий' }, 400);
      // Сервер хранит очищенный текст: страница показывает его, а не набранное.
      server.notes = typeof body.notes === 'string' ? cleanText(body.notes, { multiline: true }) : null;
    }
    return reply({ ...invoice, notes: server.notes });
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
  server.reject = true;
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

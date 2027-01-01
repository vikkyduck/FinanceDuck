import { it, expect, vi } from 'vitest';
import express from 'express';
import { once } from 'node:events';
import ExcelJS from 'exceljs';
import { createExportRouter } from './routes/export';
import { createActsRouter } from './routes/acts';
import type { AuthMiddleware } from './middleware';
import type { ExportStore, ActsStore } from './routeStores';

async function withServer(router: express.Router, run: (url: string) => Promise<void>) {
  const app = express(); app.use(express.json(), router);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('Missing address');
  try { await run(`http://127.0.0.1:${address.port}`); } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}
const authenticate: AuthMiddleware = async (req, _res, next) => { req.user = { role: 'admin', token: { id: 'actor', role: 'admin' } as never }; next(); };
it('streams a multi-batch XLSX with all invoices and matching expenses without the legacy all-rows API', async () => {
  const batches = [Array.from({ length: 200 }, (_, i) => ({ id: `i-${i}`, clientId: 'client', invoiceNumber: `INV-${i}`, status: 'paid', scheme: 'agency_30', clientBill: '1000', client: { id: 'client', name: 'Client' } })), [{ id: 'i-200', clientId: 'client', invoiceNumber: 'INV-200', status: 'paid', scheme: 'agency_30', clientBill: '2000', client: { id: 'client', name: 'Client' } }]];
  const getInvoices = vi.fn(() => { throw new Error('Unbounded read'); });
  const storage = { getInvoices,
    async *invoiceExportPages() { yield* batches; },
    async *expenseExportPages(ids: string[]) { yield [{ invoiceId: ids[0], description: 'cost', amount: '10', date: '2026-10-17', paidByAdmin: true }]; },
  } as unknown as ExportStore;
  await withServer(createExportRouter(storage, authenticate), async url => {
    const response = await fetch(`${url}/api/admin/export`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ exportTypes: ['invoices', 'expenses'] }) });
    expect(response.status).toBe(200); expect(response.headers.get('content-type')).toContain('spreadsheetml');
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()) as never);
    expect(workbook.getWorksheet('Счета')!.rowCount).toBe(202);
    expect(workbook.getWorksheet('Счета')!.getCell('A202').value).toBe('INV-200');
    expect(workbook.getWorksheet('Расходы')!.rowCount).toBe(3);
    expect(getInvoices).not.toHaveBeenCalled();
  });
});
it('authorizes the parent before reading or streaming any document bytes', async () => {
  const read = vi.fn(), open = vi.fn();
  const storage = { getSignedAct: vi.fn(async () => ({ id: 'a', invoiceId: 'foreign', actType: 'company' })), getInvoiceForRole: vi.fn(async () => null), readSignedActData: read, openSignedActFile: open } as unknown as ActsStore;
  await withServer(createActsRouter(storage, authenticate), async url => {
    for (const endpoint of ['download', 'content']) expect((await fetch(`${url}/api/acts/a/${endpoint}`)).status).toBe(404);
    expect(read).not.toHaveBeenCalled(); expect(open).not.toHaveBeenCalled();
  });
});

it('rejects malformed export filters before starting an XLSX stream', async () => {
  await withServer(createExportRouter({} as ExportStore, authenticate), async url => {
    for (const body of [{ exportTypes: [] }, { dateFrom: '2026-02-30' }, { statuses: 'paid' }]) {
      const response = await fetch(`${url}/api/admin/export`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      expect(response.status).toBe(400); expect(response.headers.get('content-type')).toContain('application/json');
    }
  });
});

it('bounds printable client reports before rendering and never silently truncates them', async () => {
  const clientId = '00000000-0000-4000-8000-000000000001';
  let pagesRead = 0;
  const storage = { async *invoiceExportPages() {
    for (let batch = 0; batch < 30; batch++) {
      pagesRead++;
      yield Array.from({ length: 200 }, () => ({ clientId, status: 'paid' }));
    }
  } } as unknown as ExportStore;
  await withServer(createExportRouter(storage, authenticate), async url => {
    for (const endpoint of ['client-report/preview', 'client-report-print', 'client-report-pdf', 'client-report']) {
      pagesRead = 0;
      const response = await fetch(`${url}/api/admin/export/${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId }) });
      expect(response.status).toBe(413);
      expect((await response.json()).error).toContain('2000');
      expect(pagesRead).toBe(11);
    }
  });
});

it('отчёт клиенту раскладывает бюджет по гибкой агентской схеме в печати, PDF и Excel', async () => {
  const clientId = '00000000-0000-4000-8000-000000000001';
  const invoice = (invoiceNumber: string, scheme: string, clientBill: string, calculations: Record<string, string>) => ({
    id: `id-${invoiceNumber}`, clientId, partnerId: 'partner', invoiceNumber, scheme, status: 'paid', clientBill, paymentDate: '2026-11-20',
    clientTitle: `За что ${invoiceNumber}`, notes: 'примечание', createdAt: '2026-11-01T00:00:00.000Z', client: { id: clientId, name: 'Клиент' }, calculations: { clientBill, ...calculations } });
  const rows = [
    // Гибкая «Агентская»: комиссия агентства 25 %, процент хранится в расчёте счёта.
    invoice('FLEX-1', 'agency', '100000.00', { commissionRate: '25.00', agencyMargin: '25000.00', clientBaseAfterMargin: '75000.00', executorExpensesTotal: '5000.00', clientRemaining: '70000.00' }),
    // Старая строка без сохранённого бюджета: бюджет — сумма минус комиссия агентства.
    invoice('FLEX-2', 'agency', '2000.00', { commissionRate: '10.00', agencyMargin: '200.00' }),
    invoice('A30-1', 'agency_30', '10000.00', { agencyMargin: '3000.00', clientBaseAfterMargin: '7000.00', executorExpensesTotal: '0.00', clientRemaining: '7000.00' }),
    invoice('CB-1', 'commission_based', '50000.00', { commissionRate: '12.00', commissionAmount: '6000.00', executorExpensesTotal: '1000.00', clientRemaining: '0.00' }),
  ];
  const storage = { async *invoiceExportPages() { yield rows; } } as unknown as ExportStore;
  const asClient: AuthMiddleware = async (req, _res, next) => { req.user = { role: 'client', clientId, token: { id: 'actor', role: 'client' } as never }; next(); };
  await withServer(createExportRouter(storage, asClient), async url => {
    const post = (endpoint: string) => fetch(`${url}/api/admin/export/${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

    const html = (await (await post('client-report-print')).text()).replace(/\s+/g, ' ');
    const [agencyTable, closedTable] = html.split('<h2>').slice(1);
    for (const shown of ['FLEX-1', '(25%)', 'За что FLEX-1', 'FLEX-2', '(10%)', 'A30-1', '(30%)']) expect(agencyTable, shown).toContain(shown);
    expect(closedTable).toContain('CB-1');
    expect(closedTable).not.toContain('FLEX-1');
    // «Доступно вам»: 75 000 + 1 800 + 7 000 после комиссии агентства и 50 000 по клиентской схеме.
    const card = (label: string) => html.match(new RegExp(`${label}</div><div class="value">([^<]*)<`))![1].replace(/\D/g, '');
    expect([card('Доступно вам'), card('Потрачено'), card('Осталось')]).toEqual(['133800', '5000', '78800']);
    // Предпросмотр считает остаток по тем же строкам, что печать, PDF и Excel.
    expect((await (await post('client-report/preview')).json()).totalRemaining).toBe(78800);

    const xlsx = await post('client-report');
    expect(xlsx.status).toBe(200);
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(Buffer.from(await xlsx.arrayBuffer()) as never);
    const sheetRows = (name: string) => {
      const found: unknown[][] = [];
      workbook.getWorksheet(name)!.eachRow((row, index) => { if (index > 1) found.push((row.values as unknown[]).slice(1, 10)); });
      return found;
    };
    expect(sheetRows('Открытая комиссия')).toEqual(expect.arrayContaining([
      ['FLEX-1', 'Оплачен', 100000, '25%', 25000, 75000, 5000, 70000, 'За что FLEX-1'],
      ['FLEX-2', 'Оплачен', 2000, '10%', 200, 1800, 0, 1800, 'За что FLEX-2'],
      ['A30-1', 'Оплачен', 10000, '30%', 3000, 7000, 0, 7000, 'За что A30-1'],
    ]));
    expect(sheetRows('Счета').map(row => row[0])).toEqual(['CB-1']);

    const pdf = await post('client-report-pdf');
    expect(pdf.status).toBe(200);
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString()).toBe('%PDF');
  });
});

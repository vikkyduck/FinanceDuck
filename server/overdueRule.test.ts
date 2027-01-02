import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createTestDb, type TestDb } from './test/testDb';
import type { db as productionDb } from './db';
import * as s from '../shared/schema';
import { createInvoice, getInvoices, getInvoiceListMetadata } from './repositories/invoiceRepo';
import { getAlertCounts, getOverdueInvoices, getOverdueInvoicesDetailed, getPriorityActions } from './repositories/alertsRepo';
import { getDashboardInvoices } from './repositories/dashboardRepo';
import { getReceivables } from './repositories/partnerDebtRepo';
import { DatabaseStorage } from './storage';
import { InvoiceCommands } from './services/invoiceCommands';

// Барьер: «счёт просрочен» везде значит одно и то же — счёт в статусе «Отправлен»,
// и плановая дата оплаты раньше сегодняшнего дня. Правило записано один раз: overdueInvoice в invoiceQuery.ts.

let db: TestDb;
let close: () => Promise<void>;
let actorId: string;
let ownerId: string;
let clientId: string;
let today: string;
const asDb = () => db as unknown as typeof productionDb;
const day = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
const numbers = (rows: Array<{ invoiceNumber: string | null }>) => rows.map(row => row.invoiceNumber).sort();

// Просрочены по правилу. Остальные счета из набора — нет.
const OVERDUE = ['ARCHIVED', 'EXTERNAL', 'HIDDEN', 'LATE-1', 'LATE-40', 'RETURNED'];
const DAYS = { ARCHIVED: 10, EXTERNAL: 1, HIDDEN: 1, 'LATE-1': 1, 'LATE-40': 40, RETURNED: 10 };

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  today = (await db.execute<{ today: string }>(sql`SELECT CURRENT_DATE::text AS today`)).rows[0].today;
  const [actor] = await db.insert(s.accessTokens).values({ code: 'OVERDUE-RULE', role: 'admin' }).returning();
  const [owner] = await db.insert(s.partners).values({ name: 'Клиенты платят владельцу', directToOwner: true }).returning();
  const [external] = await db.insert(s.partners).values({ name: 'Внешний партнёр' }).returning();
  const [client] = await db.insert(s.clients).values({ name: 'Клиент' }).returning();
  actorId = actor.id; ownerId = owner.id; clientId = client.id;
  const commands = new InvoiceCommands(asDb());
  const admin = { role: 'admin' as const, tokenId: actorId };
  const make = (invoiceNumber: string, status: string, paymentDate: string | null, extra: { partnerId?: string; hideFromAssistant?: boolean } = {}) =>
    createInvoice(asDb(), { invoiceNumber, clientId, partnerId: ownerId, scheme: 'partner_10', createdBy: actorId, status, paymentDate, ...extra }, { clientBill: '100000' });

  await make('LATE-1', 'sent', day(-1));
  await make('LATE-40', 'sent', day(-40));
  await make('EXTERNAL', 'sent', day(-1), { partnerId: external.id });
  await make('HIDDEN', 'sent', day(-1), { hideFromAssistant: true });
  // Как на экране: оплату отметили полем «Фактическая дата оплаты», потом вернули счёт в «Отправлен» списком статусов.
  const returned = await make('RETURNED', 'sent', day(-10));
  await commands.update(admin, returned.id, { actualPaymentDate: day(-5), status: 'paid' });
  await commands.update(admin, returned.id, { status: 'sent' });
  const archived = await make('ARCHIVED', 'sent', day(-10));
  await commands.setArchived(admin, archived.id, { archived: true });

  await make('TODAY', 'sent', day(0));
  await make('TOMORROW', 'sent', day(1));
  await make('UNDATED', 'sent', null);
  await make('DRAFT', 'draft', day(-10));
  await make('CANCELLED', 'cancelled', day(-10));
  await make('PAID', 'paid', day(-10));
});
afterAll(async () => { await close(); });

const overdueList = (role: s.UserRole, archive?: 'active' | 'all') =>
  getInvoices(asDb(), role, role === 'partner' ? ownerId : undefined, role === 'client' ? clientId : undefined, { status: 'overdue', archive, page: 1, limit: 100 });

describe('единое правило просрочки', () => {
  it('вкладка «Просроченные» и число на ней', async () => {
    expect(numbers(await overdueList('admin', 'all'))).toEqual(OVERDUE);
    expect(numbers(await overdueList('admin', 'active'))).toEqual(OVERDUE.filter(number => number !== 'ARCHIVED'));
    expect((await getInvoiceListMetadata(asDb(), { role: 'admin' }, { status: 'overdue', archive: 'active' })).statusCounts.overdue).toBe(5);
    expect((await getInvoiceListMetadata(asDb(), { role: 'admin' }, { status: 'overdue', archive: 'all' })).statusCounts.overdue).toBe(6);
  });

  it('значок в меню считает те же счета, что открывает список по нажатию', async () => {
    // Администратору список открывается на рабочих счетах, без архива.
    expect((await getAlertCounts(asDb(), { role: 'admin' })).overdueInvoices).toBe((await overdueList('admin', 'active')).length);
    expect((await getAlertCounts(asDb(), { role: 'admin' })).overdueInvoices).toBe(5);
    // У ассистента архива нет, скрытые от него счета не считаются.
    expect(numbers(await overdueList('assistant'))).toEqual(OVERDUE.filter(number => number !== 'HIDDEN'));
    expect((await getAlertCounts(asDb(), { role: 'assistant' })).overdueInvoices).toBe(5);
  });

  it('карточка «Долги к сбору» считает и архивные счета: архив сумм не меняет', async () => {
    expect(numbers(await getDashboardInvoices(asDb(), 0, 0, 'overdue'))).toEqual(OVERDUE);
  });

  it('«Нам должны»: должен каждый отправленный счёт, просрочен — по тому же правилу', async () => {
    // Восемь отправленных счетов партнёра, клиенты которого платят владельцу; пять из них просрочены.
    expect((await getReceivables(asDb())).clients).toEqual({ total: 800000, count: 8, overdueTotal: 500000, overdueCount: 5 });
  });

  it('списки просроченных платежей и срочные действия', async () => {
    const plain = await getOverdueInvoices(asDb());
    expect(Object.fromEntries(plain.map(row => [row.invoiceNumber, row.daysOverdue]))).toEqual(DAYS);
    expect(plain[0].invoiceNumber).toBe('LATE-40');
    const detailed = await getOverdueInvoicesDetailed(asDb(), { role: 'admin' });
    expect(Object.fromEntries(detailed.map(row => [row.invoice_number, row.overdue_days]))).toEqual(DAYS);
    expect(detailed.find(row => row.invoice_number === 'LATE-40')?.priority_level).toBe('high');
    expect((await getOverdueInvoicesDetailed(asDb(), { role: 'assistant' })).map(row => row.invoice_number).sort())
      .toEqual(OVERDUE.filter(number => number !== 'HIDDEN'));
    const actions = (await getPriorityActions(asDb(), { role: 'admin' })).filter(action => action.type === 'overdue');
    expect(actions.map(action => action.title).sort()).toEqual(
      ['Просрочен на 1 дн.', 'Просрочен на 1 дн.', 'Просрочен на 10 дн.', 'Просрочен на 10 дн.', 'Просрочен на 40 дн.']);
  });

  it('счётчик просроченных в общей статистике', async () => {
    expect((await new DatabaseStorage(asDb()).getDashboardStats('admin')).overdueInvoices).toBe(6);
  });

  it('возврат из «Оплачен» в «Отправлен» дату оплаты не стирает, счёт просрочен по статусу', async () => {
    const [returned] = await db.select().from(s.invoices).where(eq(s.invoices.invoiceNumber, 'RETURNED'));
    expect({ status: returned.status, actualPaymentDate: returned.actualPaymentDate }).toEqual({ status: 'sent', actualPaymentDate: day(-5) });
  });
});

describe('правило записано один раз', () => {
  const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [full] : [];
  });
  // Своя сверка срока оплаты с сегодняшним днём: в запросе (CURRENT_DATE, ${today…}) или в коде (today, now).
  const ownComparison = /payment_?date\b[^\n;]{0,16}(?:<|>=)\s*(?:CURRENT_DATE|\$\{\s*(?:today|now)|today\b|now\b)/i;

  it('срок оплаты сравнивается с сегодняшним днём только в invoiceQuery.ts', () => {
    const root = import.meta.dirname;
    const found = sources(root).filter(file => ownComparison.test(readFileSync(file, 'utf8'))).map(file => path.relative(root, file));
    expect(found).toEqual(['invoiceQuery.ts']);
  });
});

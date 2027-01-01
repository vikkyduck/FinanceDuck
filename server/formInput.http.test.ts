import { afterAll, describe, expect, it } from 'vitest';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { desc, eq, sql } from 'drizzle-orm';
import { createApp } from './app';
import { createTestDb } from './test/testDb';
import type { db as productionDb } from './db';
import { createSession } from './repositories/userRepo';
import { createInvoice } from './repositories/invoiceRepo';
import * as s from '../shared/schema';

// Формы целиком: настоящие сессии, маршруты, команды и SQL. В базу должен попадать
// только очищенный текст, а текст с SQL внутри — оставаться просто текстом.
const { db, close } = await createTestDb();
const database = db as unknown as typeof productionDb;
const sessions: Record<string, Record<string, string>> = {};
const [partner] = await db.insert(s.partners).values({ name: 'FORM Partner' }).returning();
const [client] = await db.insert(s.clients).values({ name: 'FORM Client', partnerId: partner.id }).returning();
let actorId = '';
for (const [name, fields] of Object.entries({
  admin: { role: 'admin' }, assistant: { role: 'assistant' }, client: { role: 'client', clientId: client.id },
} as const)) {
  const [token] = await db.insert(s.accessTokens).values({ code: `FORM-${name.toUpperCase()}`, ...fields }).returning();
  if (name === 'admin') actorId = token.id;
  const session = await createSession(database, token.id);
  sessions[name] = { Cookie: `session_id=${encodeURIComponent(session.sessionId)}`, 'X-CSRF-Token': session.csrfToken, 'Content-Type': 'application/json' };
}
const invoice = (number: string, values: Partial<s.InsertInvoice> = {}) => createInvoice(database, {
  partnerId: partner.id, clientId: client.id, createdBy: actorId, invoiceNumber: number, scheme: 'agency_30', status: 'sent', clientBill: '1000', ...values });
const first = await invoice('FORM-1');
const second = await invoice('FORM-2');

const app = createApp({ database });
const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
const address = server.address(); assert(address && typeof address !== 'string');
const base = `http://127.0.0.1:${address.port}`;
async function request(role: string | null, path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(role ? sessions[role] : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); await close(); });

const SCRIPT = '<script>alert(1)</script>';
// Ничего похожего на начало тега и ни одного управляющего символа. Почта в скобках не в счёт.
// eslint-disable-next-line no-control-regex
const unsafe = (value: unknown) => /<(?=\/?[A-Za-z]|!--)|[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
  .test(String(value ?? '').replace(/<[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}>/g, ''));
const lastLog = async (actionType: s.AssistantActionType) =>
  (await db.select().from(s.assistantActionLogs).where(eq(s.assistantActionLogs.actionType, actionType)).orderBy(desc(s.assistantActionLogs.createdAt)).limit(1))[0];

describe('вход', () => {
  it('разметка, скрипт и нулевой байт в поле кода — это просто неверный код', async () => {
    for (const code of [`${SCRIPT}\u0000x`, 'A\u0000B', '<img src=x onerror=alert(1)>', "' OR '1'='1", "'; DROP TABLE access_tokens; --"]) {
      const response = await request(null, '/api/auth/login', 'POST', { code });
      expect(response.status, JSON.stringify(code)).toBe(401);
      expect(response.body.error).toBe('invalid_code');
    }
    const attempts = await db.select().from(s.loginRateLimits);
    expect(attempts.length).toBeGreaterThan(0);
    for (const row of attempts) expect(unsafe(row.code), row.code).toBe(false);
    expect((await db.select().from(s.accessTokens)).length).toBe(3);
  });

  it('настоящий код по-прежнему пускает, браузер из заголовка сохраняется очищенным', async () => {
    const response = await request(null, '/api/auth/login', 'POST', { code: '  form-admin ' }, { 'User-Agent': `Mozilla/5.0 ${SCRIPT}<b>Test</b>` });
    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe('admin');
    const [session] = await db.select().from(s.userSessions).orderBy(desc(s.userSessions.createdAt)).limit(1);
    expect(session.userAgent).toBe('Mozilla/5.0 Test');
  });

  it('код доступа с разметкой или чужим id не создаётся', async () => {
    expect((await request('admin', '/api/access-tokens', 'POST', { code: '<b>VIP</b>', role: 'assistant' })).status).toBe(400);
    expect((await request('admin', '/api/access-tokens', 'POST', { code: 'A\u0000B', role: 'assistant' })).status).toBe(400);
    expect((await request('admin', '/api/access-tokens', 'POST', { code: 'FORM-P', role: 'partner', partnerId: "1' OR '1'='1" })).status).toBe(400);
    const created = await request('admin', '/api/access-tokens', 'POST', { code: 'FORM-NEW-1', role: 'client', clientId: client.id, partnerId: null });
    expect(created.status).toBe(201);
    expect(created.body.code).toBe('FORM-NEW-1');
  });
});

describe('клиенты и партнёры', () => {
  it('клиент сохраняется очищенным, журнал — тоже', async () => {
    const response = await request('assistant', '/api/clients', 'POST', {
      name: `<b>ООО</b> «Ромашка»${SCRIPT}`, contactPerson: 'Иван\r\nПетров\u0000 <ivan@example.com>', phone: '+7 (999) <img src=x onerror=alert(1)>123-45-67',
      telegram: '@romashka\u202E', tgChatId: ' -1001234567890 ', partnerIds: [partner.id], id: 'ignored', createdAt: 'ignored',
    });
    expect(response.status).toBe(201);
    const [row] = await db.select().from(s.clients).where(eq(s.clients.id, response.body.id));
    expect(row).toMatchObject({ name: 'ООО «Ромашка»', contactPerson: 'Иван Петров <ivan@example.com>', phone: '+7 (999) 123-45-67', telegram: '@romashka', tgChatId: '-1001234567890', partnerId: partner.id });
    const log = await lastLog('create_client');
    expect(log.entityId).toBe(row.id);
    expect(unsafe(log.details) || unsafe(log.description)).toBe(false);
    expect(JSON.parse(log.details!)).toMatchObject({ name: 'ООО «Ромашка»', partnerIds: [partner.id] });
  });

  it('неверный ввод отклоняется до записи', async () => {
    const before = (await db.select().from(s.clients)).length;
    for (const body of [{ name: SCRIPT }, { name: { $ne: null } }, { name: ['a'] }, { name: 'x'.repeat(301) }, {}, { name: 'Ок', email: 42 },
      { name: 'Ок', partnerIds: ['not-an-id'] }, { name: 'Ок', tgBotToken: '1/../../getUpdates?' }]) {
      expect((await request('admin', '/api/clients', 'POST', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await db.select().from(s.clients)).length).toBe(before);
  });

  it('правка клиента: токен бота принимается только настоящего вида и не попадает в журнал', async () => {
    const token = '1234567890:AAH-abcdefghijklmnopqrstuvwxyz_012345';
    const updated = await request('admin', `/api/clients/${client.id}`, 'PATCH', { contactPerson: '<i>Мария</i>', tgBotToken: token, partnerIds: [partner.id] });
    expect(updated.status).toBe(200);
    expect(updated.body.hasTgBotToken).toBe(true);
    const [row] = await db.select().from(s.clients).where(eq(s.clients.id, client.id));
    expect(row).toMatchObject({ name: 'FORM Client', contactPerson: 'Мария', tgBotToken: token });
    expect((await lastLog('update_client')).details).not.toContain(token);
    expect((await request('admin', `/api/clients/${client.id}`, 'PATCH', { name: '' })).status).toBe(400);
    expect((await request('admin', `/api/clients/${client.id}`, 'PATCH', { tgBotToken: null, contactPerson: null })).status).toBe(200);
    expect((await request('admin', `/api/clients/${client.id}/partners`, 'PUT', { partnerIds: ['x'] })).status).toBe(400);
    expect((await request('admin', `/api/clients/${client.id}/partners`, 'PUT', { partnerIds: [partner.id, ''] })).status).toBe(200);
  });

  it('правка клиента не администратором не трогает связи с партнёрами', async () => {
    const state = async () => ({
      links: (await db.select().from(s.clientPartners).where(eq(s.clientPartners.clientId, client.id))).map(row => row.partnerId),
      row: (await db.select().from(s.clients).where(eq(s.clients.id, client.id)))[0],
    });
    const linked = { links: [partner.id], row: expect.objectContaining({ partnerId: partner.id }) };
    expect((await request('admin', `/api/clients/${client.id}/partners`, 'PUT', { partnerIds: [partner.id] })).status).toBe(200);
    expect(await state()).toMatchObject(linked);

    // Ассистенту связи клиента не показывают, поэтому его окно присылает пустой список.
    expect((await request('assistant', `/api/clients/${client.id}`, 'PATCH', { phone: '+7 900 000-00-00', partnerIds: [] })).status).toBe(200);
    expect(await state()).toMatchObject({ ...linked, row: expect.objectContaining({ partnerId: partner.id, phone: '+7 900 000-00-00' }) });
    expect((await lastLog('update_client')).details).not.toContain('partnerIds');

    // Администратор видит связи и по-прежнему может их снять и вернуть.
    expect((await request('admin', `/api/clients/${client.id}`, 'PATCH', { partnerIds: [] })).status).toBe(200);
    expect(await state()).toMatchObject({ links: [], row: expect.objectContaining({ partnerId: null }) });
    expect((await request('admin', `/api/clients/${client.id}`, 'PATCH', { partnerIds: [partner.id] })).status).toBe(200);
    expect(await state()).toMatchObject(linked);
  });

  it('партнёр сохраняется очищенным, мусор в ставке отклоняется', async () => {
    const created = await request('admin', '/api/partners', 'POST', { name: `Партнёр${SCRIPT} <b>№1</b>`, email: 'a@b.ru\nBcc: x@y.ru', commissionRate: 12.5, leverageRole: 'external' });
    expect(created.status).toBe(201);
    const [row] = await db.select().from(s.partners).where(eq(s.partners.id, created.body.id));
    expect(row).toMatchObject({ name: 'Партнёр №1', email: 'a@b.ru Bcc: x@y.ru', commissionRate: '12.50', leverageRole: 'external' });
    expect(unsafe((await lastLog('create_partner')).details)).toBe(false);
    expect((await request('admin', '/api/partners', 'POST', { name: 'Ок', commissionRate: 'banana' })).status).toBe(400);
    expect((await request('admin', '/api/partners', 'POST', { name: '<b></b>' })).status).toBe(400);
    expect((await request('admin', `/api/partners/${partner.id}`, 'PATCH', { name: '' })).status).toBe(400);
    expect((await request('admin', `/api/partners/${partner.id}`, 'PATCH', { phone: '+7 999\u0000' })).body.phone).toBe('+7 999');
  });
});

describe('счета, расходы, переносы', () => {
  it('счёт: текст очищается в базе и в журнале, обычные знаки «<» и «>» остаются', async () => {
    const created = await request('admin', '/api/invoices', 'POST', { invoiceNumber: ' FORM-3\n<b>A</b> ', clientId: client.id, partnerId: partner.id, scheme: 'agency_30',
      clientBill: '1000', notes: `Маржа <20%, план >30%\r\n${SCRIPT}<a href="javascript:alert(1)">ссылка</a>`, description: 'Тренинг <i>для</i> руководителей\u0000', clientTitle: '<h1>Заголовок</h1>' });
    expect(created.status).toBe(201);
    const [row] = await db.select().from(s.invoices).where(eq(s.invoices.id, created.body.id));
    expect(row).toMatchObject({ invoiceNumber: 'FORM-3 A', notes: 'Маржа <20%, план >30%\nссылка', description: 'Тренинг для руководителей', clientTitle: 'Заголовок' });
    const log = await lastLog('create_invoice');
    expect(unsafe(log.details) || unsafe(log.description)).toBe(false);
    expect(JSON.parse(log.details!).input.notes).toBe(row.notes);

    const updated = await request('admin', `/api/invoices/${row.id}`, 'PATCH', { notes: `новая${SCRIPT} заметка` });
    expect(updated.status).toBe(200);
    expect(updated.body.notes).toBe('новая заметка');
    expect(unsafe((await lastLog('update_invoice')).details)).toBe(false);
    expect((await request('admin', `/api/invoices/${row.id}`, 'PATCH', { invoiceNumber: '<b></b>' })).status).toBe(400);
  });

  it('расход: закодированная разметка раскодируется и вырезается', async () => {
    const created = await request('assistant', `/api/invoices/${first.id}/expenses`, 'POST', { description: '&lt;script&gt;alert(1)&lt;/script&gt;Такси &quot;до&quot; офиса https:&#x2F;&#x2F;taxi.example&#x2F;1', amount: '100' });
    expect(created.status).toBe(201);
    expect(created.body.description).toBe('Такси "до" офиса https://taxi.example/1');
    expect(unsafe((await lastLog('create_expense')).details)).toBe(false);
    expect((await request('assistant', `/api/expenses/${created.body.id}`, 'PATCH', { description: `Поезд${SCRIPT}` })).body.description).toBe('Поезд');
    expect((await request('assistant', `/api/invoices/${first.id}/expenses`, 'POST', { description: SCRIPT, amount: '100' })).status).toBe(400);
  });

  it('перенос: комментарий очищается', async () => {
    const response = await request('admin', '/api/invoices/transfer', 'POST', { fromInvoiceId: second.id, toInvoiceId: first.id, amount: 100, notes: `<i>перенос</i>${SCRIPT}` });
    expect(response.status).toBe(201);
    const [row] = await db.select().from(s.invoiceTransfers).where(eq(s.invoiceTransfers.id, response.body.id));
    expect(row.notes).toBe('перенос');
    expect((await request('admin', '/api/invoices/transfer', 'POST', { fromInvoiceId: { id: second.id }, toInvoiceId: first.id, amount: 1 })).status).toBe(400);
  });

  it('ссылка на закрывающий документ: только http(s)', async () => {
    for (const link of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'disk.yandex.ru/d/abc', 'https://ok.example/<script>', { href: 'x' }]) {
      expect((await request('admin', `/api/invoices/${first.id}/closing-document`, 'PATCH', { closingDocumentUrl: link })).status, JSON.stringify(link)).toBe(400);
      expect((await request('admin', `/api/invoices/${first.id}`, 'PATCH', { closingDocumentUrl: link })).status, JSON.stringify(link)).toBe(400);
    }
    const saved = await request('admin', `/api/invoices/${first.id}/closing-document`, 'PATCH', { closingDocumentUrl: ' https://disk.yandex.ru/d/abc?x=1&y=2 ' });
    expect(saved.status).toBe(200);
    expect(saved.body.closingDocumentUrl).toBe('https://disk.yandex.ru/d/abc?x=1&y=2');
    // Невидимые символы из буфера обмена не мешают сохранить ссылку.
    const pasted = await request('admin', `/api/invoices/${first.id}/closing-document`, 'PATCH', { closingDocumentUrl: '\u200E\u202Ahttps://disk.yandex.ru/d/abc\u200B\u202C' });
    expect(pasted.body.closingDocumentUrl).toBe('https://disk.yandex.ru/d/abc');
    expect((await request('admin', `/api/invoices/${first.id}/closing-document`, 'PATCH', { closingDocumentUrl: '' })).body.closingDocumentUrl).toBeNull();
  });

  it('выплата премии: сумма проверяется, заметка очищается', async () => {
    expect((await request('admin', '/api/admin/bonus-payout', 'POST', { amount: 'abc' })).status).toBe(400);
    expect((await request('admin', '/api/admin/bonus-payout', 'POST', { amount: { toString: 1 } })).status).toBe(400);
    const paid = await request('admin', '/api/admin/bonus-payout', 'POST', { amount: 1500.5, notes: `<b>премия</b>${SCRIPT}` });
    expect(paid.status).toBe(201);
    expect(paid.body).toMatchObject({ amount: '1500.50', notes: 'премия' });
  });
});

describe('сообщения', () => {
  it('в тред попадает очищенный текст', async () => {
    const sent = await request('client', '/api/messages', 'POST', { invoiceId: first.id, body: `  Добрый день! <b>Важно</b>:${SCRIPT}\u0000\r\n5 < 7, срок <?>, пишите <ivan@example.com> ` });
    expect(sent.status).toBe(201);
    expect(sent.body.body).toBe('Добрый день! Важно:\n5 < 7, срок <?>, пишите <ivan@example.com>');
    const [row] = await db.select().from(s.invoiceMessages).where(eq(s.invoiceMessages.id, sent.body.id));
    expect(row.body).toBe(sent.body.body);
  });

  it('пустое после очистки, слишком длинное и неверное списание отклоняются', async () => {
    expect((await request('client', '/api/messages', 'POST', { invoiceId: first.id, body: `${SCRIPT}<br>` })).status).toBe(400);
    expect((await request('client', '/api/messages', 'POST', { invoiceId: first.id, body: 'я'.repeat(4001) })).status).toBe(400);
    expect((await request('client', '/api/messages', 'POST', { invoiceId: first.id, body: 'ок', expenseId: { id: 1 } })).status).toBe(400);
    expect((await request('client', '/api/messages/mark-read', 'POST', { invoiceId: first.id, expenseId: ['x'] })).status).toBe(400);
    expect((await request('client', '/api/messages/mark-read', 'POST', { invoiceId: first.id, expenseId: null })).status).toBe(200);
  });
});

describe('SQL в тексте', () => {
  it('остаётся текстом: сохраняется как есть и ничего не выполняет', async () => {
    const injections = ["Robert'); DROP TABLE invoices; --", "x' OR '1'='1", '"; DELETE FROM clients; --', "'; UPDATE access_tokens SET role='admin'; --", '\\'];
    const invoicesBefore = (await db.select().from(s.invoices)).length;
    for (const text of injections) {
      const created = await request('admin', '/api/clients', 'POST', { name: text, contactPerson: text });
      expect(created.status, text).toBe(201);
      const [row] = await db.select().from(s.clients).where(eq(s.clients.id, created.body.id));
      expect(row).toMatchObject({ name: text, contactPerson: text });
      expect((await request('client', '/api/messages', 'POST', { invoiceId: first.id, body: text })).body.body).toBe(text);
    }
    expect((await db.select().from(s.invoices)).length).toBe(invoicesBefore);
    expect((await db.select().from(s.accessTokens).where(eq(s.accessTokens.role, 'admin'))).length).toBe(1);
    const tables = await db.execute(sql`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('invoices', 'clients', 'access_tokens')`);
    expect(tables.rows[0].n).toBe(3);
  });

  it('поиск и фильтры: спецсимволы — обычный текст, а не шаблон и не команда', async () => {
    expect((await request('admin', `/api/invoices?search=${encodeURIComponent("%' OR 1=1 --")}`)).body.total).toBe(0);
    expect((await request('admin', `/api/invoices?search=${encodeURIComponent('FORM-')}`)).body.total).toBe(3);
    expect((await request('admin', `/api/invoices?search=${encodeURIComponent('F_RM')}`)).body.total).toBe(0);
    expect((await request('admin', '/api/search?q=a&q=b')).body).toEqual([]);
    expect((await request('admin', `/api/search?q=${encodeURIComponent('%')}`)).body).toEqual([]);
    expect((await request('admin', `/api/search?q=${encodeURIComponent('F_')}`)).body).toEqual([]);
    expect((await request('admin', `/api/search?q=${encodeURIComponent('FO')}`)).body.length).toBeGreaterThan(0);
  });
});

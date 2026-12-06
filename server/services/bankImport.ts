/**
 * Загрузка банковских операций (выгрузка клиента Sber API) в журнал bank_operations.
 *
 * Принцип: журнал только пополняется и обновляется по (source, operation_id). Счета не трогаются.
 * Сопоставление с счетами только предлагается (matchStatus = suggested), статус "оплачен"
 * ставит отдельная команда confirmBankMatch после явного подтверждения админа.
 */
import { createHash } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db as defaultDb } from '../db';
import { bankOperations, invoices, type BankOperation } from '../../shared/schema';
import { CommandError } from '../lib/commandError';
import { parseCommand } from './invoiceCommandInput';
import type { CommandActor, InvoiceCommands } from './invoiceCommands';

type DB = typeof defaultDb;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const nullableText = z.string().nullish().transform(v => (v === undefined || v === '' ? null : v));
/** Формат, который печатает sber_api.py (sync, transactions, increment). */
export const bankOperationInput = z.object({
  source: z.literal('sber').default('sber'),
  operation_id: z.string().min(1).max(100),
  uuid: nullableText,
  own_account: z.string().regex(/^\d{20}$/),
  direction: z.enum(['in', 'out']),
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  currency: z.string().length(3).default('RUB'),
  date: isoDay,
  datetime: nullableText,
  document_number: nullableText,
  document_date: nullableText,
  counterparty: z.object({ name: nullableText, inn: nullableText, account: nullableText }).passthrough().default({ name: null, inn: null, account: null }),
  purpose: nullableText,
}).passthrough();
export type BankOperationInput = z.output<typeof bankOperationInput>;

export interface ImportResult { inserted: number; updated: number; unchanged: number; skippedNonRub: number }

const hashOf = (op: BankOperationInput) => createHash('sha256').update(JSON.stringify([
  op.own_account, op.direction, op.amount, op.currency, op.date, op.datetime, op.document_number, op.document_date,
  op.counterparty.name, op.counterparty.inn, op.counterparty.account, op.purpose])).digest('hex');

/** Идемпотентная загрузка. RUR считается рублем (так отдает Сбер). Другая валюта пока пропускается. */
export async function importBankOperations(database: DB, raw: unknown): Promise<ImportResult> {
  const list = parseCommand(z.array(bankOperationInput).max(10000), raw);
  const ops = new Map<string, BankOperationInput>();
  for (const op of list) ops.set(op.operation_id, op); // внутри файла последняя версия выигрывает
  const result: ImportResult = { inserted: 0, updated: 0, unchanged: 0, skippedNonRub: 0 };
  await database.transaction(async tx => {
    const ids = [...ops.keys()];
    const existing = ids.length
      ? await tx.select({ operationId: bankOperations.operationId, payloadHash: bankOperations.payloadHash })
          .from(bankOperations).where(and(eq(bankOperations.source, 'sber'), inArray(bankOperations.operationId, ids)))
      : [];
    const known = new Map(existing.map(r => [r.operationId, r.payloadHash]));
    for (const op of ops.values()) {
      const currency = op.currency === 'RUR' ? 'RUB' : op.currency;
      if (currency !== 'RUB') { result.skippedNonRub++; continue; }
      const payloadHash = hashOf(op);
      const values = {
        externalUuid: op.uuid, account: op.own_account, direction: op.direction, amount: op.amount, currency,
        operationDate: op.date, operationAt: op.datetime ? new Date(op.datetime + 'Z') : null,
        documentNumber: op.document_number, documentDate: op.document_date,
        counterpartyName: op.counterparty.name, counterpartyInn: op.counterparty.inn, counterpartyAccount: op.counterparty.account,
        purpose: op.purpose, payloadHash,
      };
      const prev = known.get(op.operation_id);
      if (prev === undefined) {
        await tx.insert(bankOperations).values({ source: 'sber', operationId: op.operation_id, ...values });
        result.inserted++;
      } else if (prev !== payloadHash) {
        // Совпадение со счетом и его статус сохраняются: меняется только содержимое операции.
        await tx.update(bankOperations).set({ ...values, updatedAt: new Date() })
          .where(and(eq(bankOperations.source, 'sber'), eq(bankOperations.operationId, op.operation_id)));
        result.updated++;
      } else {
        result.unchanged++;
      }
    }
  });
  return result;
}

/** Номер счета FinanceDuck в назначении платежа: INV-2026-0042 */
export const INVOICE_NUMBER_RE = /INV-\d{4}-\d{4,}/gi;

export interface MatchSuggestion { invoiceId: string; note: string }

/** Чистая функция: предлагает счет для прихода. Ничего не пишет. */
export function suggestMatch(
  op: Pick<BankOperation, 'direction' | 'amount' | 'purpose'>,
  openInvoices: ReadonlyArray<{ id: string; invoiceNumber: string; clientBill: string | null; status: string }>,
): MatchSuggestion | null {
  if (op.direction !== 'in' || !op.purpose) return null;
  const numbers = [...new Set((op.purpose.match(INVOICE_NUMBER_RE) ?? []).map(n => n.toUpperCase()))];
  if (numbers.length !== 1) return null; // ни одного номера или несколько: решает человек
  const invoice = openInvoices.find(i => i.invoiceNumber.toUpperCase() === numbers[0]);
  if (!invoice) return null;
  if (invoice.status !== 'sent') return { invoiceId: invoice.id, note: `Счет ${invoice.invoiceNumber} в статусе ${invoice.status}, а не отправлен` };
  const same = invoice.clientBill !== null && Number(invoice.clientBill) === Number(op.amount);
  return { invoiceId: invoice.id, note: same ? 'Номер и сумма совпали'
    : `Номер совпал, сумма отличается: в банке ${op.amount}, в счете ${invoice.clientBill ?? 'не задана'} (возможна частичная оплата)` };
}

/** Проставляет предложения для всех несопоставленных приходов. Статус счетов не меняет. */
export async function suggestMatches(database: DB): Promise<{ suggested: number }> {
  const open = await database.select({ id: invoices.id, invoiceNumber: invoices.invoiceNumber, clientBill: invoices.clientBill, status: invoices.status })
    .from(invoices).where(inArray(invoices.status, ['sent', 'paid', 'draft']));
  const pending = await database.select().from(bankOperations)
    .where(and(eq(bankOperations.matchStatus, 'unmatched'), eq(bankOperations.direction, 'in')));
  let suggested = 0;
  for (const op of pending) {
    const s = suggestMatch(op, open);
    if (!s) continue;
    await database.update(bankOperations).set({ matchedInvoiceId: s.invoiceId, matchStatus: 'suggested', matchNote: s.note, updatedAt: new Date() })
      .where(eq(bankOperations.id, op.id));
    suggested++;
  }
  return { suggested };
}

/**
 * Подтверждение: счет становится оплаченным датой операции. Вызывать только после явного "да" админа.
 * Идет через InvoiceCommands.update, поэтому действуют права, блокировки, аудит и уведомление об оплате.
 */
export async function confirmBankMatch(database: DB, commands: Pick<InvoiceCommands, 'update'>, actor: CommandActor, bankOperationId: string) {
  if (actor.role !== 'admin') throw new CommandError('Forbidden', 403);
  const [op] = await database.select().from(bankOperations).where(eq(bankOperations.id, bankOperationId));
  if (!op) throw new CommandError('Операция не найдена', 404);
  if (op.matchStatus !== 'suggested' || !op.matchedInvoiceId) throw new CommandError('Для операции нет предложенного счета', 409);
  await commands.update(actor, op.matchedInvoiceId, { status: 'paid', actualPaymentDate: op.operationDate });
  await database.update(bankOperations).set({ matchStatus: 'confirmed', updatedAt: new Date() }).where(eq(bankOperations.id, op.id));
  return { invoiceId: op.matchedInvoiceId };
}

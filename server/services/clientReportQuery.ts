import type { ExportStore } from '../routeStores';
import type { InvoiceActor } from '../invoiceAccess';
import type { InvoiceQuery } from '../invoiceQuery';
import { CommandError } from '../lib/commandError';
import { agencyClientBaseFallback, isAgencyScheme } from '../../shared/financialEngine';
import { schemePolicy } from '../../shared/schemePolicies';

type ReportInvoice = Awaited<ReturnType<ExportStore['getInvoices']>>[number];

/** Агентские счета идут в отчёт с раскладкой бюджета, остальные — суммой. Одно деление для печати, PDF и Excel. */
export function splitClientReportInvoices<T extends { scheme: unknown }>(invoices: T[]) {
  return { agency: invoices.filter(inv => isAgencyScheme(inv.scheme)), closed: invoices.filter(inv => !isAgencyScheme(inv.scheme)) };
}

/** Колонка «За что»: название для клиента, если его нет — примечание или описание. */
export const clientReportTitle = (inv: ReportInvoice) => inv.clientTitle || inv.notes || inv.description || "";

/** Строка агентского счёта: сумма, комиссия агентства, бюджет после комиссии, расходы, остаток. */
export function agencyReportRow(inv: ReportInvoice) {
  const calc = inv.calculations;
  const bill = Number(calc?.clientBill || inv.clientBill || 0);
  // У схем 30 и 40 процент задан схемой, у гибкой «Агентской» он хранится в расчёте счёта.
  const policy = schemePolicy(inv.scheme);
  const rate = (policy?.kind === 'agency' ? policy.marginRate : null) ?? Number(calc?.commissionRate || 0);
  const commission = Number(calc?.agencyMargin || bill * (rate / 100));
  const budgetAfter = Number(calc?.clientBaseAfterMargin || agencyClientBaseFallback(inv.scheme, bill, commission));
  const expenses = Number(calc?.executorExpensesTotal || 0);
  const remaining = Number(calc?.clientRemaining ?? (budgetAfter - expenses));
  return { inv, bill, rate, commission, budgetAfter, expenses, remaining, title: clientReportTitle(inv) };
}

/** Printable reports need an in-memory layout, so bound their data before rendering. */
export async function readClientReportInvoices(storage: ExportStore, actor: InvoiceActor, query: InvoiceQuery) {
  if (actor.role !== 'client' && !query.invoiceId && !query.clientId) {
    throw new CommandError('invoiceId или clientId обязателен', 400);
  }
  const result: Awaited<ReturnType<ExportStore['getInvoices']>> = [];
  for await (const page of storage.invoiceExportPages(actor, query)) {
    const included = page.filter(invoice => invoice.status !== 'cancelled');
    if (result.length + included.length > 2000) throw new CommandError('В отчёте больше 2000 счетов. Укажите меньший период или отдельный счёт.', 413);
    result.push(...included);
  }
  // Preserve the previous report order while reading in bounded keyset batches.
  return result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || a.id.localeCompare(b.id));
}

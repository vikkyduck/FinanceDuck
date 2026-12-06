import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, seedPartnerAndClient, type TestDb } from "../test/testDb";
import { createInvoice } from "../repositories/invoiceRepo";
import { accessTokens, bankOperations, invoices } from "../../shared/schema";
import { confirmBankMatch, importBankOperations, suggestMatch, suggestMatches } from "./bankImport";

let db: TestDb;
let close: () => Promise<void>;
const asDb = () => db as unknown as typeof import("../db").db;

beforeEach(async () => { ({ db, close } = await createTestDb()); });
afterEach(async () => { await close(); });

const op = (over: Record<string, unknown> = {}) => ({
  source: "sber", operation_id: "OP-1", uuid: "u-1", own_account: "40802810000000000001", direction: "in", amount: "15000.00",
  currency: "RUB", date: "2026-12-01", datetime: "2026-12-01T10:15:00", document_number: "17", document_date: "2026-12-01",
  counterparty: { name: "ООО Клиент", inn: "7701234567", account: "40702810000000000002" },
  purpose: "Оплата по счету INV-2026-0042 за услуги", ...over,
});

describe("importBankOperations", () => {
  it("вставляет новые и не дублирует при повторной загрузке", async () => {
    const first = await importBankOperations(asDb(), [op(), op({ operation_id: "OP-2", direction: "out", amount: "100.50" })]);
    expect(first).toMatchObject({ inserted: 2, updated: 0, unchanged: 0 });
    const again = await importBankOperations(asDb(), [op(), op({ operation_id: "OP-2", direction: "out", amount: "100.50" })]);
    expect(again).toMatchObject({ inserted: 0, updated: 0, unchanged: 2 });
    expect(await db.select().from(bankOperations)).toHaveLength(2);
  });

  it("дубль внутри одного файла берется один раз, последний выигрывает", async () => {
    const r = await importBankOperations(asDb(), [op({ amount: "1.00" }), op({ amount: "2.00" })]);
    expect(r.inserted).toBe(1);
    const [row] = await db.select().from(bankOperations);
    expect(row.amount).toBe("2.00");
  });

  it("изменившаяся операция обновляется, сопоставление со счетом сохраняется", async () => {
    await importBankOperations(asDb(), [op()]);
    const { partnerId, clientId } = await seedPartnerAndClient(db);
    const [actor] = await db.insert(accessTokens).values({ code: "A", role: "admin" }).returning();
    const inv = await createInvoice(asDb(), { invoiceNumber: "INV-2026-0042", clientId, partnerId, scheme: "partner_10", createdBy: actor.id, status: "sent" }, { clientBill: "15000" });
    await db.update(bankOperations).set({ matchedInvoiceId: inv.id, matchStatus: "suggested" });
    const r = await importBankOperations(asDb(), [op({ purpose: "Оплата по счету INV-2026-0042 (уточнено)" })]);
    expect(r.updated).toBe(1);
    const [row] = await db.select().from(bankOperations);
    expect(row.purpose).toContain("уточнено");
    expect(row.matchedInvoiceId).toBe(inv.id);
    expect(row.matchStatus).toBe("suggested");
  });

  it("валюта кроме RUB пропускается", async () => {
    const r = await importBankOperations(asDb(), [op({ currency: "USD" })]);
    expect(r).toMatchObject({ inserted: 0, skippedNonRub: 1 });
  });

  it("RUR от Сбера принимается как RUB", async () => {
    const r = await importBankOperations(asDb(), [op({ currency: "RUR" })]);
    expect(r).toMatchObject({ inserted: 1, skippedNonRub: 0 });
    const [row] = await db.select().from(bankOperations);
    expect(row.currency).toBe("RUB");
  });

  it("плохой формат отклоняется целиком, ничего не пишется", async () => {
    await expect(importBankOperations(asDb(), [op(), op({ operation_id: "OP-9", amount: "abc" })])).rejects.toThrow();
    expect(await db.select().from(bankOperations)).toHaveLength(0);
  });
});

describe("suggestMatch", () => {
  const open = [{ id: "i1", invoiceNumber: "INV-2026-0042", clientBill: "15000.00", status: "sent" }];
  it("номер и сумма совпали", () => {
    expect(suggestMatch({ direction: "in", amount: "15000.00", purpose: "по счету inv-2026-0042" }, open)).toEqual({ invoiceId: "i1", note: "Номер и сумма совпали" });
  });
  it("номер совпал, сумма нет: предложение с пометкой", () => {
    expect(suggestMatch({ direction: "in", amount: "7500.00", purpose: "INV-2026-0042" }, open)?.note).toContain("сумма отличается");
  });
  it("расход, без номера, несколько номеров, неизвестный номер: нет предложения", () => {
    expect(suggestMatch({ direction: "out", amount: "15000.00", purpose: "INV-2026-0042" }, open)).toBeNull();
    expect(suggestMatch({ direction: "in", amount: "15000.00", purpose: "аванс" }, open)).toBeNull();
    expect(suggestMatch({ direction: "in", amount: "15000.00", purpose: "INV-2026-0042 INV-2026-0043" }, open)).toBeNull();
    expect(suggestMatch({ direction: "in", amount: "15000.00", purpose: "INV-2026-0099" }, open)).toBeNull();
  });
  it("счет уже оплачен: предложение с пометкой, не молчаливое", () => {
    const paid = [{ ...open[0], status: "paid" }];
    expect(suggestMatch({ direction: "in", amount: "15000.00", purpose: "INV-2026-0042" }, paid)?.note).toContain("paid");
  });
});

describe("suggestMatches и confirmBankMatch", () => {
  it("предлагает без изменения счета, подтверждение идет через команду счета", async () => {
    const { partnerId, clientId } = await seedPartnerAndClient(db);
    const [actor] = await db.insert(accessTokens).values({ code: "ADM", role: "admin" }).returning();
    const inv = await createInvoice(asDb(), { invoiceNumber: "INV-2026-0042", clientId, partnerId, scheme: "partner_10", createdBy: actor.id, status: "sent" }, { clientBill: "15000" });
    await importBankOperations(asDb(), [op(), op({ operation_id: "OP-3", purpose: "без номера" })]);

    expect(await suggestMatches(asDb())).toEqual({ suggested: 1 });
    const rows = await db.select().from(bankOperations);
    expect(rows.filter(r => r.matchStatus === "suggested")).toHaveLength(1);
    expect(rows.find(r => r.operationId === "OP-3")?.matchStatus).toBe("unmatched");
    const [{ status }] = await db.select({ status: invoices.status }).from(invoices).where(eq(invoices.id, inv.id));
    expect(status).toBe("sent"); // счет не тронут

    const update = vi.fn().mockResolvedValue({});
    const suggested = rows.find(r => r.matchStatus === "suggested")!;
    await expect(confirmBankMatch(asDb(), { update }, { role: "assistant", tokenId: actor.id } as never, suggested.id)).rejects.toThrow("Forbidden");
    expect(update).not.toHaveBeenCalled();
    await confirmBankMatch(asDb(), { update }, { role: "admin", tokenId: actor.id } as never, suggested.id);
    expect(update).toHaveBeenCalledWith(expect.anything(), inv.id, { status: "paid", actualPaymentDate: "2026-12-01" });
    const [after] = await db.select().from(bankOperations).where(eq(bankOperations.id, suggested.id));
    expect(after.matchStatus).toBe("confirmed");
    await expect(confirmBankMatch(asDb(), { update }, { role: "admin", tokenId: actor.id } as never, suggested.id)).rejects.toThrow("нет предложенного");
  });
});

import { describe, it, expect } from "vitest";
import { SCHEME_POLICIES } from "@shared/schemePolicies";
import { isAgencyScheme, normalizeCalculations, percentSuffix, INVOICE_STATUS_LABELS } from "./invoiceHelpers";
import { getSchemeLabel } from "./invoiceCalculations";

describe("isAgencyScheme", () => {
  it("true для агентских схем", () => {
    expect(isAgencyScheme("agency_30")).toBe(true);
    expect(isAgencyScheme("agency_40")).toBe(true);
  });
  it("false для остальных схем", () => {
    expect(isAgencyScheme("partner_10")).toBe(false);
    expect(isAgencyScheme("partner_15")).toBe(false);
    expect(isAgencyScheme("commission_based")).toBe(false);
  });
  it("false для null/undefined/пустой строки", () => {
    expect(isAgencyScheme(null)).toBe(false);
    expect(isAgencyScheme(undefined)).toBe(false);
    expect(isAgencyScheme("")).toBe(false);
  });
});

describe("normalizeCalculations", () => {
  it("массив → первый элемент", () => {
    expect(normalizeCalculations([{ a: 1 }, { a: 2 }])).toEqual({ a: 1 });
  });
  it("пустой массив → null", () => {
    expect(normalizeCalculations([])).toBeNull();
  });
  it("объект → тот же объект", () => {
    const o = { clientBill: "100" };
    expect(normalizeCalculations(o)).toBe(o);
  });
  it("null/undefined → null", () => {
    expect(normalizeCalculations(null)).toBeNull();
    expect(normalizeCalculations(undefined)).toBeNull();
  });
});

describe("INVOICE_STATUS_LABELS", () => {
  it("покрывает основные статусы", () => {
    expect(INVOICE_STATUS_LABELS.draft).toBe("Черновик");
    expect(INVOICE_STATUS_LABELS.sent).toBe("Отправлен");
    expect(INVOICE_STATUS_LABELS.paid).toBe("Оплачен");
    expect(INVOICE_STATUS_LABELS.cancelled).toBe("Отменён");
  });
});

describe("percentSuffix", () => {
  it("считает долю из сумм при любой ставке", () => {
    // Гибкая «Агентская»: счёт 100 000, маржа 25 %, партнёру 10 %.
    expect(percentSuffix(25000, 100000)).toBe(" (25%)");
    expect(percentSuffix(75000, 100000)).toBe(" (75%)");
    expect(percentSuffix(10000, 100000)).toBe(" (10%)");
    expect(percentSuffix(12500, 100000)).toBe(" (12.5%)");
    // Схема 40: партнёру 16 %, администратору 24 %; копейки округления доли не портят.
    expect(percentSuffix(5333.33, 33333.33)).toBe(" (16%)");
    expect(percentSuffix(8000, 33333.33)).toBe(" (24%)");
  });
  it("без суммы счёта подпись остаётся без процента", () => {
    expect(percentSuffix(100, 0)).toBe("");
    expect(percentSuffix(100, undefined)).toBe("");
    expect(percentSuffix(undefined, null)).toBe("");
  });
});

describe("getSchemeLabel", () => {
  it("у каждой схемы из реестра есть название, а не служебный ключ", () => {
    for (const scheme of Object.keys(SCHEME_POLICIES)) expect(getSchemeLabel(scheme), scheme).not.toBe(scheme);
  });
  it("гибкая «Агентская» показывает свой процент", () => {
    expect(getSchemeLabel("agency", "admin", 25)).toBe("Агентская 25%");
    expect(getSchemeLabel("agency")).toBe("Агентская");
  });
});

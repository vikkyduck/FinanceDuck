import { describe, it, expect } from "vitest";
import { fileNameFromContentDisposition } from "./download";

describe("fileNameFromContentDisposition", () => {
  const utfName = "Бюджет_Пробный клиент_2027-01-01.xlsx";
  // Так заголовок собирает сервер отчётов: запасное латинское имя и имя в UTF-8.
  const header = `attachment; filename="report_2027-01-01.xlsx"; filename*=UTF-8''${encodeURIComponent(utfName)}`;

  it("берёт имя с названием клиента, а не запасное латинское", () => {
    expect(fileNameFromContentDisposition(header, "отчёт.xlsx")).toBe(utfName);
  });
  it("без имени в UTF-8 берёт латинское", () => {
    expect(fileNameFromContentDisposition('attachment; filename="report.pdf"', "отчёт.pdf")).toBe("report.pdf");
    expect(fileNameFromContentDisposition("attachment; filename=report.pdf", "отчёт.pdf")).toBe("report.pdf");
  });
  it("испорченное имя в UTF-8 не роняет скачивание", () => {
    expect(fileNameFromContentDisposition(`attachment; filename="report.xlsx"; filename*=UTF-8''%E0%A4%A`, "отчёт.xlsx")).toBe("report.xlsx");
  });
  it("без заголовка остаётся своё имя", () => {
    expect(fileNameFromContentDisposition(null, "отчёт.xlsx")).toBe("отчёт.xlsx");
    expect(fileNameFromContentDisposition("attachment", "отчёт.xlsx")).toBe("отчёт.xlsx");
  });
});

/**
 * Текстовые поля форм: проверка и очистка перед записью в базу.
 *
 * Правило одно для всех форм: сначала предел длины, потом очистка
 * (shared/safeText.ts). Длина проверяется первой, чтобы на разбор не уходил
 * текст на мегабайты. Новое текстовое поле подключать через line/multiline,
 * а не через голый z.string().
 */
import { z } from "zod";
import type { Request } from "express";
import { cleanText, isCleanText } from "../../shared/safeText";
import { positiveMoney } from "./validate";

/** Одна строка: название, номер, телефон. Перенос строки становится пробелом. */
export const line = (max: number) => z.string().max(max).transform(value => cleanText(value));
/** Текст с переносами: заметка, описание, сообщение. */
export const multiline = (max: number) => z.string().max(max).transform(value => cleanText(value, { multiline: true }));
/** Поле, которое после очистки не может остаться пустым. */
export const filled = <T extends z.ZodType<string>>(field: T) => field.refine(value => value.length > 0, "не может быть пустым");

export const LINK_ERROR = "Ссылка должна начинаться с http:// или https://";
/** Ссылка на документ. Попадает в href, поэтому только http(s) и без разметки. */
export const httpLink = (max = 2000) => z.string().max(max)
  // Невидимые символы, которые приезжают из буфера обмена, убираем. Ссылку с разметкой не правим, а отклоняем.
  .transform(value => value.includes("<") ? value.trim() : cleanText(value))
  .refine(value => {
    if (!/^https?:\/\//i.test(value) || !isCleanText(value)) return false;
    try { new URL(value); return true; } catch { return false; }
  }, LINK_ERROR);

const uuid = z.string().uuid();
const contacts = { email: line(320).nullish(), phone: line(100).nullish(), telegram: line(100).nullish() };

/** Клиент. Для PATCH — clientInput.partial(). */
export const clientInput = z.object({
  name: filled(line(300)),
  ...contacts,
  contactPerson: line(300).nullish(),
  tgChatId: line(100).nullish(),
  // Токен подставляется в адрес запроса к Telegram, поэтому только его настоящий формат.
  tgBotToken: line(200).refine(value => value === "" || /^\d{1,20}:[A-Za-z0-9_-]{20,}$/.test(value), "не похож на токен бота").nullish(),
});
export const partnerLinksInput = z.object({ partnerIds: z.array(uuid).max(200).optional(), partnerId: uuid.nullish() });

/** Текстовые поля партнёра. Роль и отметку «напрямую владельцу» проверяет роут. */
export const partnerInput = z.object({
  name: filled(line(300)),
  ...contacts,
  commissionRate: z.union([z.number().finite().min(0).max(100),
    z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "не число").refine(value => Number(value) <= 100, "не больше 100")])
    .transform(String).nullish(),
});

export const accessTokenInput = z.object({
  // Код не чистим молча: админ потом отправит человеку то, что набрал.
  code: z.string().max(128).refine(value => value.trim().length > 0 && isCleanText(value), "Код содержит недопустимые символы"),
  partnerId: uuid.nullish(), clientId: uuid.nullish(),
});

export const bonusPayoutInput = z.object({
  amount: positiveMoney, notes: multiline(2000).nullish(), invoiceIds: z.array(uuid).max(5000).nullish(),
});

export const transferNotes = multiline(2000).nullish();

/** Разбор тела формы: либо очищенные данные, либо текст для ответа 400. */
export function parseInput<S extends z.ZodTypeAny>(schema: S, body: unknown): { ok: true; data: z.output<S> } | { ok: false; error: string } {
  const result = schema.safeParse(body ?? {});
  if (result.success) return { ok: true, data: result.data };
  const details = result.error.issues.slice(0, 5).map(issue => `${issue.path.join(".") || "тело"}: ${issue.message}`).join("; ");
  return { ok: false, error: `Некорректные значения — ${details}` };
}

/** Ключ ограничителя попыток входа: то, что набрали в поле кода, но уже чистым текстом. */
export function loginAttemptKey(code: string): string {
  return cleanText(code.toUpperCase()) || "-";
}

const headerText = (value: string | string[] | undefined, max: number): string | null =>
  cleanText(String((Array.isArray(value) ? value[0] : value) ?? "").slice(0, max * 4)).slice(0, max) || null;

/** Адрес и браузер для журнала. Заголовки присылает клиент, поэтому они тоже проходят очистку. */
export function requestOrigin(req: Request): { ipAddress: string | null; userAgent: string | null } {
  return { ipAddress: req.ip || headerText(req.headers["x-forwarded-for"], 100), userAgent: headerText(req.headers["user-agent"], 512) };
}

/**
 * Очистка текста, который ввёл пользователь, перед записью в базу.
 * Один и тот же код работает на сервере и в браузере.
 *
 * Убирает:
 *   - HTML-разметку: теги, комментарии, а <script> и <style> вместе с содержимым;
 *   - управляющие символы, включая нулевой байт (на нём Postgres отвечает ошибкой);
 *   - невидимые символы, которыми прячут текст или переворачивают его направление.
 *
 * Не делает:
 *   - не экранирует: & " ' остаются как набраны, экранирует тот, кто выводит
 *     (React сам, Telegram и печатный отчёт своими функциями);
 *   - не вырезает слова вроде SELECT или DROP. В запрос текст попадает только
 *     параметром и командой стать не может, а вырезание испортило бы обычные
 *     названия и заметки.
 *
 * После очистки в тексте нет «<», за которым идёт латинская буква, «/буква»
 * или «!--», то есть ничего, что разборщик HTML принял бы за начало тега.
 * Исключение одно: адрес почты в угловых скобках (<ivan@example.com>). У такого
 * «тега» не бывает атрибутов, а терять контакт из переписки нельзя.
 */
export interface CleanTextOptions {
  /** Оставить переносы строк и табуляцию. Без этого перенос становится пробелом. */
  multiline?: boolean;
}

// Управляющие символы C0 (кроме табуляции и переноса строки), DEL и C1.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
// Все символы управления направлением текста, пробел нулевой ширины, word joiner, BOM.
const INVISIBLE = /[\u200B\u2060\uFEFF\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const LINE_BREAK = /\r\n?|[\u2028\u2029]/g;

const EMAIL = '<[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}>';
const EMAIL_ONLY = new RegExp(`^${EMAIL}$`);
const BLOCK_TAG = /<(\/?)(script|style)(?=[\s/>])[^<>]*>/gi;
// Открывающий или закрывающий тег, <!DOCTYPE …>, <![CDATA[ …, <?xml …?>, <?php …?>.
const TAG = /<(?:\/?[A-Za-z]|![A-Za-z[]|\?[A-Za-z])[^<>]*>/g;
const TAG_START = new RegExp(`${EMAIL}|<(?=/?[A-Za-z]|!--)`, 'g');
// Вложенные конструкции вида <scr<script>ipt> раскрываются по слою за проход.
const MAX_PASSES = 20;

/** Вырезает <script>…</script> и <style>…</style> вместе с содержимым за один проход. */
function dropBlocks(text: string): string {
  let result = '', kept = 0, openAt = -1, openName = '';
  for (const match of text.matchAll(BLOCK_TAG)) {
    const at = match.index ?? 0, name = match[2].toLowerCase();
    if (openAt < 0) {
      if (!match[1]) { openAt = at; openName = name; }
    } else if (match[1] && name === openName) {
      result += text.slice(kept, openAt);
      kept = at + match[0].length;
      openAt = -1;
    }
  }
  return kept ? result + text.slice(kept) : text;
}

function dropComments(text: string): string {
  let result = '', kept = 0;
  for (;;) {
    const open = text.indexOf('<!--', kept);
    if (open < 0) break;
    const close = text.indexOf('-->', open + 4);
    if (close < 0) break;
    result += text.slice(kept, open);
    kept = close + 3;
  }
  return kept ? result + text.slice(kept) : text;
}

function stripMarkup(text: string): string {
  let current = text;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const next = dropComments(dropBlocks(current)).replace(TAG, tag => EMAIL_ONLY.test(tag) ? tag : '');
    if (next === current) break;
    current = next;
  }
  // Незакрытый «<img …» или «a<b» тегом не стал, но следующий за ним текст мог бы
  // его закрыть. Пробел после «<» делает такое начало обычным знаком «меньше».
  return current.replace(TAG_START, found => found.length > 1 ? found : '< ');
}

export function cleanText(value: string, options: CleanTextOptions = {}): string {
  let text = value.replace(LINE_BREAK, '\n').replace(CONTROL, '').replace(INVISIBLE, '');
  if (text.includes('<')) text = stripMarkup(text);
  if (!options.multiline) text = text.replace(/[\n\t]+/g, ' ');
  return text.trim();
}

/** Текст уже чистый: очистка ничего в нём не меняет (края не считаются). */
export function isCleanText(value: string, options: CleanTextOptions = {}): boolean {
  return cleanText(value, options) === value.trim();
}

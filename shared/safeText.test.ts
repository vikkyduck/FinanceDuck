import { describe, it, expect } from 'vitest';
import { cleanText, isCleanText } from './safeText';

const multiline = (value: string) => cleanText(value, { multiline: true });
// То, что разборщик HTML принял бы за начало тега. Почта в скобках не в счёт.
const tagStart = (value: string) => /<(?=\/?[A-Za-z]|!--)/.test(value.replace(/<[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}>/g, ''));

describe('cleanText: обычный текст остаётся как набран', () => {
  it.each([
    'ООО «Ромашка» & Ко, l\'été "в кавычках"',
    'Бюджет <100 тыс, а расход >50',
    'Маржа <20%, план >30%',
    '5 < 7 > 3, x <= y, a -> b, <>',
    'Спасибо <3',
    '<ООО «Ромашка»> и <№15>',
    'Срок <?>, сумма <!>',
    'Иван Петров <ivan.petrov@example.com>',
    'Семья 👨‍👩‍👧 и флаг 🇷🇺',
    'https://lknpd.nalog.ru/api/v1/receipt/123?x=1&y=2',
  ])('%s', text => {
    expect(cleanText(text)).toBe(text);
    expect(isCleanText(text)).toBe(true);
  });

  it('SQL в тексте не трогает: от инъекций защищают параметры запроса', () => {
    for (const text of ["'; DROP TABLE invoices; --", "1' OR '1'='1", 'SELECT * FROM access_tokens', 'Update сайта, Drop Shipping Ltd']) {
      expect(cleanText(text)).toBe(text);
    }
  });
});

describe('cleanText: разметка и скрипты', () => {
  it.each([
    ['<b>жирный</b> текст', 'жирный текст'],
    ['Привет<script>alert(1)</script>, мир', 'Привет, мир'],
    ['<SCRIPT SRC=//evil.example/x.js></SCRIPT>ок', 'ок'],
    ['<style>body{display:none}</style>ок', 'ок'],
    ['<img src=x onerror=alert(1)>', ''],
    ['<svg/onload=alert(1)>', ''],
    ['<a href="javascript:alert(1)">ссылка</a>', 'ссылка'],
    ['<iframe src="https://evil.example"></iframe>до и после', 'до и после'],
    ['до<!-- скрыто -->после', 'допосле'],
    ['<!DOCTYPE html><html><body>текст</body></html>', 'текст'],
    ['<?php system($_GET["c"]); ?>текст', 'текст'],
    ['<ivan@example.com onclick=alert(1)>', ''],
    ['<script>alert(1)', 'alert(1)'],
  ])('%s', (dirty, clean) => {
    expect(cleanText(dirty)).toBe(clean);
  });

  it.each([
    '<scr<script>ipt>alert(1)</scr</script>ipt>',
    '<<b>script>alert(1)<</b>/script>',
    '<scr\u0000ipt>alert(1)</scr\u200Bipt>',
    '<<<<b>b>b>script>alert(1)<<<</b>/b>/b>/script>',
  ])('вложенный обход %j не оставляет ни тега, ни кода', dirty => {
    expect(cleanText(dirty)).toBe('');
  });

  it('незакрытый тег перестаёт быть началом тега', () => {
    const cleaned = cleanText('<img src=x onerror=alert(1) <b>');
    expect(cleaned).toBe('< img src=x onerror=alert(1)');
    expect(tagStart(cleaned)).toBe(false);
    expect(cleanText('если a<b, то')).toBe('если a< b, то');
    expect(cleanText('текст <!-- хвост')).toBe('текст < !-- хвост');
  });

  it('слишком глубокое вложение обезвреживается, а не пропускается', () => {
    const cleaned = cleanText('<'.repeat(60) + 'b>'.repeat(60) + 'script>alert(1)');
    expect(tagStart(cleaned)).toBe(false);
  });
});

describe('cleanText: управляющие и невидимые символы', () => {
  it('убирает нулевой байт и прочие управляющие символы', () => {
    expect(cleanText('a\u0000b\u0007c\u001Bd\u007Fe\u0085f')).toBe('abcdef');
  });

  it('убирает подмену направления текста и невидимые вставки', () => {
    expect(cleanText('\uFEFF\u200Eсчёт\u202E 001\u202C №\u200B5\u2066!\u2069\u200F\u061C')).toBe('счёт 001 №5!');
  });

  it('однострочное поле: перенос и табуляция становятся пробелом', () => {
    expect(cleanText('  ООО\r\nРомашка\tМосква \u2028 2026 ')).toBe('ООО Ромашка Москва   2026');
  });

  it('многострочное поле сохраняет переносы и приводит их к \\n', () => {
    expect(multiline(' первая\r\nвторая\rтретья\u2029четвёртая\n\tс отступом ')).toBe('первая\nвторая\nтретья\nчетвёртая\n\tс отступом');
  });
});

describe('cleanText: свойства на случайном вводе', () => {
  const pieces = ['<', '<', '>', '/', '!--', '-->', '!', '?', 'script', 'style', 'b', 'img src=x onerror=alert(1)', ' ', '\n', '"', "'", '=',
    'a@b.ru', 'текст', '1', '\u0000', '\u200B', '&lt;', 'SELECT', ';'];
  let seed = 20270101;
  const next = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const sample = () => Array.from({ length: 1 + Math.floor(next() * 14) }, () => pieces[Math.floor(next() * pieces.length)]).join('');

  it('после очистки нет начала тега, а повторная очистка ничего не меняет', () => {
    for (let i = 0; i < 5000; i++) {
      const dirty = sample();
      for (const options of [{}, { multiline: true }]) {
        const cleaned = cleanText(dirty, options);
        expect(tagStart(cleaned), JSON.stringify(dirty)).toBe(false);
        expect(cleanText(cleaned, options), JSON.stringify(dirty)).toBe(cleaned);
        // eslint-disable-next-line no-control-regex
        expect(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u202A-\u202E]/.test(cleaned), JSON.stringify(dirty)).toBe(false);
      }
    }
  });

  it('длинный враждебный ввод обрабатывается быстро', () => {
    const started = Date.now();
    for (const dirty of ['<script>'.repeat(20_000), '<!--'.repeat(40_000), '<a@' + 'a.'.repeat(80_000), '<'.repeat(160_000), '<b '.repeat(50_000)]) {
      expect(tagStart(cleanText(dirty))).toBe(false);
    }
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

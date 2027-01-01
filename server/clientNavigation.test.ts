import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

// Барьер: ни одна ссылка и ни один переход в кабинете не ведёт на адрес, которого нет в App.tsx.
// Лежит рядом с серверными тестами, потому что читает исходники кабинета с диска.
const root = path.resolve(import.meta.dirname, '../src');
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const full = path.join(dir, entry.name);
  if (entry.isDirectory()) return sources(full);
  return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
});
const routes = [...readFileSync(path.join(root, 'App.tsx'), 'utf8').matchAll(/path=(["'])([^"']+)\1/g)]
  .map(match => match[2]).filter(route => route !== '*');
const isRoute = (address: string) => routes.some(route => new RegExp(`^${route.replace(/:[^/]+/g, '[^/]+')}$`).test(address));
// navigate('/…'), handleNavigation('/…'), to="/…" и url: "/…" в меню и быстрых действиях.
// Адреса сервера (/api/…) переходами не считаются.
const transitions = /(?:\bnavigate\(|\bhandleNavigation\(|\bto=\{?|\burl:)\s*(["'`])(\/(?!api\/)[^"'`]*)\1/g;

describe('переходы', () => {
  it('в App.tsx найдены страницы кабинета', () => {
    expect(routes).toEqual(expect.arrayContaining(['/', '/invoices', '/invoices/:id', '/stats']));
  });

  it('каждый адрес перехода есть среди страниц кабинета', () => {
    const found = sources(root).flatMap(file => [...readFileSync(file, 'utf8').matchAll(transitions)].map(match => ({
      file: path.relative(root, file),
      address: match[2].replace(/\$\{[^}]*\}/g, 'id').split(/[?#]/)[0],
    })));
    expect(found.length).toBeGreaterThan(20);
    expect(found.filter(({ address }) => !isRoute(address)).map(({ file, address }) => `${file}: ${address}`)).toEqual([]);
  });
});

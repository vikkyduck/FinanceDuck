import React from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ csrfToken: 'csrf-test' }) }));
// Как в Radix: «Отмена» и кнопка действия закрывают окно сами.
vi.mock('@/components/ui/alert-dialog', async () => {
  const { createContext, useContext } = await import('react');
  const Close = createContext<() => void>(() => {});
  const part = (testId: string) => ({ children }: React.PropsWithChildren) => <div data-testid={testId}>{children}</div>;
  const button = (testId: string) => ({ onClick, children }: React.PropsWithChildren<{ onClick?: () => void }>) => {
    const close = useContext(Close);
    return <button data-testid={testId} onClick={() => { onClick?.(); close(); }}>{children}</button>;
  };
  return {
    AlertDialog: ({ open, onOpenChange, children }: React.PropsWithChildren<{ open: boolean; onOpenChange: (open: boolean) => void }>) =>
      open ? <Close.Provider value={() => onOpenChange(false)}>{children}</Close.Provider> : null,
    AlertDialogContent: part('delete-dialog'), AlertDialogHeader: part('delete-dialog-header'), AlertDialogFooter: part('delete-dialog-footer'),
    AlertDialogTitle: part('delete-dialog-title'), AlertDialogDescription: part('delete-dialog-text'),
    AlertDialogCancel: button('delete-dialog-cancel'), AlertDialogAction: button('delete-dialog-confirm'),
  };
});
import { AccessCodesManager } from './AccessCodesManager';

const token = (n: number, role: string) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, code: `TEST-CODE000${n}`, role, lastUsedAt: null });
const [first, second] = [token(1, 'assistant'), token(2, 'accountant')];
const server = { tokens: [first, second], deletes: [] as Array<{ id: string; csrf: string | null }>, error: null as string | null };
let tree: ReactTestRenderer;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const byTestId = (testId: string) => tree.root.findAll(node => node.props['data-testid'] === testId && typeof node.type === 'string')[0];
const text = (testId: string) => [byTestId(testId).props.children].flat().join('');
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const open = async () => {
  tree = create(<AccessCodesManager />);
  await wait(100);
};

beforeEach(() => {
  // Без act, как в тестах окна и страницы счёта: планировщик React сам отдаёт управление таймерам.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('HTMLFormElement', class HTMLFormElement {});
  Object.assign(server, { tokens: [first, second], deletes: [], error: null });
  h.toast.mockClear();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      const id = url.split('/').pop() ?? '';
      server.deletes.push({ id, csrf: new Headers(init.headers).get('X-CSRF-Token') });
      if (server.error) return reply({ error: server.error }, 500);
      server.tokens = server.tokens.filter(item => item.id !== id);
      return reply({ success: true });
    }
    return reply(url === '/api/access-tokens' ? server.tokens : []);
  }));
});
afterEach(async () => {
  tree?.unmount();
  await wait(20);
  vi.unstubAllGlobals();
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
});

it('asks before deleting an access code and names the code', async () => {
  await open();
  byTestId(`button-delete-token-${first.id}`).props.onClick();
  await wait(20);
  expect(server.deletes).toEqual([]);
  expect(text('delete-dialog-title')).toBe('Удалить код доступа?');
  expect(text('delete-dialog-text')).toContain(first.code);

  byTestId('delete-dialog-cancel').props.onClick();
  await wait(100);
  expect(byTestId('delete-dialog')).toBeUndefined();
  expect(server.deletes).toEqual([]);
  expect(byTestId(`row-token-${first.id}`)).toBeDefined();
});

it('deletes the access code after the confirmation', async () => {
  await open();
  byTestId(`button-delete-token-${first.id}`).props.onClick();
  await wait(20);
  byTestId('delete-dialog-confirm').props.onClick();
  await wait(200);
  expect(server.deletes).toEqual([{ id: first.id, csrf: 'csrf-test' }]);
  expect(h.toast).toHaveBeenCalledWith({ title: 'Код удален', description: 'Код доступа успешно удален' });
  expect(byTestId('delete-dialog')).toBeUndefined();
  expect(byTestId(`row-token-${first.id}`)).toBeUndefined();
  expect(byTestId(`row-token-${second.id}`)).toBeDefined();
});

it('keeps the access code and reports the reason when the server rejects the deletion', async () => {
  await open();
  server.error = 'Failed to delete token';
  byTestId(`button-delete-token-${first.id}`).props.onClick();
  await wait(20);
  byTestId('delete-dialog-confirm').props.onClick();
  await wait(200);
  expect(h.toast).toHaveBeenCalledWith({ variant: 'destructive', title: 'Ошибка', description: 'Failed to delete token' });
  expect(byTestId(`row-token-${first.id}`)).toBeDefined();
});

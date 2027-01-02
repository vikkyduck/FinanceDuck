import { create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ csrfToken: 'csrf-test' }) }));
vi.mock('@/components/ui/alert-dialog');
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
  expect(text('alert-dialog-title')).toBe('Удалить код доступа?');
  expect(text('alert-dialog-text')).toContain(first.code);

  byTestId('alert-dialog-cancel').props.onClick();
  await wait(100);
  expect(byTestId('alert-dialog')).toBeUndefined();
  expect(server.deletes).toEqual([]);
  expect(byTestId(`row-token-${first.id}`)).toBeDefined();
});

it('deletes the access code after the confirmation', async () => {
  await open();
  byTestId(`button-delete-token-${first.id}`).props.onClick();
  await wait(20);
  byTestId('alert-dialog-confirm').props.onClick();
  await wait(200);
  expect(server.deletes).toEqual([{ id: first.id, csrf: 'csrf-test' }]);
  expect(h.toast).toHaveBeenCalledWith({ title: 'Код удален', description: 'Код доступа успешно удален' });
  expect(byTestId('alert-dialog')).toBeUndefined();
  expect(byTestId(`row-token-${first.id}`)).toBeUndefined();
  expect(byTestId(`row-token-${second.id}`)).toBeDefined();
});

it('keeps the access code and reports the reason when the server rejects the deletion', async () => {
  await open();
  server.error = 'Failed to delete token';
  byTestId(`button-delete-token-${first.id}`).props.onClick();
  await wait(20);
  byTestId('alert-dialog-confirm').props.onClick();
  await wait(200);
  expect(h.toast).toHaveBeenCalledWith({ variant: 'destructive', title: 'Ошибка', description: 'Failed to delete token' });
  expect(byTestId(`row-token-${first.id}`)).toBeDefined();
});

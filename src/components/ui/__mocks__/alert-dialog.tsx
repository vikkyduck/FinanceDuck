// Замена окна подтверждения для тестов экранов: без порталов Radix.
// Подключается строкой vi.mock('@/components/ui/alert-dialog') без фабрики.
import { createContext, useContext, type PropsWithChildren } from 'react';

type ButtonProps = PropsWithChildren<{ onClick?: () => void; disabled?: boolean }>;

// Как в Radix: «Отмена» и кнопка действия закрывают окно сами.
const Close = createContext<() => void>(() => {});
const Part = ({ id, children }: PropsWithChildren<{ id: string }>) => <div data-testid={id}>{children}</div>;
const ClosingButton = ({ id, onClick, disabled, children }: ButtonProps & { id: string }) => {
  const close = useContext(Close);
  return <button data-testid={id} disabled={disabled} onClick={() => { onClick?.(); close(); }}>{children}</button>;
};

export const AlertDialog = ({ open, onOpenChange, children }: PropsWithChildren<{ open: boolean; onOpenChange: (open: boolean) => void }>) =>
  open ? <Close.Provider value={() => onOpenChange(false)}>{children}</Close.Provider> : null;
export const AlertDialogContent = ({ children }: PropsWithChildren) => <Part id="alert-dialog">{children}</Part>;
export const AlertDialogHeader = ({ children }: PropsWithChildren) => <Part id="alert-dialog-header">{children}</Part>;
export const AlertDialogFooter = ({ children }: PropsWithChildren) => <Part id="alert-dialog-footer">{children}</Part>;
export const AlertDialogTitle = ({ children }: PropsWithChildren) => <Part id="alert-dialog-title">{children}</Part>;
export const AlertDialogDescription = ({ children }: PropsWithChildren) => <Part id="alert-dialog-text">{children}</Part>;
export const AlertDialogCancel = ({ onClick, disabled, children }: ButtonProps) =>
  <ClosingButton id="alert-dialog-cancel" onClick={onClick} disabled={disabled}>{children}</ClosingButton>;
export const AlertDialogAction = ({ onClick, disabled, children }: ButtonProps) =>
  <ClosingButton id="alert-dialog-confirm" onClick={onClick} disabled={disabled}>{children}</ClosingButton>;

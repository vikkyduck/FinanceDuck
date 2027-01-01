import { apiPatch } from '@/lib/api';
import { financialKeys } from '@/lib/financialQueries';
import { parseNum } from '@shared/financialEngine';
import type { ExpenseDto, InvoiceDto } from '@shared/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useToast } from './use-toast';

type InvoiceStatus = InvoiceDto['status'];

/** Invoice status change: one confirmation and one save for every view that opens an invoice. */
export function useInvoiceStatusChange({ invoiceId, status, plannedExpenses, expenses, refresh }: {
  invoiceId: string | null | undefined; status: InvoiceStatus | undefined; plannedExpenses: string | number | null | undefined;
  expenses: ReadonlyArray<Pick<ExpenseDto, 'amount' | 'paidByAdmin'>>; refresh: () => Promise<unknown>;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    status: InvoiceStatus;
    label: string;
    hasUnspentReserve?: boolean;
    remainingReserve?: number;
  } | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  // Окно и страница читают счёт из одного кэша: новый статус виден сразу, до ответа сервера.
  const setStatus = (next: InvoiceStatus) => queryClient.setQueryData<{ invoice: InvoiceDto; expenses: ExpenseDto[] }>(
    financialKeys.invoice(invoiceId), previous => previous ? { ...previous, invoice: { ...previous.invoice, status: next } } : previous);
  const handleStatusChangeRequest = (newStatus: InvoiceStatus) => {
    const labels = {
      draft: "Черновик",
      sent: "Отправлен",
      paid: "Оплачен",
      cancelled: "Отменён",
    };

    // Требуем подтверждение только для финальных статусов
    if (newStatus === "paid" || newStatus === "cancelled") {
      // Check if there's unspent reserve when trying to mark as paid
      if (newStatus === "paid") {
        const reservedAmount = parseNum(plannedExpenses);
        // Only count expenses paid by partner (from client money) as spent from reserve
        const spentFromReserve = expenses
          .filter((e) => e.paidByAdmin !== true)
          .reduce((sum: number, e) => sum + parseNum(e.amount || "0"), 0);
        const remainingReserve = reservedAmount - spentFromReserve;

        if (remainingReserve > 0) {
          setPendingStatusChange({
            status: newStatus,
            label: labels[newStatus],
            hasUnspentReserve: true,
            remainingReserve: remainingReserve,
          });
          return;
        }
      }
      setPendingStatusChange({ status: newStatus, label: labels[newStatus] });
    } else {
      handleStatusChange(newStatus);
    }
  };
  const handleStatusChange = async (newStatus: InvoiceStatus) => {
    try {
      await apiPatch(`/invoices/${invoiceId}`, { status: newStatus });
      toast({
        title: "Успешно",
        description: "Статус обновлен",
      });
      await refresh();
    } catch (error: unknown) {
      toast({
        title: "Ошибка",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    }
  };
  const confirmStatusChange = async () => {
    if (!pendingStatusChange || !status) return;

    setUpdatingStatus(true);

    const previousStatus = status;
    setStatus(pendingStatusChange.status);

    try {
      await apiPatch(`/invoices/${invoiceId}`, {
        status: pendingStatusChange.status,
      });
      toast({
        title: "Успешно",
        description: "Статус обновлён",
      });
      await refresh();
    } catch (error: unknown) {
      setStatus(previousStatus);
      toast({
        title: "Ошибка",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    }

    setPendingStatusChange(null);
    setUpdatingStatus(false);
  };
  return {
    pendingStatusChange, setPendingStatusChange, updatingStatus, setUpdatingStatus,
    handleStatusChangeRequest, handleStatusChange, confirmStatusChange,
  };
}

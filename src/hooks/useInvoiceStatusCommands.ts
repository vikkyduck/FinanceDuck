import { apiPatch } from '@/lib/api';
import { format } from 'date-fns';
import { useMemo, useState } from 'react';
import type { InvoiceEditorContext } from './invoiceEditorContext';
import { useInvoiceStatusChange } from './useInvoiceStatusChange';
import { useToast } from './use-toast';

/** Status confirmation and payment dates. */
export function useInvoiceStatusCommands({ invoiceId, invoice, expenses, refresh: fetchInvoiceDetails }: InvoiceEditorContext) {
  const { toast } = useToast();
  const statusChange = useInvoiceStatusChange({
    invoiceId, status: invoice?.status, plannedExpenses: invoice?.planned_expenses, expenses, refresh: fetchInvoiceDetails,
  });
  // Черновик даты: null — не трогали, показываем дату с сервера; undefined — дату сняли.
  const [plannedDraft, setPlannedPaymentDate] = useState<Date | undefined | null>(null);
  const [actualDraft, setActualPaymentDate] = useState<Date | undefined | null>(null);
  const serverPlanned = useMemo(() => invoice?.payment_date ? new Date(invoice.payment_date) : undefined, [invoice?.payment_date]);
  const serverActual = useMemo(() => invoice?.actual_payment_date ? new Date(invoice.actual_payment_date) : undefined, [invoice?.actual_payment_date]);
  const plannedPaymentDate = plannedDraft === null ? serverPlanned : plannedDraft;
  const actualPaymentDate = actualDraft === null ? serverActual : actualDraft;
  const [updatingPaymentDate, setUpdatingPaymentDate] = useState(false);
  const handleUpdatePlannedDate = async (newDate: Date | undefined) => {
    if (!invoiceId) return;

    setUpdatingPaymentDate(true);
    const formattedDate = newDate ? format(newDate, "yyyy-MM-dd") : null;

    try {
      await apiPatch(`/invoices/${invoiceId}`, { paymentDate: formattedDate });
      toast({
        title: "Успешно",
        description: newDate
          ? "Планируемая дата оплаты установлена"
          : "Планируемая дата оплаты удалена",
      });
      await fetchInvoiceDetails();
    } catch (error: unknown) {
      toast({
        title: "Ошибка",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    }

    setPlannedPaymentDate(null);
    setUpdatingPaymentDate(false);
  };
  const handleUpdateActualPaymentDate = async (newDate: Date | undefined) => {
    if (!invoiceId || !invoice) return;

    setUpdatingPaymentDate(true);

    const formattedDate = newDate ? format(newDate, "yyyy-MM-dd") : null;
    const newStatus = newDate
      ? "paid"
      : invoice.status === "paid"
        ? "sent"
        : invoice.status;

    try {
      await apiPatch(`/invoices/${invoiceId}`, {
        actualPaymentDate: formattedDate,
        status: newStatus,
      });
      toast({
        title: "Успешно",
        description: newDate
          ? "Фактическая дата оплаты установлена, статус обновлён на 'Оплачен'"
          : "Фактическая дата оплаты удалена",
      });
      await fetchInvoiceDetails();
    } catch (error: unknown) {
      toast({
        title: "Ошибка",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    }

    setActualPaymentDate(null);
    setUpdatingPaymentDate(false);
  };
  return {
    ...statusChange,
    plannedPaymentDate, setPlannedPaymentDate, actualPaymentDate, setActualPaymentDate,
    updatingPaymentDate, setUpdatingPaymentDate, handleUpdatePlannedDate, handleUpdateActualPaymentDate,
  };
}

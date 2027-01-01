import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatCurrency } from "@/lib/invoiceCalculations";
import { Loader2 } from "lucide-react";

import type { useInvoiceStatusChange } from "@/hooks/useInvoiceStatusChange";

type Props = Pick<
  ReturnType<typeof useInvoiceStatusChange>,
  "pendingStatusChange" | "setPendingStatusChange" | "updatingStatus" | "confirmStatusChange"
>;

/** The same status confirmation in the details dialog and on the invoice page. */
export function InvoiceStatusConfirmDialog({ model }: { model: Props }) {
  const { pendingStatusChange, setPendingStatusChange, updatingStatus, confirmStatusChange } = model;
  return (
    <AlertDialog
      open={!!pendingStatusChange}
      onOpenChange={(open) => !open && setPendingStatusChange(null)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {pendingStatusChange?.hasUnspentReserve
              ? "Работы ещё не завершены!"
              : "Изменить статус счёта?"}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            {pendingStatusChange?.hasUnspentReserve ? (
              <div className="space-y-3">
                <p>
                  У вас остался неиспользованный резерв:{" "}
                  <strong className="text-primary">
                    {formatCurrency(
                      pendingStatusChange.remainingReserve || 0,
                    )}
                  </strong>
                </p>
                <p className="text-amber-600 dark:text-amber-500">
                  Это может означать, что работы по проекту ещё не завершены.
                  Рекомендуется сначала добавить все расходы исполнителей или
                  уменьшить сумму резерва.
                </p>
                <p>Вы уверены, что хотите отметить счёт как "Оплачен"?</p>
              </div>
            ) : (
              <>
                Вы собираетесь изменить статус счёта на "
                {pendingStatusChange?.label}".
                {pendingStatusChange?.status === "paid" &&
                  " Это означает, что оплата получена от клиента."}
                {pendingStatusChange?.status === "cancelled" &&
                  " Счёт будет помечен как отменённый и не будет учитываться в расчётах."}{" "}
                Продолжить?
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Отмена</AlertDialogCancel>
          <AlertDialogAction
            onClick={confirmStatusChange}
            disabled={updatingStatus}
            className={
              pendingStatusChange?.hasUnspentReserve
                ? "bg-amber-600 hover:bg-amber-700"
                : ""
            }
          >
            {updatingStatus ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Обновление...
              </>
            ) : pendingStatusChange?.hasUnspentReserve ? (
              "Всё равно отметить оплаченным"
            ) : (
              "Изменить статус"
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

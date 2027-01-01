import { useInvoiceData } from '@/hooks/useInvoiceData';
import { isAgencyScheme, parseNum } from '@shared/financialEngine';
import { useParams, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { INVOICE_STATUS_LABELS as statusLabels } from "@/lib/invoiceHelpers";
import { ArrowLeft, Loader2, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { formatCurrency } from "@/lib/invoiceCalculations";
import { useAuth } from "@/hooks/useAuth";
import { useInvoiceNotes } from "@/hooks/useInvoiceNotes";
import { useInvoiceStatusChange } from "@/hooks/useInvoiceStatusChange";
import { invalidateFinancialQueries } from "@/lib/financialQueries";
import { getVisibleFields } from "@/lib/invoicePermissions";
import { InvoiceNotesField } from "@/components/invoices/details/InvoiceNotesField";
import { InvoiceStatusConfirmDialog } from "@/components/invoices/details/InvoiceStatusConfirmDialog";
import { SignedActsSection } from "@/components/invoices/SignedActsSection";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { useDownloadReport } from "@/hooks/useDownloadReport";
import { useReportPreview } from "@/hooks/useReportPreview";
import { ReportPreviewDialog } from "@/components/shared/ReportPreviewDialog";

const statusColors: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  draft: "secondary",
  sent: "outline",
  paid: "default",
  cancelled: "destructive",
};

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { role, partnerId: authPartnerId, clientId: authClientId } = useAuth();
  const isAdmin = role === "admin";
  const isPartner = role === "partner";
  const isClient = role === "client";

  const { download: downloadReport, isDownloadingKey } = useDownloadReport();
  const downloading = isDownloadingKey();
  const { previewing, previewOpen, preview, fetchPreview, closePreview, confirmDownload } = useReportPreview();

  const { data, isLoading: invoiceLoading, error, refetch } = useInvoiceData(id ?? null);
  const invoice = data?.invoice;
  const expenses = data?.expenses ?? [];
  const { notes, setNotes, updatingNotes, handleUpdateNotes } = useInvoiceNotes({
    invoiceId: id, savedNotes: invoice?.notes, refresh: () => invalidateFinancialQueries(queryClient),
  });
  // Статус меняется так же, как в окне счёта: подтверждение, предупреждение о резерве, обновление всех сводок.
  const statusChange = useInvoiceStatusChange({
    invoiceId: id, status: invoice?.status, plannedExpenses: invoice?.plannedExpenses, expenses,
    refresh: () => invalidateFinancialQueries(queryClient),
  });

  const handleDownloadClientReport = () => {
    if (!id) return;
    fetchPreview({ invoiceId: id }, () => {
      downloadReport({
        url: '/api/admin/export/client-report',
        body: { invoiceId: id },
      });
    });
  };

  const goBack = () => {
    if (window.history.length > 2) {
      navigate(-1);
    } else {
      navigate('/invoices');
    }
  };

  if (invoiceLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!invoice) {
    return (
      <div className="p-6">
        <Button variant="ghost" onClick={goBack} className="mb-4">
          <ArrowLeft className="h-4 w-4 mr-2" />
          Назад
        </Button>
        <div className="text-center text-muted-foreground">
          {error ? 'Не удалось загрузить счёт и расходы' : 'Счет не найден'}
          {error && <Button onClick={() => refetch()}>Повторить</Button>}
        </div>
      </div>
    );
  }

  const calc = invoice.calculations;
  const clientBill = calc?.clientBill ?? invoice.clientBill;
  const partnerReward = isAgencyScheme(invoice.scheme) ? calc?.partnerShareFromMargin : calc?.commissionAmount;
  const totalExpenses = calc?.executorExpensesTotal;
  const displayMoney = (value: string | null | undefined) => value == null ? '—' : formatCurrency(parseNum(value));
  // Право то же, что в окне счёта: комментарий правят администратор, ассистент и бухгалтер.
  const canEditNotes = role ? getVisibleFields(role, invoice.scheme).canEditNotes : false;

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4 sm:space-y-6">
      <div className="flex items-center gap-4 flex-wrap">
        <Button variant="ghost" size="icon" onClick={goBack} data-testid="button-back">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold">
            Счет {invoice.invoiceNumber ? `№ ${invoice.invoiceNumber}` : '(без номера)'}
          </h1>
          <p className="text-sm text-muted-foreground">
            Детальная информация по счету
          </p>
        </div>
        {(isAdmin || (isPartner && invoice.partnerId === authPartnerId) || (isClient && invoice.clientId === authClientId)) && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadClientReport}
            disabled={downloading || previewing}
            data-testid="button-download-client-report"
          >
            {previewing || downloading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
            {isClient ? "Скачать отчёт" : "Отчёт для клиента"}
          </Button>
        )}
        <ReportPreviewDialog
          open={previewOpen}
          onClose={closePreview}
          onConfirm={confirmDownload}
          preview={preview}
          downloading={downloading}
          contextLabel={invoice.invoiceNumber ? `Счет № ${invoice.invoiceNumber}` : undefined}
        />
      </div>

      {/* Invoice Info */}
      <Card>
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="text-base sm:text-lg">Информация о счете</CardTitle>
        </CardHeader>
        <CardContent className="p-4 sm:p-6 pt-0 sm:pt-0">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <span className="text-sm text-muted-foreground">Клиент</span>
              <p className="font-medium">{invoice.client?.name || 'Не указан'}</p>
            </div>
            <div>
              <span className="text-sm text-muted-foreground">Партнер</span>
              <p className="font-medium">{invoice.partner?.name || 'Не указан'}</p>
            </div>
            <div>
              <span className="text-sm text-muted-foreground">Дата создания</span>
              <p className="font-medium">
                {invoice.createdAt
                  ? format(new Date(invoice.createdAt), 'dd.MM.yyyy', { locale: ru })
                  : 'Не указана'}
              </p>
            </div>
            <div>
              <span className="text-sm text-muted-foreground">Статус</span>
              <div className="mt-1">
                <Badge variant={statusColors[invoice.status] || 'secondary'}>
                  {statusLabels[invoice.status] || invoice.status}
                </Badge>
              </div>
            </div>
            {invoice.paymentDate && (
              <div>
                <span className="text-sm text-muted-foreground">Дата оплаты</span>
                <p className="font-medium">
                  {format(new Date(invoice.paymentDate), 'dd.MM.yyyy', { locale: ru })}
                </p>
              </div>
            )}
            {canEditNotes ? (
              <InvoiceNotesField
                notes={notes}
                savedNotes={invoice.notes}
                setNotes={setNotes}
                updatingNotes={updatingNotes}
                handleUpdateNotes={handleUpdateNotes}
              />
            ) : invoice.notes && (
              <div className="col-span-2">
                <span className="text-sm text-muted-foreground">Примечания</span>
                <p className="font-medium">{invoice.notes}</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Calculations */}
      <Card>
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="text-base sm:text-lg">Расчеты</CardTitle>
        </CardHeader>
        <CardContent className="p-4 sm:p-6 pt-0 sm:pt-0 space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-muted-foreground">Счет клиенту:</span>
            <span className="font-semibold text-lg">{displayMoney(clientBill)}</span>
          </div>
          
          {isAdmin && (
            <>
              <Separator />
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Вознаграждение партнера:</span>
                <span className="font-medium">{displayMoney(partnerReward)}</span>
              </div>
              {totalExpenses != null && (
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Расходы:</span>
                  <span className="font-medium text-muted-foreground">{displayMoney(totalExpenses)}</span>
                </div>
              )}
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Чистая прибыль:</span>
                <span className="font-semibold text-primary">{displayMoney(calc?.netProfitAdmin)}</span>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Expenses */}
      {expenses.length > 0 && (
        <Card>
          <CardHeader className="p-4 sm:p-6">
            <CardTitle className="text-base sm:text-lg">Расходы</CardTitle>
          </CardHeader>
          <CardContent className="p-4 sm:p-6 pt-0 sm:pt-0">
            <div className="space-y-2">
              {expenses.map(expense => (
                <div key={expense.id} className="flex justify-between items-center p-2 bg-muted/30 rounded-md">
                  <div>
                    <span className="text-sm font-medium">{expense.description}</span>
                    <span className="text-xs text-muted-foreground ml-2">
                      {expense.paidByAdmin == null ? '' : expense.paidByAdmin ? '(Админ)' : '(Партнер)'}
                    </span>
                    {expense.paidAt === null && (
                      <span className="text-xs text-amber-600 dark:text-amber-400 ml-2">не оплачено</span>
                    )}
                  </div>
                  <span className="text-sm">{displayMoney(expense.amount)}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Signed Acts */}
      {id && role && (
        <SignedActsSection 
          invoiceId={id} 
          userRole={role}
          canEdit={isAdmin}
        />
      )}

      {/* Actions */}
      {isAdmin && invoice.status !== 'paid' && invoice.status !== 'cancelled' && (
        <Card>
          <CardHeader className="p-4 sm:p-6">
            <CardTitle className="text-base sm:text-lg">Действия</CardTitle>
          </CardHeader>
          <CardContent className="p-4 sm:p-6 pt-0 sm:pt-0">
            <div className="flex flex-wrap gap-2">
              {invoice.status === 'draft' && (
                <Button onClick={() => statusChange.handleStatusChangeRequest('sent')} disabled={statusChange.updatingStatus} data-testid="button-mark-sent">
                  Отправить
                </Button>
              )}
              {invoice.status === 'sent' && (
                <Button onClick={() => statusChange.handleStatusChangeRequest('paid')} disabled={statusChange.updatingStatus} data-testid="button-mark-paid">
                  Отметить оплаченным
                </Button>
              )}
              <Button 
                variant="destructive" 
                onClick={() => statusChange.handleStatusChangeRequest('cancelled')}
                disabled={statusChange.updatingStatus}
                data-testid="button-cancel"
              >
                Отменить
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <InvoiceStatusConfirmDialog model={statusChange} />
    </div>
  );
}

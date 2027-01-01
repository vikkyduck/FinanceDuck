import type { useInvoice } from './useInvoice';
export type InvoiceEditorContext = Pick<ReturnType<typeof useInvoice>, 'invoice' | 'expenses'> & {
 invoiceId: string | null; refresh: () => Promise<unknown>;
};

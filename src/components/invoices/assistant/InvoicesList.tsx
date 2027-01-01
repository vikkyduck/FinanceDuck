import { UnifiedInvoicesList } from "../UnifiedInvoicesList";

interface InvoicesListProps {
  viewMode?: 'table' | 'cards';
}

export const InvoicesList = ({ viewMode = 'table' }: InvoicesListProps) => {
  return (
    <UnifiedInvoicesList 
      role="assistant" 
      viewMode={viewMode}
    />
  );
};

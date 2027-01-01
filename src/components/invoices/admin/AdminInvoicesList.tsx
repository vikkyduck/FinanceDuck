import { UnifiedInvoicesList } from "../UnifiedInvoicesList";

interface AdminInvoicesListProps {
  viewMode?: 'table' | 'cards';
}

export const AdminInvoicesList = ({ viewMode = 'cards' }: AdminInvoicesListProps) => {
  return (
    <UnifiedInvoicesList 
      role="admin" 
      viewMode={viewMode}
      enableDelete={true}
    />
  );
};

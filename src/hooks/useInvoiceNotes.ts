import { apiPatch } from '@/lib/api';
import { useState } from 'react';
import { useToast } from './use-toast';

/** Invoice comment editor: one draft and one save for every view that opens an invoice. */
export function useInvoiceNotes({ invoiceId, savedNotes, refresh }: {
  invoiceId: string | null | undefined; savedNotes: string | null | undefined; refresh: () => Promise<unknown>;
}) {
  const { toast } = useToast();
  // Черновик поля: null — пользователь его не трогал, показываем значение с сервера.
  const [notesDraft, setNotes] = useState<string | null>(null);
  const [updatingNotes, setUpdatingNotes] = useState(false);
  const notes = notesDraft ?? (savedNotes || '');
  const handleUpdateNotes = async () => {
    if (!invoiceId) return;

    setUpdatingNotes(true);

    try {
      await apiPatch(`/invoices/${invoiceId}`, { notes: notes.trim() || null });
      toast({
        title: "Успешно",
        description: "Комментарий обновлён",
      });
      await refresh();
      setNotes(null);
    } catch (error: unknown) {
      toast({
        title: "Ошибка",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    }

    setUpdatingNotes(false);
  };
  return { notes, setNotes, updatingNotes, setUpdatingNotes, handleUpdateNotes };
}

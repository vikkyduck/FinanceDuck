import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loader2 } from "lucide-react";

import type { useInvoiceNotes } from "@/hooks/useInvoiceNotes";

type Props = Pick<
  ReturnType<typeof useInvoiceNotes>,
  "notes" | "setNotes" | "updatingNotes" | "handleUpdateNotes"
> & { savedNotes: string | null | undefined };

/** The same comment field in the details dialog and on the invoice page. */
export function InvoiceNotesField({ notes, savedNotes, setNotes, updatingNotes, handleUpdateNotes }: Props) {
  return (
    <div className="col-span-full">
      <Label>Комментарий</Label>
      <div className="flex gap-2 mt-1">
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Добавьте комментарий к счёту..."
          className="flex-1 min-h-[80px]"
          disabled={updatingNotes}
          data-testid="textarea-invoice-notes"
        />
        <Button
          onClick={handleUpdateNotes}
          disabled={updatingNotes || notes === (savedNotes || "")}
          size="sm"
          data-testid="button-save-invoice-notes"
        >
          {updatingNotes ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
              Сохранение...
            </>
          ) : (
            "Сохранить"
          )}
        </Button>
      </div>
    </div>
  );
}

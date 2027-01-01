import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AccessCodesManager } from "@/components/admin/AccessCodesManager";

interface ManageAccessCodesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Окно «Коды» на главной: тот же экран, что на странице «Коды доступа». */
export const ManageAccessCodesDialog = ({ open, onOpenChange }: ManageAccessCodesDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto w-[95vw] sm:w-full">
      <DialogHeader>
        <DialogTitle>Управление кодами доступа</DialogTitle>
        <DialogDescription>
          Создавайте и управляйте кодами доступа для пользователей
        </DialogDescription>
      </DialogHeader>
      <AccessCodesManager />
    </DialogContent>
  </Dialog>
);

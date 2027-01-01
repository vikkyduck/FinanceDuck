import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AssistantBonusManager } from "@/components/invoices/admin/AssistantBonusManager";
import { ActionLogsManager } from "@/components/admin/ActionLogsManager";
import { Wallet, History } from "lucide-react";

export default function AssistantLogsPage() {
  const [activeTab, setActiveTab] = useState("bonuses");

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-shrink-0 p-6 pb-4 space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-semibold" data-testid="text-page-title">
              Ассистент
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Управление бонусами и история действий
            </p>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList>
            <TabsTrigger value="bonuses" className="gap-2" data-testid="tab-bonuses">
              <Wallet className="h-4 w-4" />
              Бонусы
            </TabsTrigger>
            <TabsTrigger value="logs" className="gap-2" data-testid="tab-logs">
              <History className="h-4 w-4" />
              История действий
            </TabsTrigger>
          </TabsList>

          <TabsContent value="bonuses" className="mt-4">
            <AssistantBonusManager />
          </TabsContent>

          {/* Тот же журнал, что на странице «Коды доступа». */}
          <TabsContent value="logs" className="mt-4">
            <ActionLogsManager />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

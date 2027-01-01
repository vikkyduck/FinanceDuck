import { 
  FileText, 
  Users, 
  Building, 
  BarChart3, 
  LogOut, 
  Home,
  TrendingDown,
  UserCheck,
  Key,
  Database,
  History,
  Calculator,
  MessageSquare,
  Shield
} from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { useUserRole } from "@/hooks/useUserRole";
import { useAuth } from "@/hooks/useAuth";
import { useAlertCounts } from "@/hooks/useAlertCounts";
import { useUnreadMessages } from "@/hooks/useUnreadMessages";
import { useToast } from "@/hooks/use-toast";
import { useState, useCallback } from "react";
import { Badge } from "./ui/badge";
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarFooter, SidebarHeader } from "@/components/ui/sidebar";
import { useSidebar } from "@/components/ui/sidebar-context";
import { Button } from "./ui/button";

export function AppSidebar() {
  const { state, setOpenMobile } = useSidebar();
  const navigate = useNavigate();
  const location = useLocation();
  const { role } = useUserRole();
  const { logout } = useAuth();
  const { toast } = useToast();
  const alertCounts = useAlertCounts();
  const unread = useUnreadMessages();
  const [isNavigating, setIsNavigating] = useState(false);

  const isCollapsed = state === "collapsed";

  const handleNavigation = useCallback((url: string) => {
    setOpenMobile(false);
    const currentFullPath = location.pathname + location.search;
    if (isNavigating || currentFullPath === url) return;
    
    setIsNavigating(true);
    navigate(url);
    setTimeout(() => setIsNavigating(false), 300);
  }, [isNavigating, location.pathname, location.search, navigate, setOpenMobile]);

  const handleSignOut = useCallback(async () => {
    if (isNavigating) return;
    
    await logout();
    toast({
      title: "Выход выполнен",
      description: "Вы успешно вышли из системы",
    });
    navigate("/auth");
  }, [isNavigating, logout, navigate, toast]);

  const getMenuGroups = () => {
    const groups: Array<{
      label: string;
      items: Array<{
        title: string;
        url: string;
        icon: import("lucide-react").LucideIcon;
        badge?: number;
        badgeVariant?: "default" | "destructive" | "secondary";
      }>;
    }> = [];

    if (role === "partner") {
      groups.push({
        label: "Главное",
        items: [
          { 
            title: "Панель", 
            url: "/", 
            icon: Home,
          },
        ]
      });
      return groups;
    }

    if (role === "accountant") {
      groups.push({
        label: "Бухгалтерия",
        items: [
          { 
            title: "Главная", 
            url: "/", 
            icon: Calculator,
          },
          { 
            title: "Счета", 
            url: "/invoices", 
            icon: FileText,
          },
        ]
      });
      return groups;
    }

    groups.push({
      label: "Главное",
      items: [
        {
          title: "Главная",
          url: "/",
          icon: Home,
          badge: alertCounts.overdueInvoices > 0 ? alertCounts.overdueInvoices : undefined,
          badgeVariant: "destructive" as const
        },
        // Клиенту пункт «Счета» не нужен — он дублирует «Главную»
        // (обе ведут на ClientDashboard). Оставляем только для других ролей.
        ...(role !== "client" ? [{
          title: "Счета",
          url: "/invoices",
          icon: FileText,
          badge: alertCounts.pendingInvoices > 0 ? alertCounts.pendingInvoices : undefined,
          badgeVariant: "secondary" as const,
        }] : []),
        ...(role === "assistant" ? [{
          title: "По клиентам",
          url: "/client-balances",
          icon: UserCheck,
        }] : []),
        ...(role === "admin" ? [{
          title: "Аналитика",
          url: "/stats",
          icon: BarChart3,
        }] : []),
        {
          title: "Сообщения",
          url: "/messages",
          icon: MessageSquare,
          badge: unread.totalUnread > 0 ? unread.totalUnread : undefined,
          badgeVariant: "destructive" as const,
        },
        {
          title: "Безопасность",
          url: "/security",
          icon: Shield,
        },
      ]
    });

    // Management section - only for admin/assistant
    if (role === "admin" || role === "assistant") {
      groups.push({
        label: "Управление",
        items: [
          { title: "Клиенты", url: "/clients", icon: Users },
          { title: "Партнёры", url: "/partners", icon: Building },
          ...(role === "admin" ? [
            { title: "Ассистент", url: "/assistant-logs", icon: UserCheck },
            { title: "Бухгалтерия", url: "/accounting", icon: Calculator },
          ] : []),
        ]
      });
    }

    // System section - only for admin
    if (role === "admin") {
      groups.push({
        label: "Система",
        items: [
          { title: "Коды доступа", url: "/access-codes", icon: Key },
          { title: "Бэкапы", url: "/access-codes?tab=backups", icon: Database },
          { title: "Журнал действий", url: "/access-codes?tab=logs", icon: History },
        ]
      });
    }

    return groups;
  };

  const menuGroups = getMenuGroups();
  const isActive = (path: string) => {
    const currentFullPath = location.pathname + location.search;
    if (path.includes('?')) {
      return currentFullPath === path;
    }
    return location.pathname === path && !location.search;
  };
  
  const totalAlerts = alertCounts.overdueInvoices;

  const getRoleLabel = () => {
    const labels: Record<string, string> = {
      admin: "Администратор",
      assistant: "Ассистент",
      partner: "Партнёр",
      client: "Клиент",
      accountant: "Бухгалтерия",
    };
    return labels[role as string] || "";
  };

  return (
    <Sidebar className={isCollapsed ? "w-16" : "w-60"} collapsible="icon">
      <SidebarHeader className="border-b px-4 py-3">
        {!isCollapsed && (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                {/* Бренд бюро — логотип с фирменным срезом */}
                <img
                  src="/brand/logo-bv.png"
                  alt="Без Воды"
                  width={640}
                  height={169}
                  className="h-5 w-auto"
                />
                <p className="text-xs text-muted-foreground mt-1.5">{getRoleLabel()}</p>
              </div>
              {totalAlerts > 0 && (
                <Badge 
                  variant="destructive"
                  className="cursor-pointer hover:opacity-80 transition-opacity"
                  onClick={() => handleNavigation('/invoices?statusFilter=overdue')}
                >
                  {totalAlerts}
                </Badge>
              )}
            </div>
          </div>
        )}
        {isCollapsed && (
          <div className="flex flex-col items-center">
            <div
              className="p-1.5 relative cursor-pointer hover:opacity-80 transition-opacity"
              onClick={() => totalAlerts > 0 && handleNavigation('/invoices?statusFilter=overdue')}
              title="Без Воды"
            >
              {/* Знак бренда в свёрнутом виде — маркер-узел системы */}
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" aria-label="Без Воды">
                <circle cx="12" cy="12" r="9" stroke="hsl(var(--ring))" strokeOpacity=".45" />
                <circle cx="12" cy="12" r="3.5" fill="hsl(var(--ring))" />
              </svg>
              {totalAlerts > 0 && (
                <div className="absolute -top-1 -right-1 h-3.5 w-3.5 bg-destructive rounded-full flex items-center justify-center">
                  <span className="text-[9px] text-destructive-foreground font-semibold">
                    {totalAlerts > 9 ? '9+' : totalAlerts}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </SidebarHeader>

      <SidebarContent className="px-2">
        {menuGroups.map((group) => (
          <SidebarGroup key={group.label} className="mb-1">
            {!isCollapsed && (
              <SidebarGroupLabel className="text-xs font-medium text-muted-foreground px-3 mb-1">
                {group.label}
              </SidebarGroupLabel>
            )}
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      onClick={() => handleNavigation(item.url)}
                      isActive={isActive(item.url)}
                      disabled={isNavigating}
                      className={`
                        transition-colors duration-fast
                        hover:bg-muted
                        ${isActive(item.url) ? 'bg-primary/10 text-primary' : ''}
                        ${isCollapsed ? 'justify-center' : 'justify-start'}
                      `}
                    >
                      <div className={`flex items-center gap-2 ${isCollapsed ? '' : 'flex-1'}`}>
                        <item.icon className="h-4 w-4" />
                        {!isCollapsed && <span className="flex-1 text-sm">{item.title}</span>}
                        {!isCollapsed && item.badge && item.badge > 0 && (
                          <Badge 
                            variant={item.badgeVariant || "secondary"} 
                            className="text-xs h-5 min-w-[18px] px-1.5"
                          >
                            {item.badge > 99 ? '99+' : item.badge}
                          </Badge>
                        )}
                      </div>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="border-t p-3">
        <Button
          variant="ghost"
          size={isCollapsed ? "icon" : "default"}
          onClick={handleSignOut}
          className="w-full justify-start"
        >
          <LogOut className="h-4 w-4" />
          {!isCollapsed && <span className="ml-2 text-sm">Выход</span>}
        </Button>
      </SidebarFooter>
    </Sidebar>
  );
}

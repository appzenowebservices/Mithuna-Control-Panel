import { useMemo } from "react";
import { NavLink, useLocation } from "@/lib/router";
import {
  House,
  CircleDot,
  SquarePen,
  Users,
  Inbox,
} from "lucide-react";
import { useCompany } from "../context/CompanyContext";
import { useDialogActions } from "../context/DialogContext";
import { SIDEBAR_SCROLL_RESET_STATE } from "../lib/navigation-scroll";
import { cn } from "../lib/utils";
import { useInboxBadge } from "../hooks/useInboxBadge";

interface MobileBottomNavProps {
  visible: boolean;
}

interface MobileNavLinkItem {
  type: "link";
  to: string;
  label: string;
  icon: typeof House;
  badge?: number;
}

interface MobileNavActionItem {
  type: "action";
  label: string;
  icon: typeof SquarePen;
  onClick: () => void;
}

type MobileNavItem = MobileNavLinkItem | MobileNavActionItem;

export function MobileBottomNav({ visible }: MobileBottomNavProps) {
  const location = useLocation();
  const { selectedCompanyId } = useCompany();
  const { openNewIssue } = useDialogActions();
  const inboxBadge = useInboxBadge(selectedCompanyId);

  const items = useMemo<MobileNavItem[]>(
    () => [
      { type: "link", to: "/dashboard", label: "Home", icon: House },
      { type: "link", to: "/issues", label: "Tasks", icon: CircleDot },
      { type: "action", label: "Create", icon: SquarePen, onClick: () => openNewIssue() },
      { type: "link", to: "/agents/all", label: "Agents", icon: Users },
      {
        type: "link",
        to: "/inbox",
        label: "Inbox",
        icon: Inbox,
        badge: inboxBadge.inbox,
      },
    ],
    [openNewIssue, inboxBadge.inbox],
  );

  const itemBaseClass =
    "relative flex h-[54px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[20px] px-1 text-[10px] font-semibold tracking-tight transition-all duration-200 ease-out active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const inactiveClass = "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground";
  const activeClass =
    "scale-[1.02] bg-foreground font-bold text-background shadow-[0_6px_16px_-4px_rgba(0,0,0,0.35)]";

  return (
    <nav
      className={cn(
        "pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(env(safe-area-inset-bottom)+10px)] pt-1 transition-transform duration-300 ease-out md:hidden",
        visible ? "translate-y-0" : "translate-y-[130%]",
      )}
      aria-label="Mobile navigation"
    >
      <div className="pointer-events-auto mx-auto w-full max-w-md rounded-[28px] border border-white/50 bg-background/70 p-1.5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.55),0_12px_32px_-6px_rgba(0,0,0,0.28)] backdrop-blur-2xl backdrop-saturate-150 supports-[backdrop-filter]:bg-background/55">
        <div className="grid grid-cols-5 gap-1">
          {items.map((item) => {
            if (item.type === "action") {
              const Icon = item.icon;
              const active = /\/issues\/new(?:\/|$)/.test(location.pathname);
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.onClick}
                  className={cn(itemBaseClass, active ? activeClass : inactiveClass)}
                >
                  <Icon className={cn("h-[19px] w-[19px]", active && "stroke-[2.4]")} />
                  <span className="truncate leading-none">{item.label}</span>
                </button>
              );
            }

            const Icon = item.icon;
            return (
              <NavLink
                key={item.label}
                to={item.to}
                state={SIDEBAR_SCROLL_RESET_STATE}
                className={({ isActive }) =>
                  cn(itemBaseClass, isActive ? activeClass : inactiveClass)
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="relative inline-flex">
                      <Icon className={cn("h-[19px] w-[19px]", isActive && "stroke-[2.4]")} />
                      {item.badge != null && item.badge > 0 && (
                        <span className="absolute -right-2.5 -top-2 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-primary px-1 text-[9px] font-black leading-none text-primary-foreground shadow-sm ring-2 ring-background">
                          {item.badge > 99 ? "99+" : item.badge}
                        </span>
                      )}
                    </span>
                    <span className="truncate leading-none">{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

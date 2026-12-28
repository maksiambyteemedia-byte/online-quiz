"use client";

import {
  ArchiveIcon,
  BellIcon,
  BookOpenIcon,
  ChartColumnIcon,
  CircleQuestionMarkIcon,
  ClipboardCheckIcon,
  ClipboardListIcon,
  HouseIcon,
  SchoolIcon,
  ScrollTextIcon,
  SettingsIcon,
  TrophyIcon,
  UserCheckIcon,
  UserIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { NavIcon, NavItem } from "./nav-config";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: HouseIcon,
  users: UsersIcon,
  subjects: BookOpenIcon,
  groups: SchoolIcon,
  reports: ChartColumnIcon,
  audit: ScrollTextIcon,
  settings: SettingsIcon,
  questions: CircleQuestionMarkIcon,
  banks: ArchiveIcon,
  exams: ClipboardListIcon,
  grading: ClipboardCheckIcon,
  results: TrophyIcon,
  profile: UserIcon,
  notifications: BellIcon,
  approvals: UserCheckIcon,
};

function isActive(pathname: string, href: string, isRoot: boolean): boolean {
  if (isRoot) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav({
  items,
  secondary,
  onNavigate,
}: {
  items: NavItem[];
  secondary: NavItem[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  // Role home pages (/admin, /teacher, /student) only highlight on exact match.
  const rootHref = items[0]?.href;

  const renderItem = (item: NavItem) => {
    const Icon = ICONS[item.icon];
    const active = isActive(pathname, item.href, item.href === rootHref);
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          onClick={onNavigate}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
            active
              ? "bg-sidebar-accent text-sidebar-accent-foreground"
              : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
          )}
        >
          <Icon className="size-5 shrink-0" aria-hidden />
          {item.label}
        </Link>
      </li>
    );
  };

  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-6 p-3">
      <ul className="flex flex-col gap-1">{items.map(renderItem)}</ul>
      <ul className="mt-auto flex flex-col gap-1 border-t pt-3">{secondary.map(renderItem)}</ul>
    </nav>
  );
}

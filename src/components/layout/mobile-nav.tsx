"use client";

import { MenuIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { AreaName } from "./area";
import type { NavItem } from "./nav-config";
import { SidebarBrand } from "./sidebar-brand";
import { SidebarNav } from "./sidebar-nav";

export function MobileNav({
  items,
  secondary,
  home,
  area,
}: {
  items: NavItem[];
  secondary: NavItem[];
  home: string;
  /** The menu opens in a portal outside the page frame, so it carries the area itself. */
  area: AreaName;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation menu">
          <MenuIcon />
        </Button>
      </SheetTrigger>
      <SheetContent
        data-area={area}
        data-tone="brand"
        side="left"
        className="flex w-72 flex-col overflow-y-auto bg-sidebar p-0 text-sidebar-foreground"
      >
        <SheetHeader className="p-0">
          <SheetTitle asChild>
            <div>
              <SidebarBrand href={home} />
            </div>
          </SheetTitle>
        </SheetHeader>
        <SidebarNav items={items} secondary={secondary} onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}

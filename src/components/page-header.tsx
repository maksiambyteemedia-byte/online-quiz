import type { ReactNode } from "react";
import { Logo } from "@/components/layout/brand";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  welcome = false,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** The home page of a role: a green-tinted banner with the logo. */
  welcome?: boolean;
}) {
  return (
    // Wraps (instead of overflowing) when the actions do not fit beside the title.
    <div
      className={cn(
        "mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 md:mb-10",
        welcome &&
          "relative items-center overflow-hidden rounded-xl border-l-4 border-(--area-2) bg-card [background-image:var(--area-hero)] p-5 ring-1 ring-foreground/5 sm:p-7",
      )}
    >
      <div className="min-w-0 flex-[1_1_20rem]">
        <h1 className="text-3xl font-semibold tracking-[-0.02em] text-balance">{title}</h1>
        {description ? (
          <p className="mt-2 text-[15px] text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {welcome ? <Logo width={112} className="max-sm:hidden" /> : null}
      {actions ? <div className="flex min-w-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

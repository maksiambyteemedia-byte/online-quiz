import { ArrowRightIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { EmojiTile, emojiForIcon } from "@/components/emoji";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** With `href` the whole card is a link to the list behind the number. */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  href,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  href?: string;
}) {
  const emoji = Icon ? emojiForIcon(Icon) : undefined;
  const card = (
    <Card
      data-slot="stat-card"
      className={cn(
        "max-sm:[--card-spacing:--spacing(4)]",
        href &&
          "h-full transition-shadow group-hover/stat:shadow-md group-hover/stat:ring-primary/40",
      )}
    >
      <CardContent className="flex items-start justify-between gap-2 max-sm:px-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">
            {label}
            {href ? (
              <ArrowRightIcon
                className="ml-1 inline size-3.5 transition-transform group-hover/stat:translate-x-0.5"
                aria-hidden
              />
            ) : null}
          </p>
          <p data-slot="stat-value" className="mt-2 text-2xl font-medium tabular-nums sm:text-3xl">
            {value}
          </p>
          {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        {emoji ? (
          <EmojiTile name={emoji} className="max-sm:hidden" />
        ) : Icon ? (
          <span className="flex size-10 items-center justify-center rounded-[10px] bg-muted text-foreground">
            <Icon className="size-5" aria-hidden />
          </span>
        ) : null}
      </CardContent>
    </Card>
  );
  if (!href) return card;
  return (
    <Link
      href={href}
      className="group/stat rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {card}
    </Link>
  );
}

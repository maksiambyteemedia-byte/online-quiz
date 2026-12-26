import type { LucideIcon } from "lucide-react";
import { EmojiTile, emojiForIcon } from "@/components/emoji";
import { Card, CardContent } from "@/components/ui/card";

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
}) {
  const emoji = Icon ? emojiForIcon(Icon) : undefined;
  return (
    <Card data-slot="stat-card" className="max-sm:[--card-spacing:--spacing(4)]">
      <CardContent className="flex items-start justify-between gap-2 max-sm:px-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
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
}

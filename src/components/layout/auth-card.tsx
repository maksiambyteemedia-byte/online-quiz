import type { ReactNode } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { APP_TAGLINE, UNIVERSITY_MOTTO, UNIVERSITY_NAME } from "@/lib/config";
import { Logo, Seal, Wordmark } from "./brand";

export function AuthCard({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="flex w-full max-w-md items-stretch overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10 lg:max-w-5xl">
      <BrandPanel />
      <Card className="w-full rounded-none ring-0 lg:w-[27rem] lg:shrink-0 lg:border-l">
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl font-medium">{title}</h1>
          </CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
        <CardContent>{children}</CardContent>
        {footer ? (
          <CardFooter className="justify-center text-sm text-muted-foreground">{footer}</CardFooter>
        ) : null}
      </Card>
    </div>
  );
}

/** Beside the form on wide screens; phones already show both logos in the header. */
function BrandPanel() {
  return (
    <div className="hidden flex-1 flex-col items-center justify-center gap-8 p-10 text-center lg:flex">
      <div className="flex items-center gap-6">
        <Seal size={132} />
        <span aria-hidden className="h-28 w-px bg-border" />
        <Logo width={150} />
      </div>
      <div>
        <Wordmark className="text-4xl text-(--brand-deep)" />
        <p className="mt-2 text-muted-foreground">{APP_TAGLINE}</p>
      </div>
      <div className="border-t-2 border-(--area-2) pt-4">
        <p className="font-heading text-lg font-semibold">{UNIVERSITY_NAME}</p>
        <p className="text-sm text-muted-foreground italic">{UNIVERSITY_MOTTO}</p>
      </div>
    </div>
  );
}

/** Placeholder shown while a form waits for request-time data (search params). */
export function AuthFormSkeleton({ fields = 2 }: { fields?: number }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading form">
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
      <Skeleton className="h-9 w-full" />
    </div>
  );
}

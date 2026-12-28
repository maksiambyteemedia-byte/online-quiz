import Image from "next/image";
import Link from "next/link";
import { APP_NAME_PARTS } from "@/lib/config";
import { cn } from "@/lib/utils";

/** The name in its two colours: "KYAU Exam" and a gold "Flow". */
export function Wordmark({
  stacked = false,
  className,
}: {
  stacked?: boolean;
  className?: string;
}) {
  const { school, first, second } = APP_NAME_PARTS;
  return (
    <span
      className={cn("font-display leading-[1.05] font-extrabold tracking-[-0.02em]", className)}
    >
      <span className={stacked ? "block" : undefined}>{school} </span>
      {first}
      <span className="text-(--brand-gold) italic">{second}</span>
    </span>
  );
}

/** The university's seal. Decorative: the university or the app is always named next to it. */
export function Seal({ size, className }: { size: number; className?: string }) {
  return (
    <Image
      src="/kyau-seal.png"
      alt=""
      width={size}
      height={size}
      loading="eager"
      className={cn("shrink-0 rounded-full", className)}
    />
  );
}

/** The app's logo on the page or a card; dark mode has its own version. */
export function Logo({ width, className }: { width: number; className?: string }) {
  const shared = { alt: "", width, height: Math.round(width * 0.9), loading: "eager" } as const;
  return (
    <span className={cn("shrink-0", className)}>
      <Image {...shared} alt="" src="/kyau-examflow.png" className="h-auto dark:hidden" />
      <Image
        {...shared}
        alt=""
        src="/kyau-examflow-on-dark.png"
        className="hidden h-auto dark:block"
      />
    </span>
  );
}

/** Home link for the green bars (inside data-tone="brand"), optionally led by the seal. */
export function Brand({
  href = "/",
  seal = false,
  className,
}: {
  href?: string;
  seal?: boolean;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2.5 rounded-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        className,
      )}
    >
      {seal ? (
        <>
          <Seal size={52} className="max-sm:size-11" />
          <span aria-hidden className="mx-0.5 h-10 w-px bg-white/40" />
        </>
      ) : null}
      <Image
        src="/kyau-examflow-on-dark.png"
        alt=""
        width={48}
        height={44}
        loading="eager"
        className="h-auto w-12 shrink-0 max-sm:w-10"
      />
      <Wordmark stacked className="text-lg" />
    </Link>
  );
}

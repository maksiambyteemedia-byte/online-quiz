import { UNIVERSITY_NAME, APP_NAME } from "@/lib/config";
import { Seal, Wordmark } from "./brand";

/** Footer of the public pages. */
export function SiteFooter() {
  return (
    <footer data-tone="brand" className="bg-background text-foreground">
      <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-6 sm:px-6">
        <Seal size={64} />
        <span aria-hidden className="h-14 w-px bg-white/40" />
        <div>
          <Wordmark stacked className="text-xl" />
          <p className="mt-1 text-sm">{UNIVERSITY_NAME}</p>
        </div>
      </div>
      <p className="border-t px-4 py-3 text-center text-xs">
        © 2026 {APP_NAME}. All rights reserved.
      </p>
    </footer>
  );
}

import { Area } from "@/components/layout/area";
import { Brand } from "@/components/layout/brand";
import { SiteFooter } from "@/components/layout/site-footer";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <Area name="public" className="flex min-h-dvh flex-col [background-image:var(--area-hero)]">
      <header data-tone="brand" className="bg-background px-4 py-3 text-foreground sm:px-6">
        <Brand seal />
      </header>
      <main
        id="main"
        className="flex flex-1 items-start justify-center px-4 py-6 sm:items-center sm:py-12"
      >
        {children}
      </main>
      <SiteFooter />
    </Area>
  );
}

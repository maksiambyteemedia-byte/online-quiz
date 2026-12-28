import Link from "next/link";
import { Seal, Wordmark } from "./brand";

/** Top of the sidebar and of the phone menu: the seal with the app's name below it. */
export function SidebarBrand({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="mx-3 flex flex-col items-center gap-2.5 rounded-lg border-b pt-5 pb-4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <Seal size={88} />
      <Wordmark className="text-xl" />
    </Link>
  );
}

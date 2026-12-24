"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { decideTeacherAction } from "../actions";

export function ApproveTeacher({ userId }: { userId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3">
      <p className="text-sm">
        This teacher cannot use the teacher area until you approve. Check that you know them first.
      </p>
      <Button
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const r = await decideTeacherAction(userId, true);
            if (r.ok) toast.success(r.message ?? "Approved.");
            else toast.error(r.error);
            router.refresh();
          })
        }
      >
        Approve teacher
      </Button>
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { decideTeacherAction } from "../actions";

export function TeacherDecisionButtons({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmReject, setConfirmReject] = useState(false);

  const decide = (approve: boolean) =>
    new Promise<void>((resolve) =>
      startTransition(async () => {
        const result = await decideTeacherAction(userId, approve);
        if (result.ok) toast.success(result.message ?? "Done.");
        else toast.error(result.error);
        router.refresh();
        resolve();
      }),
    );

  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button
        size="sm"
        disabled={pending}
        aria-label={`Approve ${name}`}
        onClick={() => decide(true)}
      >
        Approve
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        aria-label={`Reject ${name}`}
        onClick={() => setConfirmReject(true)}
      >
        Reject
      </Button>
      <ConfirmDialog
        open={confirmReject}
        onOpenChange={setConfirmReject}
        title={`Reject ${name}?`}
        description="They cannot use the teacher area and are told by email. This cannot be undone here."
        confirmLabel="Reject"
        destructive
        onConfirm={() => decide(false)}
      />
    </div>
  );
}

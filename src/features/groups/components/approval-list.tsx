"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFieldId } from "@/hooks/use-field-id";
import type { ActionResult } from "@/lib/server/action-result";
import { approveStudentAction, rejectStudentAction } from "../actions";
import type { WaitingStudent } from "../queries";
import type { BatchOption } from "./move-student-dialog";

export function ApprovalList({
  students,
  batches,
}: {
  students: WaitingStudent[];
  batches: BatchOption[];
}) {
  return (
    <ul className="grid gap-4 lg:grid-cols-2">
      {students.map((s) => (
        <li key={s.id}>
          <ApprovalCard student={s} batches={batches} />
        </li>
      ))}
    </ul>
  );
}

function ApprovalCard({ student, batches }: { student: WaitingStudent; batches: BatchOption[] }) {
  const router = useRouter();
  const id = useFieldId()(`batch-${student.id}`);
  const [pending, startTransition] = useTransition();
  const [batch, setBatch] = useState(student.groupId ?? "");
  const [rejecting, setRejecting] = useState(false);
  const run = async (action: () => Promise<ActionResult>) => {
    const result = await action();
    if (result.ok) toast.success(result.message ?? "Done.");
    else toast.error(result.error);
    router.refresh();
  };

  const facts = [
    ["Student ID", student.studentNo ?? "Not given yet"],
    ["Department", student.department ?? "Not given yet"],
    ["Email", student.email],
    ["Wrote as batch", student.batchText ?? "—"],
  ] as const;

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-medium wrap-anywhere">{student.name}</h2>
          {student.emailConfirmed ? null : <Badge variant="outline">Email not confirmed</Badge>}
        </div>
        <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1.5 text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="wrap-anywhere tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <Field>
          <FieldLabel htmlFor={id}>
            Put in batch<span className="sr-only">: {student.name}</span>
          </FieldLabel>
          <NativeSelect
            id={id}
            className="w-full"
            value={batch}
            onChange={(e) => setBatch(e.target.value)}
          >
            <NativeSelectOption value="">Choose a batch</NativeSelectOption>
            {batches.map((b) => (
              <NativeSelectOption key={b.id} value={b.id}>
                {b.name} ({b.code})
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={pending || !batch}
            onClick={() =>
              startTransition(() => run(() => approveStudentAction(student.id, batch)))
            }
          >
            Approve<span className="sr-only"> {student.name}</span>
          </Button>
          <Button variant="outline" disabled={pending} onClick={() => setRejecting(true)}>
            Reject<span className="sr-only"> {student.name}</span>
          </Button>
        </div>
        <ConfirmDialog
          open={rejecting}
          onOpenChange={setRejecting}
          title={`Reject ${student.name}?`}
          description="Use this for a fake account. It is suspended, not deleted, and its student ID becomes free for the real student. You can reactivate it under Users."
          confirmLabel="Reject account"
          destructive
          onConfirm={() => run(() => rejectStudentAction(student.id))}
        />
      </CardContent>
    </Card>
  );
}

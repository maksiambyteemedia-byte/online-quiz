"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFieldId } from "@/hooks/use-field-id";
import { moveStudentAction } from "../actions";

export type BatchOption = { id: string; code: string; name: string };

/** Admin: puts a student who is in the wrong batch into the right one. */
export function MoveStudentDialog({
  groupId,
  student,
  batches,
  onClose,
}: {
  groupId: string;
  student: { id: string; name: string };
  batches: BatchOption[];
  onClose: () => void;
}) {
  const router = useRouter();
  const fid = useFieldId();
  const [target, setTarget] = useState("");
  const [pending, startTransition] = useTransition();

  const move = () =>
    startTransition(async () => {
      const result = await moveStudentAction(groupId, student.id, target);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(result.message ?? "Student moved.");
      onClose();
      router.refresh();
    });

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move {student.name}</DialogTitle>
          <DialogDescription>
            They leave this batch and join the new one at once. Their finished exams and results are
            kept.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor={fid("target")}>New batch</FieldLabel>
          <NativeSelect
            id={fid("target")}
            className="w-full"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <NativeSelectOption value="">Choose a batch</NativeSelectOption>
            {batches.map((b) => (
              <NativeSelectOption key={b.id} value={b.id}>
                {b.code} — {b.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={pending || !target} onClick={move}>
            {pending ? "Moving…" : "Move student"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

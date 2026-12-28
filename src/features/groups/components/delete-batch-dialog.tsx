"use client";

import { Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFieldId } from "@/hooks/use-field-id";
import { deleteGroupAction } from "../actions";
import type { BatchOption } from "./move-student-dialog";

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Confirms deleting a batch; an admin can put its students into another one. */
export function DeleteBatchButton({
  batch,
  targets = [],
  listPath,
  compact = false,
}: {
  batch: { id: string; name: string; students: number; exams: number };
  /** Batches the students can move to; empty for teachers, who cannot move anyone. */
  targets?: BatchOption[];
  /** Page to open afterwards; none when already on the list. */
  listPath?: string;
  /** Icon only, for a table row. */
  compact?: boolean;
}) {
  const router = useRouter();
  const fid = useFieldId();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const choices = targets.filter((t) => t.id !== batch.id);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={compact ? "icon" : "default"}
        className="text-destructive"
        aria-label={compact ? `Delete ${batch.name}` : undefined}
        onClick={() => {
          setTarget("");
          setOpen(true);
        }}
      >
        {compact ? <Trash2Icon aria-hidden /> : "Delete batch"}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete ${batch.name}?`}
        description={`It has ${count(batch.students, "student")} and ${count(batch.exams, "exam")}. Accounts, exams, answers and results are kept; only the batch is removed. This cannot be undone.`}
        confirmLabel="Delete batch"
        destructive
        onConfirm={async () => {
          const result = await deleteGroupAction(batch.id, target || null);
          if (!result.ok) {
            toast.error(result.error);
            return;
          }
          toast.success(result.message ?? "Deleted.");
          if (listPath) router.push(listPath);
          router.refresh();
        }}
      >
        {batch.students > 0 && choices.length > 0 ? (
          <Field>
            <FieldLabel htmlFor={fid("target")}>Its students</FieldLabel>
            <NativeSelect
              id={fid("target")}
              className="w-full"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              <NativeSelectOption value="">Choose a new batch when they sign in</NativeSelectOption>
              {choices.map((b) => (
                <NativeSelectOption key={b.id} value={b.id}>
                  Move to {b.code} — {b.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {target ? null : (
              <FieldDescription>
                You approve each of them for the batch they choose.
              </FieldDescription>
            )}
          </Field>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

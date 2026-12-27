"use client";

import { Loader2Icon, RotateCcwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { reopenAttemptAction } from "../actions";

/** Lets a student continue an exam that was closed because they left it. */
export function ReopenExam({
  attemptId,
  studentName,
  timeLeft,
}: {
  attemptId: string;
  studentName: string;
  timeLeft: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const reopen = () =>
    startTransition(async () => {
      const result = await reopenAttemptAction(attemptId);
      setOpen(false);
      if (result.ok) toast.success(result.message ?? "Exam reopened.");
      else toast.error(result.error);
      router.refresh();
    });

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button>
          <RotateCcwIcon aria-hidden /> Reopen exam
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Reopen the exam for {studentName}?</AlertDialogTitle>
          <AlertDialogDescription>
            They keep their answers and get the {timeLeft} that was left. The clock starts when they
            continue. They get one new warning. Marks given so far are removed, because the answers
            can still change.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button onClick={reopen} disabled={pending}>
            {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            Reopen
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

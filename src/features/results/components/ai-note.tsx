import { SparklesIcon, TriangleAlertIcon } from "lucide-react";

export type AiNoteData = {
  marks: string | null;
  reason: string | null;
  notice: { kind: "working" | "teacher"; text: string } | null;
};

/** Teacher only: what the AI decided about a written answer, or why it left it to the teacher. */
export function AiNote({ ai, maxMarks }: { ai: AiNoteData; maxMarks: string }) {
  if (!ai.notice && !ai.reason) return null;
  const needsTeacher = ai.notice?.kind === "teacher";
  const Icon = needsTeacher ? TriangleAlertIcon : SparklesIcon;
  return (
    <div
      className={
        needsTeacher
          ? "flex gap-2 rounded-lg border border-amber-600/40 bg-amber-600/5 px-3 py-2 text-sm"
          : "flex gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
      }
    >
      <Icon
        className={
          needsTeacher
            ? "mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400"
            : "mt-0.5 size-4 shrink-0 text-muted-foreground"
        }
        aria-hidden
      />
      <div className="min-w-0">
        {ai.notice ? <p className="font-medium">{ai.notice.text}</p> : null}
        {ai.marks !== null ? (
          <p className="font-medium">
            {ai.notice ? "AI suggestion" : "AI mark"}: {ai.marks} / {maxMarks}
          </p>
        ) : null}
        {ai.reason ? <p className="break-words whitespace-pre-wrap">{ai.reason}</p> : null}
      </div>
    </div>
  );
}

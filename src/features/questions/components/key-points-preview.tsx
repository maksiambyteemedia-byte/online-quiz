"use client";

import { useWatch, type Control } from "react-hook-form";
import { formatKeyPoint, keyPointCents, parseKeyPoints } from "@/lib/domain/key-points";
import { centsToMarks, marksToCents } from "@/lib/domain/marks";
import type { QuestionDraft } from "../draft";

function marksCentsOf(marks: string): number | null {
  try {
    const cents = marksToCents(marks);
    return cents > 0 ? cents : null;
  } catch {
    return null;
  }
}

/** Live list of the key points being typed, with each one's share of the question's marks. */
export function KeyPointsPreview({ control }: { control: Control<QuestionDraft> }) {
  const text = useWatch({ control, name: "keyPointsText" });
  const marks = useWatch({ control, name: "marks" });
  const points = parseKeyPoints(text ?? "").filter(
    (p) => p.phrases.length > 0 && Number.isInteger(p.weight) && p.weight >= 1,
  );
  if (points.length === 0) return null;
  const marksCents = marksCentsOf(marks ?? "");

  return (
    <div className="rounded-lg bg-muted px-3 py-2 text-sm">
      <p className="mb-1 text-xs font-medium text-muted-foreground">
        Automatic marking: {points.length} key {points.length === 1 ? "point" : "points"}
      </p>
      <ul className="flex flex-col gap-0.5">
        {points.map((point, i) => (
          <li key={i} className="flex gap-2">
            <span className="min-w-0 flex-1 break-words">
              {formatKeyPoint({ ...point, weight: 1 })}
            </span>
            {marksCents === null ? null : (
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {centsToMarks(
                  keyPointCents(
                    marksCents,
                    points,
                    points.map((_, j) => j === i),
                  ),
                )}{" "}
                marks
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

import type { PartResult } from "@/lib/domain/course-total";

/** One class test or the final: "2/10" with its percentage, or why it does not count yet. */
export function PartMark({ part }: { part: PartResult }) {
  switch (part.status) {
    case "SCORED":
      return (
        <span className="tabular-nums">
          {part.score}/{part.maxScore}{" "}
          <span className="text-muted-foreground">({part.percentage}%)</span>
        </span>
      );
    case "MISSED":
      return <span>0 (not taken)</span>;
    case "WAITING":
      return <span className="text-muted-foreground">No result yet</span>;
    case "NONE":
      return <span className="text-muted-foreground">—</span>;
  }
}

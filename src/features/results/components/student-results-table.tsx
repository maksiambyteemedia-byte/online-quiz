import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { provisionalScoreText } from "@/lib/results/outcome";
import type { StudentResultRow } from "../queries";
import { PassBadge } from "./result-badges";

function NotReleased({ row }: { row: StudentResultRow }) {
  return (
    <span className="text-sm text-muted-foreground">
      {row.availableAt ? (
        <>
          From{" "}
          <LocalTime iso={row.availableAt.toISOString()} dateStyle="medium" timeStyle="short" />
        </>
      ) : (
        "Released by your teacher"
      )}
    </span>
  );
}

/** A student's finished attempts, with scores where the teacher's setting allows. */
export function StudentResultsTable({ rows }: { rows: StudentResultRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Exam</TableHead>
          <TableHead className="hidden sm:table-cell">Finished</TableHead>
          <TableHead>Score</TableHead>
          <TableHead className="hidden md:table-cell">Outcome</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell className="whitespace-normal">
              <Link
                href={`/student/results/${row.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {row.exam.title}
              </Link>
              <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <Badge variant="outline">{row.exam.subject.code}</Badge>
                Attempt {row.attemptNo}
                {row.submitReason === "VIOLATION"
                  ? " · closed: you left the exam"
                  : row.status === "EXPIRED"
                    ? " · time ran out"
                    : ""}
              </span>
            </TableCell>
            <TableCell className="hidden text-muted-foreground sm:table-cell">
              {row.submittedAt ? (
                <LocalTime
                  iso={row.submittedAt.toISOString()}
                  dateStyle="medium"
                  timeStyle="short"
                />
              ) : (
                "—"
              )}
            </TableCell>
            <TableCell>
              {row.result?.status === "PROVISIONAL" ? (
                <span className="text-muted-foreground tabular-nums">
                  {provisionalScoreText(row.result.score, row.result.maxScore)}
                </span>
              ) : row.result ? (
                <span className="tabular-nums">
                  <span className="font-medium">
                    {row.result.score} / {row.result.maxScore}
                  </span>{" "}
                  <span className="text-muted-foreground">({row.result.percentage}%)</span>
                </span>
              ) : (
                <NotReleased row={row} />
              )}
            </TableCell>
            <TableCell className="hidden md:table-cell">
              {row.result ? (
                <PassBadge
                  passed={row.result.passed}
                  provisional={row.result.status === "PROVISIONAL"}
                  leftExam={row.result.leftExam}
                />
              ) : (
                <Badge variant="outline" className="text-muted-foreground">
                  Not released
                </Badge>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

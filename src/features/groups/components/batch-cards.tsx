import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import type { TeacherGroup } from "../queries";

/** One card per batch: open it to see its students and courses. */
export function BatchCards({ groups }: { groups: TeacherGroup[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {groups.map((g) => (
        <li key={g.id}>
          <Card className="h-full">
            <CardHeader>
              <CardTitle>
                <h3>{g.name}</h3>
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {g._count.members} student{g._count.members === 1 ? "" : "s"}
              </p>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {g.subjects.length === 0 ? (
                <span className="text-sm text-muted-foreground">No courses yet</span>
              ) : (
                g.subjects.map(({ subject }) => (
                  <Badge key={subject.id} variant="secondary">
                    {subject.code}
                  </Badge>
                ))
              )}
            </CardContent>
            <CardFooter className="mt-auto">
              <Button asChild size="sm">
                <Link href={`/teacher/groups/${g.id}`}>
                  Open batch <ArrowRightIcon aria-hidden />
                  <span className="sr-only">: {g.name}</span>
                </Link>
              </Button>
            </CardFooter>
          </Card>
        </li>
      ))}
    </ul>
  );
}

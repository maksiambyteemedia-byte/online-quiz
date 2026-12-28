"use client";

import { Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/server/action-result";
import { deleteDepartmentAction, saveDepartmentAction } from "../actions";

type Row = { id: string; name: string; _count: { students: number } };

/** The list students choose from at sign-up. */
export function DepartmentList({ departments }: { departments: Row[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [added, setAdded] = useState("");

  const run = (action: () => Promise<ActionResult>, done?: () => void) =>
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        toast.success(result.message ?? "Saved.");
        done?.();
      } else {
        toast.error(result.fieldErrors?.name?.[0] ?? result.error);
      }
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3">
        {departments.map((d) => (
          <li key={d.id}>
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get("name") ?? "");
                run(() => saveDepartmentAction(name, d.id));
              }}
            >
              <Input
                name="name"
                key={d.name}
                defaultValue={d.name}
                aria-label={`Name of ${d.name}`}
                className="min-w-48 flex-1"
              />
              <Button type="submit" variant="outline" disabled={pending}>
                Rename<span className="sr-only"> {d.name}</span>
              </Button>
              {d._count.students === 0 ? (
                <Button
                  variant="ghost"
                  size="icon"
                  type="button"
                  disabled={pending}
                  aria-label={`Delete ${d.name}`}
                  onClick={() => run(() => deleteDepartmentAction(d.id))}
                >
                  <Trash2Icon />
                </Button>
              ) : (
                <span className="text-sm text-muted-foreground">
                  {d._count.students} student{d._count.students === 1 ? "" : "s"}
                </span>
              )}
            </form>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => saveDepartmentAction(added),
            () => setAdded(""),
          );
        }}
      >
        <Input
          value={added}
          onChange={(e) => setAdded(e.target.value)}
          aria-label="New department"
          placeholder="New department"
          className="min-w-48 flex-1"
        />
        <Button type="submit" disabled={pending || !added.trim()}>
          Add
        </Button>
      </form>
    </div>
  );
}

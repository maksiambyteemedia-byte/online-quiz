import { BookOpenIcon } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { ClassCards } from "@/features/classes/components/class-cards";
import { listTeacherClasses } from "@/features/classes/queries";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "My courses" };

export default async function MyClassesPage() {
  const user = await requireRole("TEACHER");
  const classes = await listTeacherClasses(user.id);
  return (
    <>
      <PageHeader
        title="My courses"
        description="The courses an administrator assigned to you. You can also create exams for the courses of any batch."
      />
      {classes.length === 0 ? (
        <EmptyState
          icon={BookOpenIcon}
          title="No courses assigned to you"
          description="You do not need this to work: open a batch and create an exam in any of its courses."
        />
      ) : (
        <ClassCards classes={classes} />
      )}
    </>
  );
}

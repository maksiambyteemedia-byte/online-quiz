import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { saveStudentDetailsAction } from "@/features/auth/actions";
import { StudentDetailsForm } from "@/features/auth/components/student-details-form";
import { listDepartments } from "@/features/departments/queries";
import { requireRole } from "@/lib/rbac/guards";
import { db } from "@/lib/server/db";

export const metadata: Metadata = { title: "Your student ID" };

export default async function StudentDetailsPage() {
  const user = await requireRole("STUDENT");
  const [row, departments] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { studentNo: true, departmentId: true },
    }),
    listDepartments(),
  ]);
  if (row.studentNo) redirect("/student");
  return (
    <>
      <PageHeader
        title="Your student ID"
        description="Give your student ID and department once. From then on you sign in with your student ID instead of your email."
      />
      <Card className="max-w-xl">
        <CardContent>
          <StudentDetailsForm
            departments={departments}
            initial={{ studentNo: "", departmentId: row.departmentId ?? "" }}
            save={saveStudentDetailsAction}
            next="/student"
          />
        </CardContent>
      </Card>
    </>
  );
}

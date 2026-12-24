import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthCard } from "@/components/layout/auth-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { logoutAction } from "@/features/auth/actions";
import { isUnapprovedTeacher } from "@/lib/rbac/access";
import { requireUser } from "@/lib/rbac/guards";
import { ROLE_HOME } from "@/lib/rbac/permissions";

export const metadata: Metadata = { title: "Waiting for approval" };

async function ApprovalStatus() {
  const user = await requireUser();
  if (!isUnapprovedTeacher(user)) redirect(ROLE_HOME[user.role]);
  return (
    <div className="flex flex-col gap-6">
      <p>
        {user.teacherApproval === "REJECTED"
          ? "Your teacher account was not approved. Contact your school's administrator."
          : "Your account is waiting for admin approval."}
      </p>
      <form action={logoutAction}>
        <Button type="submit" variant="outline" className="w-full">
          Sign out
        </Button>
      </form>
    </div>
  );
}

/** Where teachers land until an administrator lets them in (see requireRole). */
export default function PendingApprovalPage() {
  return (
    <AuthCard title="Teacher account">
      <Suspense fallback={<Skeleton className="h-24 w-full" />}>
        <ApprovalStatus />
      </Suspense>
    </AuthCard>
  );
}

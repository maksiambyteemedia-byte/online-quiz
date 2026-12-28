import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SettingsForm } from "@/features/admin/components/settings-form";
import { DepartmentList } from "@/features/departments/components/department-list";
import { listDepartmentsWithCounts } from "@/features/departments/queries";
import { getAllSettings } from "@/features/settings/settings";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettingsPage() {
  await requireRole("ADMIN");
  const [settings, departments] = await Promise.all([
    getAllSettings(),
    listDepartmentsWithCounts(),
  ]);
  const zones = Intl.supportedValuesOf("timeZone");
  const timeZones = zones.includes(settings["app.timezone"])
    ? zones
    : [settings["app.timezone"], ...zones];
  if (!timeZones.includes("UTC")) timeZones.unshift("UTC");

  return (
    <>
      <PageHeader title="Settings" description="Platform-wide options. Changes are audited." />
      <Card className="max-w-2xl">
        <CardContent>
          <SettingsForm
            timeZones={timeZones}
            initial={{
              selfRegistration: settings["auth.selfRegistration"],
              timezone: settings["app.timezone"],
              emailEnabled: settings["email.enabled"],
            }}
          />
        </CardContent>
      </Card>
      <Card className="mt-6 max-w-2xl">
        <CardHeader>
          <CardTitle>
            <h2>Departments</h2>
          </CardTitle>
          <CardDescription>Students choose theirs when they sign up.</CardDescription>
        </CardHeader>
        <CardContent>
          <DepartmentList departments={departments} />
        </CardContent>
      </Card>
    </>
  );
}

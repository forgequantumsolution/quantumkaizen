import { Outlet } from "react-router-dom";
import ModuleHeader from "@/components/layout/ModuleHeader";
import { Database, FileText, Target, ListChecks, Settings2 } from "lucide-react";
import PageContainer from "@/components/layout/PageContainer";
import { useAuthStore } from "@/stores/authStore";

// `permission` gates each tab — see lib/navAccess.ts + Access Control → Menu Access.
const TABS = [
  { to: "/audit/master", label: "Audit Master", icon: Database, permission: "audit_master.read" },
  { to: "/audit/focus-areas", label: "Focus Area", icon: Target, permission: "focus_area.read" },
  { to: "/audit/audit-types", label: "Audit Type", icon: ListChecks, permission: "audit_type.read" },
  { to: "/audit/iso-standards", label: "ISO Standards", icon: FileText, permission: "iso_standard.read" },
];

export default function AuditConfigLayout() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const tabs = TABS.filter((t) => hasPermission(t.permission));
  return (
    <PageContainer>
      <ModuleHeader icon={Settings2} eyebrow="Audit" title="Configuration" tabs={tabs} gutter={false} />

      <Outlet />
    </PageContainer>
  );
}

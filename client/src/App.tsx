import { useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import AppLayout from '@/components/layout/AppLayout';
import ProtectedRoute from '@/components/layout/ProtectedRoute';
import LoginPage from '@/pages/LoginPage';
import AuditModuleLayout from '@/features/audit/AuditModuleLayout';
import LmsModuleLayout, { LmsIndexRedirect } from '@/features/lms/LmsModuleLayout';
import LmsConfigLayout from '@/features/lms/LmsConfigLayout';
import OjtLayout, { OjtIndexRedirect } from '@/features/lms/ojt/OjtLayout';
import TrainingSection, { TrainingSectionRedirect } from '@/features/lms/manage/TrainingSection';
import LimsConfigLayout from '@/features/lims/LimsConfigLayout';
import LimsModuleLayout from '@/features/lims/LimsModuleLayout';
import LimsRouteGuard from '@/features/lims/LimsRouteGuard';
import LabResourcesLayout from '@/features/lims/resources/LabResourcesLayout';
import CalibrationModuleLayout from '@/features/calibration/CalibrationModuleLayout';
import CalibrationConfigLayout from '@/features/calibration/CalibrationConfigLayout';
import AuditConfigLayout from '@/features/audit/AuditConfigLayout';
import RiskModuleLayout from '@/features/risk/RiskModuleLayout';
import RiskConfigLayout from '@/features/risk/RiskConfigLayout';
import SupplierModuleLayout from '@/features/supplier-quality/SupplierModuleLayout';
import ComplaintsLayout from '@/features/complaints/ComplaintsLayout';
import RecallLayout from '@/features/recall/RecallLayout';
import InspectionsLayout from '@/features/inspections/InspectionsLayout';
import { useIdleLogout } from '@/lib/useIdleLogout';
import AppearanceProvider from '@/components/theme/AppearanceProvider';
import PageContainer from '@/components/layout/PageContainer';
import { lazyPage } from '@/lib/lazyPage';

// Pages are split per route: each loads its own chunk on first visit. The app
// shell (login, layouts, guards) stays eager so navigation never blanks the frame.
const DashboardPage = lazyPage(() => import('@/features/dashboard/DashboardPage'));
// Workflows
const WorkflowsPage = lazyPage(() => import('@/features/workflows/WorkflowsPage'));
const WorkflowDetailPage = lazyPage(() => import('@/features/workflows/WorkflowDetailPage'));
const WorkflowBuilderPage = lazyPage(() => import('@/features/workflows/builder/WorkflowBuilderPage'));
const WorkflowLookupsPage = lazyPage(() => import('@/features/admin/workflow-lookups/WorkflowLookupsPage'));
const BusinessCalendarsPage = lazyPage(() => import('@/features/admin/business-calendars/BusinessCalendarsPage'));
const AuditTrailPage = lazyPage(() => import('@/features/admin/audit-trail/AuditTrailPage'));
const OutOfOfficePage = lazyPage(() => import('@/features/profile/OutOfOfficePage'));
const ProfilePage = lazyPage(() => import('@/features/profile/ProfilePage'));
// Tickets
const TicketsPage = lazyPage(() => import('@/features/tickets/TicketsPage'));
const MyWorkPage = lazyPage(() => import('@/features/tickets/MyWorkPage'));
const TicketDetailPage = lazyPage(() => import('@/features/tickets/TicketDetailPage'));
// Modules (dynamic, per workflow type)
const ModulePage = lazyPage(() => import('@/features/modules/ModulePage'));
// Dynamic Forms
const FormEditorPage = lazyPage(() => import('@/features/forms/builder/FormEditorPage'));
const FormFillPage = lazyPage(() => import('@/features/forms/FormFillPage'));
const FieldTypesPage = lazyPage(() => import('@/features/forms/FieldTypesPage'));
// Audit module
const AuditRegisterListPage = lazyPage(() => import('@/features/audit/AuditRegisterListPage'));
const AuditRegisterDetailPage = lazyPage(() => import('@/features/audit/AuditRegisterDetailPage'));
const AuditRegisterFormPage = lazyPage(() => import('@/features/audit/AuditRegisterFormPage'));
const AuditProgramListPage = lazyPage(() => import('@/features/audit/AuditProgramListPage'));
const AuditProgramExecutionPage = lazyPage(() => import('@/features/audit/AuditProgramExecutionPage'));
const NonConformanceTrackPage = lazyPage(() => import('@/features/audit/NonConformanceTrackPage'));
const AuditDashboardPage = lazyPage(() => import('@/features/audit/AuditDashboardPage'));
const AuditWorkspacePage = lazyPage(() => import('@/features/audit/AuditWorkspacePage'));
const DocumentListPage = lazyPage(() => import('@/features/dms/DocumentListPage'));
const DocumentEditorPage = lazyPage(() => import('@/features/dms/DocumentEditorPage'));
const DocumentDetailPage = lazyPage(() => import('@/features/dms/DocumentDetailPage'));
const TrainingListPage = lazyPage(() => import('@/features/training/TrainingListPage'));
const TrainingDetailPage = lazyPage(() => import('@/features/training/TrainingDetailPage'));
const CourseListPage = lazyPage(() => import('@/features/lms/CourseListPage'));
const CourseBuilderPage = lazyPage(() => import('@/features/lms/CourseBuilderPage'));
const MyLearningPage = lazyPage(() => import('@/features/lms/MyLearningPage'));
const CatalogPage = lazyPage(() => import('@/features/lms/CatalogPage'));
const CoursePlayerPage = lazyPage(() => import('@/features/lms/CoursePlayerPage'));
const ExamBuilderPage = lazyPage(() => import('@/features/lms/ExamBuilderPage'));
const ExamPlayerPage = lazyPage(() => import('@/features/lms/ExamPlayerPage'));
const GradingPage = lazyPage(() => import('@/features/lms/GradingPage'));
const AssignmentsPage = lazyPage(() => import('@/features/lms/AssignmentsPage'));
const CurriculaPage = lazyPage(() => import('@/features/lms/CurriculaPage'));
const TrainingMatrixPage = lazyPage(() => import('@/features/lms/TrainingMatrixPage'));
const CertificatePage = lazyPage(() => import('@/features/lms/CertificatePage'));
const ReportsPage = lazyPage(() => import('@/features/lms/ReportsPage'));
const CertificateVerifyPage = lazyPage(() => import('@/features/lms/CertificateVerifyPage'));
const LmsDashboardPage = lazyPage(() => import('@/features/lms/LmsDashboardPage'));
const OjtMyQualificationsPage = lazyPage(() => import('@/features/lms/ojt/MyQualificationsPage'));
const OjtTrainerQueuePage = lazyPage(() => import('@/features/lms/ojt/TrainerQueuePage'));
const OjtTaskCataloguePage = lazyPage(() => import('@/features/lms/ojt/TaskCataloguePage'));
const OjtMatrixPage = lazyPage(() => import('@/features/lms/ojt/OjtMatrixPage'));
const OjtBoardPage = lazyPage(() => import('@/features/lms/ojt/OjtBoardPage'));
const OjtQualificationPage = lazyPage(() => import('@/features/lms/ojt/QualificationPage'));
// Training management: classroom, people, planning, question bank.
const TmAssignmentRegisterPage = lazyPage(() => import('@/features/lms/manage/AssignmentRegisterPage'));
const TmTrainingFilePage = lazyPage(() => import('@/features/lms/manage/TrainingFilePage'));
const TmSessionsPage = lazyPage(() => import('@/features/lms/manage/ClassroomPages').then((m) => ({ default: m.SessionsPage })));
const TmTrainersPage = lazyPage(() => import('@/features/lms/manage/ClassroomPages').then((m) => ({ default: m.TrainersPage })));
const TmExternalPage = lazyPage(() => import('@/features/lms/manage/ClassroomPages').then((m) => ({ default: m.ExternalPage })));
const TmSessionFormPage = lazyPage(() => import('@/features/lms/manage/SessionPages').then((m) => ({ default: m.SessionFormPage })));
const TmSessionPage = lazyPage(() => import('@/features/lms/manage/SessionPages').then((m) => ({ default: m.SessionPage })));
const TmTeamPage = lazyPage(() => import('@/features/lms/manage/PeoplePages').then((m) => ({ default: m.TeamPage })));
const TmJobsPage = lazyPage(() => import('@/features/lms/manage/PeoplePages').then((m) => ({ default: m.JobsPage })));
const TmJobFormPage = lazyPage(() => import('@/features/lms/manage/PeoplePages').then((m) => ({ default: m.JobFormPage })));
const TmJobPage = lazyPage(() => import('@/features/lms/manage/PeoplePages').then((m) => ({ default: m.JobPage })));
const TmInductionsPage = lazyPage(() => import('@/features/lms/manage/PeoplePages').then((m) => ({ default: m.InductionsPage })));
const TmTemplatePage = lazyPage(() => import('@/features/lms/manage/PeoplePages').then((m) => ({ default: m.TemplatePage })));
const TmInductionPage = lazyPage(() => import('@/features/lms/manage/PeoplePages').then((m) => ({ default: m.InductionPage })));
const TmNeedsPage = lazyPage(() => import('@/features/lms/manage/PlanningPages').then((m) => ({ default: m.NeedsPage })));
const TmNeedFormPage = lazyPage(() => import('@/features/lms/manage/PlanningPages').then((m) => ({ default: m.NeedFormPage })));
const TmPlansPage = lazyPage(() => import('@/features/lms/manage/PlanningPages').then((m) => ({ default: m.PlansPage })));
const TmPlanPage = lazyPage(() => import('@/features/lms/manage/PlanningPages').then((m) => ({ default: m.PlanPage })));
const TmEffectivenessPage = lazyPage(() => import('@/features/lms/manage/PlanningPages').then((m) => ({ default: m.EffectivenessPage })));
const TmRulesPage = lazyPage(() => import('@/features/lms/manage/PlanningPages').then((m) => ({ default: m.RulesPage })));
const TmBankPage = lazyPage(() => import('@/features/lms/manage/BankPages').then((m) => ({ default: m.BankPage })));
const LabRegistryPage = lazyPage(() => import('@/features/lims/LabRegistryPage'));
const EquipmentListPage = lazyPage(() => import('@/features/lims/EquipmentListPage'));
const EquipmentDetailPage = lazyPage(() => import('@/features/lims/EquipmentDetailPage'));
const CertificationsPage = lazyPage(() => import('@/features/lims/CertificationsPage'));
const MethodsPage = lazyPage(() => import('@/features/lims/MethodsPage'));
const FormulasPage = lazyPage(() => import('@/features/lims/FormulasPage'));
const SpecListPage = lazyPage(() => import('@/features/lims/SpecListPage'));
const SpecDetailPage = lazyPage(() => import('@/features/lims/SpecDetailPage'));
const SampleListPage = lazyPage(() => import('@/features/lims/SampleListPage'));
const SampleRegisterPage = lazyPage(() => import('@/features/lims/SampleRegisterPage'));
const SampleDetailPage = lazyPage(() => import('@/features/lims/SampleDetailPage'));
const StorageLocationsPage = lazyPage(() => import('@/features/lims/StorageLocationsPage'));
const ProductsPage = lazyPage(() => import('@/features/lims/ProductsPage'));
const AnalytesPage = lazyPage(() => import('@/features/lims/AnalytesPage'));
const UnitsPage = lazyPage(() => import('@/features/lims/UnitsPage'));
const SamplingPointsPage = lazyPage(() => import('@/features/lims/SamplingPointsPage'));
const CustomersPage = lazyPage(() => import('@/features/lims/CustomersPage'));
const SuppliersPage = lazyPage(() => import('@/features/lims/SuppliersPage'));
const TestDefinitionsPage = lazyPage(() => import('@/features/lims/TestDefinitionsPage'));
const TestPanelsPage = lazyPage(() => import('@/features/lims/TestPanelsPage'));
const SpecVersionsPage = lazyPage(() => import('@/features/lims/SpecVersionsPage'));
const WorklistsPage = lazyPage(() => import('@/features/lims/WorklistsPage'));
const ImportResultsPage = lazyPage(() => import('@/features/lims/ImportResultsPage'));
const OosListPage = lazyPage(() => import('@/features/lims/OosListPage'));
const OosDetailPage = lazyPage(() => import('@/features/lims/OosDetailPage'));
const QcMaterialsPage = lazyPage(() => import('@/features/lims/QcMaterialsPage'));
const QcChartPage = lazyPage(() => import('@/features/lims/QcChartPage'));
const StabilityListPage = lazyPage(() => import('@/features/lims/StabilityListPage'));
const StabilityDetailPage = lazyPage(() => import('@/features/lims/StabilityDetailPage'));
const CoaListPage = lazyPage(() => import('@/features/lims/CoaListPage'));
const CoaDetailPage = lazyPage(() => import('@/features/lims/CoaDetailPage'));
const CoaVerifyPage = lazyPage(() => import('@/features/lims/CoaVerifyPage'));
const LimsDashboardPage = lazyPage(() => import('@/features/lims/LimsDashboardPage'));
const DataReviewPage = lazyPage(() => import('@/features/lims/DataReviewPage'));
const BatchesPage = lazyPage(() => import('@/features/lims/BatchesPage'));
const BatchReleasePage = lazyPage(() => import('@/features/lims/BatchReleasePage'));
const RetainedSamplesPage = lazyPage(() => import('@/features/lims/RetainedSamplesPage'));
const MonitoringPage = lazyPage(() => import('@/features/lims/monitoring/MonitoringPage'));
const LimsReportsPage = lazyPage(() => import('@/features/lims/ReportsPage'));
const AnalyticalRecordPage = lazyPage(() => import('@/features/lims/AnalyticalRecordPage'));
const ResourcesOverviewPage = lazyPage(() => import('@/features/lims/resources/ResourcesOverviewPage'));
const ReagentsPage = lazyPage(() => import('@/features/lims/resources/ReagentsPage'));
const LabReferenceStandardsPage = lazyPage(() => import('@/features/lims/resources/ReferenceStandardsPage'));
const WorkingStandardsPage = lazyPage(() => import('@/features/lims/resources/WorkingStandardsPage'));
const SolutionsPage = lazyPage(() => import('@/features/lims/resources/SolutionsPage'));
const RecipesPage = lazyPage(() => import('@/features/lims/resources/RecipesPage'));
const ColumnsPage = lazyPage(() => import('@/features/lims/columns/ColumnListPage'));
const ColumnDetailPage = lazyPage(() => import('@/features/lims/columns/ColumnDetailPage'));
const AuthorisationsPage = lazyPage(() => import('@/features/lims/resources/AuthorisationsPage'));
const CalibrationDashboardPage = lazyPage(() => import('@/features/calibration/CalibrationDashboardPage'));
const InstrumentListPage = lazyPage(() => import('@/features/calibration/InstrumentListPage'));
const InstrumentDetailPage = lazyPage(() => import('@/features/calibration/InstrumentDetailPage'));
const CalibrationSchedulePage = lazyPage(() => import('@/features/calibration/CalibrationSchedulePage'));
const CalibrationEventsPage = lazyPage(() => import('@/features/calibration/CalibrationEventsPage'));
const CalibrationEventPage = lazyPage(() => import('@/features/calibration/CalibrationEventPage'));
const OotListPage = lazyPage(() => import('@/features/calibration/OotPage').then((m) => ({ default: m.OotListPage })));
const OotDetailPage = lazyPage(() => import('@/features/calibration/OotPage').then((m) => ({ default: m.OotDetailPage })));
const InUseChecksPage = lazyPage(() => import('@/features/calibration/InUseChecksPage'));
const ReferenceStandardsPage = lazyPage(() => import('@/features/calibration/ReferenceStandardsPage'));
const MsaStudiesPage = lazyPage(() => import('@/features/calibration/MsaStudiesPage'));
const ProvidersPage = lazyPage(() => import('@/features/calibration/ProvidersPage'));
const InstrumentVerifyPage = lazyPage(() => import('@/features/calibration/InstrumentVerifyPage'));
const IndustryPacksPage = lazyPage(() => import('@/features/calibration/IndustryPacksPage'));
const CalibrationPolicyPage = lazyPage(() => import('@/features/calibration/CalibrationPolicyPage'));
const EquipmentCategoriesPage = lazyPage(() => import('@/features/calibration/EquipmentCategoriesPage'));
const AuditReportPage = lazyPage(() => import('@/features/audit/AuditReportPage'));
const CapaListPage = lazyPage(() => import('@/features/audit/CapaListPage'));
const CapaDetailPage = lazyPage(() => import('@/features/audit/CapaDetailPage'));
const AuditMasterPage = lazyPage(() => import('@/features/audit/AuditMasterPage'));
const AuditMasterFormPage = lazyPage(() => import('@/features/audit/AuditMasterFormPage'));
const FocusAreaPage = lazyPage(() => import('@/features/audit/FocusAreaPage'));
const AuditTypePage = lazyPage(() => import('@/features/audit/AuditTypePage'));
const IsoStandardsPage = lazyPage(() => import('@/features/audit/IsoStandardsPage'));
// Risk Management
const RiskDashboardPage = lazyPage(() => import('@/features/risk/RiskDashboardPage'));
const RiskAssessmentListPage = lazyPage(() => import('@/features/risk/RiskAssessmentListPage'));
const RiskAssessmentDetailPage = lazyPage(() => import('@/features/risk/RiskAssessmentDetailPage'));
const RiskRegisterListPage = lazyPage(() => import('@/features/risk/RiskRegisterListPage'));
const RiskListPage = lazyPage(() => import('@/features/risk/RiskListPage'));
const RiskDetailPage = lazyPage(() => import('@/features/risk/RiskDetailPage'));
const RiskControlListPage = lazyPage(() => import('@/features/risk/RiskControlListPage'));
const RiskReviewListPage = lazyPage(() => import('@/features/risk/RiskReviewListPage'));
const RiskFrameworkPage = lazyPage(() => import('@/features/risk/RiskFrameworkPage'));
const RiskCategoryPage = lazyPage(() => import('@/features/risk/RiskCategoryPage'));
const RiskLibraryPage = lazyPage(() => import('@/features/risk/RiskLibraryPage'));
// Supplier qualification
const SupplierDashboard = lazyPage(() => import('@/features/supplier-quality/SupplierDashboard'));
const SupplierQualityListPage = lazyPage(() => import('@/features/supplier-quality/SupplierListPage'));
const SupplierQualityDetailPage = lazyPage(() => import('@/features/supplier-quality/SupplierDetailPage'));
const SupplierAslPage = lazyPage(() => import('@/features/supplier-quality/AslPage'));
const SupplierScarListPage = lazyPage(() => import('@/features/supplier-quality/ScarListPage'));
const SupplierScarDetailPage = lazyPage(() => import('@/features/supplier-quality/ScarDetailPage'));
// Market complaints and product recall
const ComplaintDashboard = lazyPage(() => import('@/features/complaints/ComplaintDashboard'));
const ComplaintListPage = lazyPage(() => import('@/features/complaints/ComplaintListPage'));
const ComplaintDetailPage = lazyPage(() => import('@/features/complaints/ComplaintDetailPage'));
const RecallDashboard = lazyPage(() => import('@/features/recall/RecallDashboard'));
const RecallListPage = lazyPage(() => import('@/features/recall/RecallListPage'));
const RecallDetailPage = lazyPage(() => import('@/features/recall/RecallDetailPage'));
const RecallReportPage = lazyPage(() => import('@/features/recall/RecallReportPage'));
// Regulatory inspection management
const InspectionDashboard = lazyPage(() => import('@/features/inspections/InspectionDashboard'));
const InspectionListPage = lazyPage(() => import('@/features/inspections/InspectionListPage'));
const InspectionDetailPage = lazyPage(() => import('@/features/inspections/InspectionDetailPage'));
const InspectionCommitmentsPage = lazyPage(() => import('@/features/inspections/CommitmentTrackerPage'));
const InspectionSummaryPage = lazyPage(() => import('@/features/inspections/InspectionSummaryPage'));
// System
const SettingsPage = lazyPage(() => import('@/pages/SettingsPage'));
const AppearancePage = lazyPage(() => import('@/pages/AppearancePage'));
const IntegrationsPage = lazyPage(() => import('@/pages/IntegrationsPage'));
const WebhooksPage = lazyPage(() => import('@/features/integrations/WebhooksPage'));
const SsoCallbackPage = lazyPage(() => import('@/pages/SsoCallbackPage'));
// Theme bridge — applies appearance store to the live document

export default function App() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  useIdleLogout();
  const refreshUser = useAuthStore((s) => s.refreshUser);
  // On every full page load, reconcile the cached permissions with the server
  // (GET /auth/me). Without this a browser refresh only rehydrates the persisted
  // permissions from the last login, so access granted/revoked in Access Control
  // wouldn't show until a full re-login. refreshUser no-ops when unauthenticated.
  useEffect(() => {
    if (isAuthenticated) void refreshUser();
  }, [isAuthenticated, refreshUser]);

  return (
    <AppearanceProvider>
    <Routes>
      {/* Public */}
      <Route path="/" element={<LoginPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/login/sso" element={<SsoCallbackPage />} />
      {/* Public CoA QR verification — no auth */}
      <Route path="/verify/coa/:token" element={<CoaVerifyPage />} />
      {/* Public LMS certificate QR verification — no auth */}
      <Route path="/verify/certificate/:token" element={<CertificateVerifyPage />} />
      {/* Public calibration-label QR verification — no auth */}
      <Route path="/verify/instrument/:token" element={<InstrumentVerifyPage />} />

      {/* Protected */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/workflows" element={<PageContainer><WorkflowsPage /></PageContainer>} />
          <Route path="/workflows/:id" element={<WorkflowDetailPage />} />
          <Route path="/workflows/:id/builder" element={<WorkflowBuilderPage />} />
          <Route path="/admin/workflow-lookups" element={<WorkflowLookupsPage />} />
          <Route path="/admin/business-calendars" element={<BusinessCalendarsPage />} />
          <Route path="/admin/audit-trail" element={<AuditTrailPage />} />
          <Route path="/my-work" element={<MyWorkPage />} />
          <Route path="/tickets" element={<TicketsPage />} />
          <Route path="/tickets/:id" element={<TicketDetailPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/out-of-office" element={<OutOfOfficePage />} />
          <Route path="/modules/:typeId" element={<ModulePage />} />

          {/* Dynamic Forms */}
          <Route path="/forms" element={<Navigate to="/settings?section=forms" replace />} />
          <Route path="/forms/new" element={<FormEditorPage />} />
          <Route path="/forms/field-types" element={<FieldTypesPage />} />
          <Route path="/forms/:id/builder" element={<FormEditorPage />} />
          <Route path="/forms/:id/fill" element={<FormFillPage />} />

          {/* DMS — controlled documents (online editor) */}
          <Route path="/dms" element={<DocumentListPage />} />
          <Route path="/dms/new" element={<DocumentEditorPage />} />
          <Route path="/dms/:id" element={<DocumentDetailPage />} />
          <Route path="/dms/:id/edit" element={<DocumentEditorPage />} />

          {/* Training & Competency */}
          <Route path="/training" element={<TrainingListPage />} />
          <Route path="/training/:id" element={<TrainingDetailPage />} />

          {/* LMS — Learning Management System. List/overview pages share the
              LmsModuleLayout tab bar; player/builder/certificate pages stay
              full-page (drill-downs, like LIMS SampleDetailPage). */}
          <Route path="/lms" element={<LmsIndexRedirect />} />
          <Route element={<LmsModuleLayout />}>
            <Route path="/lms/overview" element={<LmsDashboardPage />} />
            <Route path="/lms/my" element={<MyLearningPage />} />
            <Route path="/lms/catalog" element={<CatalogPage />} />
            <Route path="/lms/assignments" element={<TrainingSectionRedirect name="assignments" />} />
            <Route path="/lms/admin/assignments/new" element={<AssignmentsPage />} />
            <Route element={<TrainingSection name="assignments" />}>
              <Route path="/lms/admin/assignments" element={<TmAssignmentRegisterPage />} />
              <Route path="/lms/admin/grading" element={<GradingPage />} />
            </Route>
            <Route path="/lms/admin/reports" element={<ReportsPage />} />
            {/* Configuration — set-up-once authoring, nested sub-layout inside
                the LMS module (its own left sub-sidebar, not a separate entry). */}
            <Route element={<LmsConfigLayout />}>
              <Route path="/lms/admin/courses" element={<CourseListPage />} />
              <Route path="/lms/admin/curricula" element={<CurriculaPage />} />
              <Route path="/lms/admin/matrix" element={<TrainingMatrixPage />} />
              <Route path="/lms/admin/bank" element={<TmBankPage />} />
            </Route>
            <Route path="/lms/classroom" element={<TrainingSectionRedirect name="classroom" />} />
            <Route element={<TrainingSection name="classroom" />}>
              <Route path="/lms/classroom/sessions" element={<TmSessionsPage />} />
              <Route path="/lms/classroom/trainers" element={<TmTrainersPage />} />
              <Route path="/lms/classroom/external" element={<TmExternalPage />} />
            </Route>
            <Route path="/lms/people" element={<TrainingSectionRedirect name="people" />} />
            <Route element={<TrainingSection name="people" />}>
              <Route path="/lms/people/team" element={<TmTeamPage />} />
              <Route path="/lms/people/jobs" element={<TmJobsPage />} />
              <Route path="/lms/people/inductions" element={<TmInductionsPage />} />
            </Route>
            <Route path="/lms/planning" element={<TrainingSectionRedirect name="planning" />} />
            <Route element={<TrainingSection name="planning" />}>
              <Route path="/lms/planning/requests" element={<TmNeedsPage />} />
              <Route path="/lms/planning/plans" element={<TmPlansPage />} />
              <Route path="/lms/planning/effectiveness" element={<TmEffectivenessPage />} />
              <Route path="/lms/planning/rules" element={<TmRulesPage />} />
            </Route>
            {/* On-the-job training (task qualification): one LMS tab with its own row of sections. */}
            <Route path="/lms/ojt" element={<OjtIndexRedirect />} />
            <Route element={<OjtLayout />}>
              <Route path="/lms/ojt/my" element={<OjtMyQualificationsPage />} />
              <Route path="/lms/ojt/queue" element={<OjtTrainerQueuePage />} />
              <Route path="/lms/ojt/tasks" element={<OjtTaskCataloguePage />} />
              <Route path="/lms/ojt/matrix" element={<OjtMatrixPage />} />
              <Route path="/lms/ojt/board" element={<OjtBoardPage />} />
            </Route>
          </Route>
          <Route path="/lms/ojt/qualifications/:id" element={<OjtQualificationPage />} />
          <Route path="/lms/classroom/sessions/new" element={<TmSessionFormPage />} />
          <Route path="/lms/classroom/sessions/:id" element={<TmSessionPage />} />
          <Route path="/lms/classroom/sessions/:id/edit" element={<TmSessionFormPage />} />
          <Route path="/lms/people/:id/file" element={<TmTrainingFilePage />} />
          <Route path="/lms/people/jobs/new" element={<TmJobFormPage />} />
          <Route path="/lms/people/jobs/:id" element={<TmJobPage />} />
          <Route path="/lms/people/jobs/:id/edit" element={<TmJobFormPage />} />
          <Route path="/lms/people/induction-templates/new" element={<TmTemplatePage />} />
          <Route path="/lms/people/induction-templates/:id" element={<TmTemplatePage />} />
          <Route path="/lms/people/inductions/:id" element={<TmInductionPage />} />
          <Route path="/lms/planning/requests/new" element={<TmNeedFormPage />} />
          <Route path="/lms/planning/plans/:id" element={<TmPlanPage />} />
          <Route path="/lms/learn/:id" element={<CoursePlayerPage />} />
          <Route path="/lms/learn/:id/exam" element={<ExamPlayerPage />} />
          <Route path="/lms/admin/courses/:id" element={<CourseBuilderPage />} />
          <Route path="/lms/admin/courses/:id/exam" element={<ExamBuilderPage />} />
          <Route path="/lms/certificate/:id" element={<CertificatePage />} />

          {/* LIMS — operational (day-to-day). List/overview pages share the
              LimsModuleLayout tab bar; detail/editor pages stay full-page. */}
          {/* ── Calibration & Measuring Equipment — independent module ──
              Own tables, own RBAC keys; LIMS is an optional soft link only. */}
          <Route path="/calibration" element={<Navigate to="/calibration/dashboard" replace />} />
          <Route element={<CalibrationModuleLayout />}>
            <Route path="/calibration/dashboard" element={<CalibrationDashboardPage />} />
            <Route path="/calibration/instruments" element={<InstrumentListPage />} />
            <Route path="/calibration/schedule" element={<CalibrationSchedulePage />} />
            <Route path="/calibration/events" element={<CalibrationEventsPage />} />
            <Route path="/calibration/oot" element={<OotListPage />} />
            <Route path="/calibration/checks" element={<InUseChecksPage />} />
          </Route>

          {/* Set-up-once master data lives in its own shell, mirroring
              "LIMS Configuration" (LimsConfigLayout). */}
          <Route path="/calibration/config" element={<Navigate to="/calibration/config/packs" replace />} />
          <Route element={<CalibrationConfigLayout />}>
            <Route path="/calibration/config/packs" element={<IndustryPacksPage />} />
            <Route path="/calibration/config/policy" element={<CalibrationPolicyPage />} />
            <Route path="/calibration/config/categories" element={<EquipmentCategoriesPage />} />
            <Route path="/calibration/config/standards" element={<ReferenceStandardsPage />} />
            <Route path="/calibration/config/providers" element={<ProvidersPage />} />
            <Route path="/calibration/config/msa" element={<MsaStudiesPage />} />
          </Route>
          {/* Old flat paths keep working. */}
          <Route path="/calibration/settings" element={<Navigate to="/calibration/config/policy" replace />} />
          <Route path="/calibration/providers" element={<Navigate to="/calibration/config/providers" replace />} />
          <Route path="/calibration/standards" element={<Navigate to="/calibration/config/standards" replace />} />
          <Route path="/calibration/msa" element={<Navigate to="/calibration/config/msa" replace />} />
          {/* Detail pages stay full-page, matching the LIMS pattern. */}
          <Route path="/calibration/instruments/:id" element={<InstrumentDetailPage />} />
          <Route path="/calibration/events/:id" element={<CalibrationEventPage />} />
          <Route path="/calibration/oot/:id" element={<OotDetailPage />} />

          <Route path="/lims" element={<Navigate to="/lims/dashboard" replace />} />
          <Route element={<LimsModuleLayout />}>
            <Route path="/lims/dashboard" element={<LimsDashboardPage />} />
            <Route path="/lims/samples" element={<SampleListPage />} />
            <Route path="/lims/batches" element={<BatchesPage />} />
            <Route path="/lims/release" element={<BatchReleasePage />} />
            <Route path="/lims/retained" element={<RetainedSamplesPage />} />
            <Route path="/lims/worklists" element={<WorklistsPage />} />
            <Route path="/lims/import-results" element={<ImportResultsPage />} />
            <Route path="/lims/qc" element={<QcMaterialsPage />} />
            <Route path="/lims/stability" element={<StabilityListPage />} />
            <Route path="/lims/oos" element={<OosListPage />} />
            <Route path="/lims/coa" element={<CoaListPage />} />
            <Route path="/lims/data-review" element={<DataReviewPage />} />
            <Route path="/lims/monitoring" element={<MonitoringPage />} />
            <Route path="/lims/reports" element={<LimsReportsPage />} />
            {/* Lab Resources — its own sub-navigation inside the LIMS tab bar */}
            <Route path="/lims/resources" element={<LabResourcesLayout />}>
              <Route index element={<ResourcesOverviewPage />} />
              <Route path="reagents" element={<ReagentsPage />} />
              <Route path="reference-standards" element={<LabReferenceStandardsPage />} />
              <Route path="working-standards" element={<WorkingStandardsPage />} />
              <Route path="solutions" element={<SolutionsPage />} />
              <Route path="recipes" element={<RecipesPage />} />
              <Route path="columns" element={<ColumnsPage />} />
              <Route path="columns/:id" element={<ColumnDetailPage />} />
              <Route path="authorisations" element={<AuthorisationsPage />} />
            </Route>
          </Route>
          <Route element={<LimsRouteGuard permission="sample.create" />}>
            <Route path="/lims/samples/new" element={<SampleRegisterPage />} />
          </Route>
          <Route element={<LimsRouteGuard permission="sample.read" />}>
            <Route path="/lims/samples/:id" element={<SampleDetailPage />} />
          </Route>
          <Route element={<LimsRouteGuard permission="result.read" />}>
            <Route path="/lims/samples/:id/record" element={<AnalyticalRecordPage />} />
          </Route>

          {/* LIMS Configuration — all set-up-once master data under one grouped area */}
          <Route path="/lims/config" element={<Navigate to="/lims/labs" replace />} />
          <Route element={<LimsConfigLayout />}>
            <Route path="/lims/labs" element={<LabRegistryPage />} />
            <Route path="/lims/equipment" element={<EquipmentListPage />} />
            <Route path="/lims/storage" element={<StorageLocationsPage />} />
            <Route path="/lims/certifications" element={<CertificationsPage />} />
            <Route path="/lims/products" element={<ProductsPage />} />
            <Route path="/lims/analytes" element={<AnalytesPage />} />
            <Route path="/lims/units" element={<UnitsPage />} />
            <Route path="/lims/sampling-points" element={<SamplingPointsPage />} />
            <Route path="/lims/customers" element={<CustomersPage />} />
            <Route path="/lims/suppliers" element={<SuppliersPage />} />
            <Route path="/lims/methods" element={<MethodsPage />} />
            <Route path="/lims/formulas" element={<FormulasPage />} />
            <Route path="/lims/tests" element={<TestDefinitionsPage />} />
            <Route path="/lims/panels" element={<TestPanelsPage />} />
            <Route path="/lims/specifications" element={<SpecListPage />} />
            <Route path="/lims/spec-versions" element={<SpecVersionsPage />} />
          </Route>
          {/* Config detail/editor pages (full-page, outside the config nav) */}
          <Route path="/lims/equipment/:id" element={<EquipmentDetailPage />} />
          <Route path="/lims/specifications/new" element={<SpecDetailPage />} />
          <Route path="/lims/specifications/:id" element={<SpecDetailPage />} />

          {/* LIMS operational detail pages (full-page, no tab bar) */}
          <Route element={<LimsRouteGuard permission="oos.read" />}><Route path="/lims/oos/:id" element={<OosDetailPage />} /></Route>
          <Route element={<LimsRouteGuard permission="qc.read" />}><Route path="/lims/qc/:id" element={<QcChartPage />} /></Route>
          <Route element={<LimsRouteGuard permission="stability.read" />}><Route path="/lims/stability/:id" element={<StabilityDetailPage />} /></Route>
          <Route element={<LimsRouteGuard permission="coa.read" />}><Route path="/lims/coa/:id" element={<CoaDetailPage />} /></Route>

          {/* Audit module — Register → Approval → Program → Non-Conformance */}
          <Route path="/audit" element={<Navigate to="/audit/dashboard" replace />} />
          <Route element={<AuditModuleLayout />}>
            <Route path="/audit/dashboard" element={<AuditDashboardPage />} />
            <Route path="/audit/workspace" element={<AuditWorkspacePage />} />
            {/* Schedule now lives as a section on the Audit Program page. */}
            <Route path="/audit/schedule" element={<Navigate to="/audit/program" replace />} />
            <Route path="/audit/register" element={<AuditRegisterListPage />} />
            <Route path="/audit/program" element={<AuditProgramListPage />} />
            <Route path="/audit/non-conformance" element={<NonConformanceTrackPage />} />
            <Route path="/audit/capa" element={<CapaListPage />} />
          </Route>
          <Route path="/audit/capa/:id" element={<CapaDetailPage />} />
          <Route path="/audit/register/new" element={<AuditRegisterFormPage />} />
          <Route path="/audit/register/:id/edit" element={<AuditRegisterFormPage />} />
          <Route path="/audit/register/:id" element={<AuditRegisterDetailPage />} />
          <Route path="/audit/register/:id/report" element={<AuditReportPage />} />
          <Route path="/audit/program/:id" element={<AuditProgramExecutionPage />} />
          <Route path="/audit/master/new" element={<AuditMasterFormPage />} />
          <Route path="/audit/master/:id/edit" element={<AuditMasterFormPage />} />
          <Route element={<AuditConfigLayout />}>
            <Route path="/audit/master" element={<AuditMasterPage />} />
            <Route path="/audit/focus-areas" element={<FocusAreaPage />} />
            <Route path="/audit/audit-types" element={<AuditTypePage />} />
            <Route path="/audit/iso-standards" element={<IsoStandardsPage />} />
          </Route>

          {/* Risk Management — Overview → Assessments → Registers → Risks → Controls → Reviews.
              Shares the RiskModuleLayout tab bar; detail pages stay full-page. */}
          <Route path="/risk" element={<Navigate to="/risk/dashboard" replace />} />
          <Route element={<RiskModuleLayout />}>
            <Route path="/risk/dashboard" element={<RiskDashboardPage />} />
            <Route path="/risk/assessments" element={<RiskAssessmentListPage />} />
            <Route path="/risk/registers" element={<RiskRegisterListPage />} />
            <Route path="/risk/risks" element={<RiskListPage />} />
            <Route path="/risk/controls" element={<RiskControlListPage />} />
            <Route path="/risk/reviews" element={<RiskReviewListPage />} />
          </Route>
          {/* Risk detail pages (full-page, no tab bar) */}
          <Route path="/risk/risks/:id" element={<RiskDetailPage />} />
          <Route path="/risk/assessments/:id" element={<RiskAssessmentDetailPage />} />
          {/* Risk Configuration — frameworks / categories / libraries */}
          <Route path="/risk/config" element={<Navigate to="/risk/config/frameworks" replace />} />
          <Route element={<RiskConfigLayout />}>
            <Route path="/risk/config/frameworks" element={<RiskFrameworkPage />} />
            <Route path="/risk/config/categories" element={<RiskCategoryPage />} />
            <Route path="/risk/config/library" element={<RiskLibraryPage />} />
          </Route>

          {/* Supplier qualification: overview, suppliers, approved supplier list, corrective actions.
              Record pages keep the module header so the way back stays in view. */}
          <Route path="/supplier-quality" element={<Navigate to="/supplier-quality/dashboard" replace />} />
          <Route element={<SupplierModuleLayout />}>
            <Route path="/supplier-quality/dashboard" element={<SupplierDashboard />} />
            <Route path="/supplier-quality/suppliers" element={<SupplierQualityListPage />} />
            <Route path="/supplier-quality/suppliers/:id" element={<SupplierQualityDetailPage />} />
            <Route path="/supplier-quality/asl" element={<SupplierAslPage />} />
            <Route path="/supplier-quality/scars" element={<SupplierScarListPage />} />
            <Route path="/supplier-quality/scars/:id" element={<SupplierScarDetailPage />} />
          </Route>

          {/* Market complaints: overview and register under a tab bar; the record on its own page. */}
          <Route path="/complaints" element={<Navigate to="/complaints/dashboard" replace />} />
          <Route element={<ComplaintsLayout />}>
            <Route path="/complaints/dashboard" element={<ComplaintDashboard />} />
            <Route path="/complaints/list" element={<ComplaintListPage />} />
          </Route>
          <Route path="/complaints/:id" element={<ComplaintDetailPage />} />

          {/* Product recall and mock recall: the same shape, plus the printable report. */}
          <Route path="/recalls" element={<Navigate to="/recalls/dashboard" replace />} />
          <Route element={<RecallLayout />}>
            <Route path="/recalls/dashboard" element={<RecallDashboard />} />
            <Route path="/recalls/list" element={<RecallListPage />} />
          </Route>
          <Route path="/recalls/:id" element={<RecallDetailPage />} />
          <Route path="/recalls/:id/report" element={<RecallReportPage />} />

          {/* Inspection management: overview, register and commitment tracker under a tab bar. */}
          <Route path="/inspections" element={<Navigate to="/inspections/dashboard" replace />} />
          <Route element={<InspectionsLayout />}>
            <Route path="/inspections/dashboard" element={<InspectionDashboard />} />
            <Route path="/inspections/list" element={<InspectionListPage />} />
            <Route path="/inspections/commitments" element={<InspectionCommitmentsPage />} />
          </Route>
          <Route path="/inspections/:id" element={<InspectionDetailPage />} />
          <Route path="/inspections/:id/summary" element={<InspectionSummaryPage />} />

          {/* System */}
          <Route path="/appearance" element={<AppearancePage />} />
          <Route path="/settings"   element={<SettingsPage />} />
          <Route path="/integrations" element={<IntegrationsPage />} />
          <Route path="/integrations/webhooks" element={<WebhooksPage />} />

          {/* Catch-all → dashboard */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Route>
    </Routes>
    </AppearanceProvider>
  );
}

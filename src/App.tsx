import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastViewport } from './components/common/Ui';
import { LandingPage } from './pages/LandingPage';
import {
  AboutPage,
  ContactPage,
  FeaturesPage,
  HowItWorksPage,
  SecurityPage,
} from './pages/MarketingSubPages';
import { AcceptInvitePage, AuthPage } from './pages/AuthPages';
import { DashboardPage } from './pages/DashboardPage';
import { CreateJobPage, JobDetailPage, JobsListPage } from './pages/JobsPages';
import { UploadResumesPage } from './pages/UploadResumesPage';
import { ScreeningResultsPage, ScreeningRunsListPage } from './pages/ScreeningResultsPage';
import { CandidateProfilePage } from './pages/CandidateProfilePage';
import { PipelinePage, TalentPoolPage } from './pages/PipelineAndPoolPages';
import { JobGeneratorPage } from './pages/JobGeneratorPage';
import { AnalyticsPage, ReportsPage } from './pages/AnalyticsReportsPages';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { PublicJobDetailPage, PublicJobsListPage } from './pages/PublicJobsPages';
import { CompanyLoginPage, CompanyRegisterPage } from './pages/CompanyAuthPages';
import { ApplicantLoginPage, ApplicantRegisterPage } from './pages/ApplicantAuthPages';
import { ApplicantPortalPage } from './pages/ApplicantPortalPage';
import { AssessmentExamPage, AssessmentStartPage } from './pages/AssessmentExamPage';
import { PracticalChallengePage } from './pages/PracticalChallengePage';
import {
  CompanyApplicationsPage,
  CompanyAssessmentsPage,
  CompanyDashboardPage,
  QuestionBankPage,
} from './pages/CompanyPortalPages';
import { CodeIntelligencePage } from './pages/CodeIntelligencePage';
import { CodeUnderstandingPage } from './pages/CodeUnderstandingPage';
import { RecruitmentAuditorPage } from './pages/RecruitmentAuditorPage';
import { TalentIntelligencePage } from './pages/TalentIntelligencePage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, activePortal } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center text-sm text-[#64748B]">
        Loading EasyHiring workspace...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/company/login" replace />;
  }
  if (user.primaryRole === 'APPLICANT' || activePortal === 'applicant') {
    return <Navigate to="/applicant/dashboard" replace />;
  }
  return <>{children}</>;
}

function ApplicantProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center text-sm text-[#64748B]">
        Loading applicant portal...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/applicant/login" replace />;
  }
  return <>{children}</>;
}

function AppRoutes() {
  const { toasts, dismissToast } = useAuth();
  return (
    <>
      <Routes>
        {/* Public Marketing & Opportunity Directory */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/jobs" element={<PublicJobsListPage />} />
        <Route path="/jobs/:jobId" element={<PublicJobDetailPage />} />
        <Route path="/features" element={<FeaturesPage />} />
        <Route path="/how-it-works" element={<HowItWorksPage />} />
        <Route path="/security" element={<SecurityPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/contact" element={<ContactPage />} />

        {/* Legacy Recruiter Auth & Invite */}
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/signup" element={<AuthPage mode="signup" />} />
        <Route path="/accept-invite" element={<AcceptInvitePage />} />

        {/* Independent Company Portal Auth */}
        <Route path="/company/login" element={<CompanyLoginPage />} />
        <Route path="/company/register" element={<CompanyRegisterPage />} />

        {/* Independent Applicant Portal Auth */}
        <Route path="/applicant/login" element={<ApplicantLoginPage />} />
        <Route path="/applicant/register" element={<ApplicantRegisterPage />} />

        {/* Authenticated Applicant Portal */}
        <Route path="/applicant" element={<Navigate to="/applicant/dashboard" replace />} />
        <Route
          path="/applicant/dashboard"
          element={
            <ApplicantProtectedRoute>
              <ApplicantPortalPage />
            </ApplicantProtectedRoute>
          }
        />
        <Route
          path="/applicant/profile"
          element={
            <ApplicantProtectedRoute>
              <ApplicantPortalPage defaultTab="portfolio" />
            </ApplicantProtectedRoute>
          }
        />
        <Route
          path="/applicant/assessments/start/:templateId"
          element={
            <ApplicantProtectedRoute>
              <AssessmentStartPage />
            </ApplicantProtectedRoute>
          }
        />
        <Route
          path="/applicant/assessments/session/:sessionId"
          element={
            <ApplicantProtectedRoute>
              <AssessmentExamPage />
            </ApplicantProtectedRoute>
          }
        />
        <Route
          path="/applicant/challenges/:submissionId"
          element={
            <ApplicantProtectedRoute>
              <PracticalChallengePage />
            </ApplicantProtectedRoute>
          }
        />
        <Route
          path="/applicant/code-understanding"
          element={
            <ApplicantProtectedRoute>
              <CodeUnderstandingPage mode="applicant" />
            </ApplicantProtectedRoute>
          }
        />

        {/* Authenticated Company Portal Extensions */}
        <Route path="/company" element={<Navigate to="/company/dashboard" replace />} />
        <Route
          path="/company/dashboard"
          element={
            <ProtectedRoute>
              <CompanyDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/company/applications"
          element={
            <ProtectedRoute>
              <CompanyApplicationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/company/assessments"
          element={
            <ProtectedRoute>
              <CompanyAssessmentsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/company/question-bank"
          element={
            <ProtectedRoute>
              <QuestionBankPage />
            </ProtectedRoute>
          }
        />

        {/* Existing Authenticated EasyHiring Recruiter Application */}
        <Route path="/app" element={<Navigate to="/app/dashboard" replace />} />
        <Route path="/app/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
        <Route path="/app/jobs" element={<ProtectedRoute><JobsListPage /></ProtectedRoute>} />
        <Route path="/app/jobs/new" element={<ProtectedRoute><CreateJobPage /></ProtectedRoute>} />
        <Route path="/app/jobs/:jobId" element={<ProtectedRoute><JobDetailPage /></ProtectedRoute>} />
        <Route path="/app/jobs/:jobId/upload" element={<ProtectedRoute><UploadResumesPage /></ProtectedRoute>} />
        <Route path="/app/jobs/:jobId/screening" element={<ProtectedRoute><ScreeningResultsPage /></ProtectedRoute>} />
        <Route path="/app/screening" element={<ProtectedRoute><ScreeningRunsListPage /></ProtectedRoute>} />
        <Route path="/app/candidates/:id" element={<ProtectedRoute><CandidateProfilePage /></ProtectedRoute>} />
        <Route path="/app/pipeline" element={<ProtectedRoute><PipelinePage /></ProtectedRoute>} />
        <Route path="/app/talent-pool" element={<ProtectedRoute><TalentPoolPage /></ProtectedRoute>} />
        <Route path="/app/job-generator" element={<ProtectedRoute><JobGeneratorPage /></ProtectedRoute>} />
        <Route path="/app/analytics" element={<ProtectedRoute><AnalyticsPage /></ProtectedRoute>} />
        <Route path="/app/reports" element={<ProtectedRoute><ReportsPage /></ProtectedRoute>} />
        <Route path="/app/code-intelligence" element={<ProtectedRoute><CodeIntelligencePage /></ProtectedRoute>} />
        <Route path="/app/code-understanding" element={<ProtectedRoute><CodeUnderstandingPage mode="recruiter" /></ProtectedRoute>} />
        <Route path="/app/recruitment-auditor" element={<ProtectedRoute><RecruitmentAuditorPage /></ProtectedRoute>} />
        <Route path="/app/talent-intelligence" element={<ProtectedRoute><TalentIntelligencePage /></ProtectedRoute>} />
        <Route path="/app/settings" element={<ProtectedRoute><AdminSettingsPage /></ProtectedRoute>} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

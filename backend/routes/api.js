const express = require("express");
const router = express.Router();
const mainController = require("../controllers/mainController");
const authController = require("../controllers/authController");
const adAuthController = require("../controllers/adAuthController");
const inviteController = require("../controllers/inviteController");
const organizationController = require("../controllers/organizationController");
const governanceController = require("../controllers/governanceController");
const auditLogController = require("../controllers/auditLogController");
const caseController = require("../controllers/caseController");
const caseAdmissionController = require("../controllers/caseAdmissionController");
const caseTaskController = require("../controllers/caseTaskController");
const formDefinitionController = require("../controllers/formDefinitionController");
const rubricController = require("../controllers/rubricController");
const businessCalendarController = require("../controllers/businessCalendarController");
const notificationController = require("../controllers/notificationController");
const mosaicAdminController = require("../controllers/mosaicAdminController");
const toolHealthController = require("../controllers/toolHealthController");
const caseAttachmentController = require("../controllers/caseAttachmentController");
const bulkImportController = require("../controllers/bulkImportController");
const caseAttachmentUpload = require("../middleware/caseAttachmentUpload");
const xlsxUpload = require("../middleware/xlsxUpload");
const upload = require("../middleware/upload");
const {
  verifyToken,
  verifyRole,
  injectOrgContext,
  requireAuditAccess,
  optionalToken,
} = require("../middleware/auth");
const {
  authBruteForceLimiters,
  analyzeRateLimiter,
} = require("../middleware/rateLimit");
const { requireEmailPasswordAuth } = require("../middleware/emailPasswordAuth");
function requireAnalyticsModeAccess(req, res, next) {
  const mode =
    typeof req.query.mode === "string" ? req.query.mode.trim() : "requests";
  const { hasAnyCapability } = require("../utils/access");

  const canRequests =
    req.user?.isAdmin ||
    req.user?.isSuperAdmin ||
    hasAnyCapability(
      req.user,
      ["cases.submit", "projects.submit", "cases.view.own"],
      null,
      req.user.roleCatalog || {},
    );

  const canQueue =
    req.user?.isAdmin ||
    req.user?.isSuperAdmin ||
    hasAnyCapability(
      req.user,
      [
        "cases.task.solution_clearance",
        "cases.task.gate1.regulatory",
        "cases.task.gate1.risk",
        "cases.task.gate1.strategy",
        "cases.task.bpo",
        "cases.task.effort",
        "cases.task.financial",
        "cases.task.value",
        "cases.task.effort_validation",
        "cases.view",
        "dashboard.review",
        "cases.decide",
      ],
      null,
      req.user.roleCatalog || {},
    );

  const canPortfolio =
    req.user?.isAdmin ||
    req.user?.isSuperAdmin ||
    hasAnyCapability(
      req.user,
      ["cases.decide", "dashboard.review"],
      null,
      req.user.roleCatalog || {},
    );

  if (mode === "requests" && canRequests) return next();
  if (mode === "queue" && canQueue) return next();
  if (mode === "portfolio" && canPortfolio) return next();

  return res
    .status(403)
    .json({ error: "Forbidden: analytics access denied for this mode" });
}

// --- Auth Routes ---
router.post("/auth/register", authBruteForceLimiters, requireEmailPasswordAuth, authController.register);
router.post("/auth/verify", authBruteForceLimiters, requireEmailPasswordAuth, authController.verifyOtp);
router.post("/auth/resend-otp", authBruteForceLimiters, requireEmailPasswordAuth, authController.resendOtp);
router.post("/auth/login", authBruteForceLimiters, requireEmailPasswordAuth, authController.login);
router.post("/auth/ad/login", authBruteForceLimiters, adAuthController.login);
router.get("/auth/session", verifyToken, authController.getSession);
router.post("/auth/refresh", verifyToken, authController.refreshSession);
router.get(
  "/health/tools",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  toolHealthController.getToolsHealth,
);
router.post("/auth/logout", optionalToken, authController.logout);
router.post(
  "/auth/forgot-password",
  authBruteForceLimiters,
  requireEmailPasswordAuth,
  authController.forgotPassword,
);
router.post(
  "/auth/reset-password",
  authBruteForceLimiters,
  requireEmailPasswordAuth,
  authController.resetPassword,
);
router.patch("/auth/me", verifyToken, authController.updateProfile);

// --- Organizations ---
router.get("/organizations", verifyToken, mainController.getOrganizations);
router.post(
  "/organizations",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mainController.createOrganization,
);
router.post(
  "/organizations/create-and-join",
  verifyToken,
  mainController.createAndJoin,
); // Onboarding (no org context)
router.get("/organizations/my", verifyToken, mainController.getMyOrganizations); // My memberships (no org context)
router.patch(
  "/organizations/current",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  organizationController.updateOrganization,
);
router.post(
  "/organizations/current/logo",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  (req, res, next) => {
    upload.single("logo")(req, res, (err) => {
      if (err)
        return res.status(400).json({ error: err.message || "Invalid file" });
      next();
    });
  },
  organizationController.uploadLogo,
);
router.delete(
  "/organizations/current/logo",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  organizationController.removeLogo,
);

// --- Invites ---
router.get("/invites/pending", verifyToken, inviteController.getPendingInvites); // My pending invites (no org context)
router.post("/invites/:id/accept", verifyToken, inviteController.acceptInvite);
router.post(
  "/invites/:id/decline",
  verifyToken,
  inviteController.declineInvite,
);
router.post(
  "/invites",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  inviteController.sendInvite,
);
router.get(
  "/invites/sent",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  inviteController.getSentInvites,
);
router.delete(
  "/invites/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  inviteController.revokeInvite,
);

// --- Departments ---
// Departments are org-scoped; require org context to avoid leaking departments across tenants.
router.get(
  "/departments",
  verifyToken,
  injectOrgContext,
  mainController.getDepartments,
);
router.post(
  "/departments",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mainController.createDepartment,
);
router.delete(
  "/departments/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mainController.deleteDepartment,
);

// --- Protected User Management (Admin Only) ---
router.get(
  "/users",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  authController.getAllUsers,
);
router.patch(
  "/users/role",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  authController.updateUserRole,
);

// --- Role Catalog / Workflow Policy ---
router.get(
  "/roles",
  verifyToken,
  injectOrgContext,
  governanceController.getRoles,
);
router.post(
  "/roles",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  governanceController.createRole,
);
router.patch(
  "/roles/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  governanceController.updateRole,
);
router.delete(
  "/roles/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  governanceController.deleteRole,
);
router.get(
  "/workflow-policy",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  governanceController.getWorkflowPolicy,
);
router.put(
  "/workflow-policy",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  governanceController.updateWorkflowPolicy,
);
router.post(
  "/workflow-policy/reset",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  governanceController.resetWorkflowPolicy,
);
router.get(
  "/scoring-policy",
  verifyToken,
  injectOrgContext,
  verifyRole(["scoring.manage"]),
  governanceController.getScoringPolicy,
);
router.put(
  "/scoring-policy",
  verifyToken,
  injectOrgContext,
  verifyRole(["scoring.manage"]),
  governanceController.updateScoringPolicy,
);

// --- Rules ---
router.post(
  "/rules",
  verifyToken,
  injectOrgContext,
  verifyRole(["rules.manage"]),
  mainController.createRule,
);
router.get("/rules", verifyToken, injectOrgContext, mainController.getRules);
router.post(
  "/rules/embedding/retry-all",
  verifyToken,
  injectOrgContext,
  verifyRole(["rules.manage"]),
  mainController.retryAllRuleEmbeddings,
);
router.patch(
  "/rules/system/bulk",
  verifyToken,
  injectOrgContext,
  verifyRole(["rules.manage.system"]),
  mainController.bulkUpdateSystemRules,
);
router.post(
  "/rules/:id/embedding/retry",
  verifyToken,
  injectOrgContext,
  verifyRole(["rules.manage"]),
  mainController.retryRuleEmbedding,
);
router.patch(
  "/rules/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["rules.manage"]),
  mainController.updateRule,
);

// --- Projects (v1 — kept during Mosaic v2 cutover) ---
router.post(
  "/projects/analyze-async",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.submit"]),
  analyzeRateLimiter,
  mainController.analyzeProjectAsync,
);
router.get(
  "/projects/analyze-jobs/:jobId",
  verifyToken,
  injectOrgContext,
  mainController.getAnalyzeJobStatus,
);
router.post(
  "/projects/analyze",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.submit"]),
  analyzeRateLimiter,
  mainController.analyzeProject,
);
router.post(
  "/projects/:id/resubmit-async",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.submit"]),
  analyzeRateLimiter,
  mainController.resubmitProjectAsync,
);
router.post(
  "/projects/:id/resubmit",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.submit"]),
  analyzeRateLimiter,
  mainController.resubmitProject,
);
router.get(
  "/projects",
  verifyToken,
  injectOrgContext,
  mainController.getProjects,
);
router.get(
  "/projects/:id",
  verifyToken,
  injectOrgContext,
  mainController.getProjectById,
);
router.patch(
  "/projects/:id/override",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.override"]),
  mainController.overrideProject,
);
router.delete(
  "/rules/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["rules.manage"]),
  mainController.deleteRule,
);
router.delete(
  "/projects/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mainController.deleteProject,
);

// --- Form definitions (Mosaic v2 dynamic intake) ---
router.get(
  "/form-definitions/active",
  verifyToken,
  injectOrgContext,
  formDefinitionController.getActive,
);
router.get(
  "/form-definitions",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  formDefinitionController.list,
);
router.get(
  "/form-definitions/:version",
  verifyToken,
  injectOrgContext,
  formDefinitionController.getByVersion,
);
router.post(
  "/form-definitions/publish",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  formDefinitionController.publish,
);

// --- Scoring rubrics (Mosaic v2) ---
router.get(
  "/rubrics/active",
  verifyToken,
  injectOrgContext,
  rubricController.getActive,
);
router.get(
  "/rubrics",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin", "scoring.manage"]),
  rubricController.list,
);
router.get(
  "/rubrics/:version",
  verifyToken,
  injectOrgContext,
  rubricController.getByVersion,
);
router.post(
  "/rubrics/publish",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin", "scoring.manage"]),
  rubricController.publish,
);

// --- Cases (Mosaic v2) ---
router.post(
  "/cases/drafts",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.submit", "cases.submit"]),
  caseController.saveDraft,
);
router.patch(
  "/cases/drafts/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.submit", "cases.submit"]),
  caseController.saveDraft,
);
router.delete(
  "/cases/drafts/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.submit", "cases.submit"]),
  caseController.deleteDraft,
);
router.post(
  "/cases",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.submit", "cases.submit"]),
  analyzeRateLimiter,
  caseController.submitCase,
);
router.get("/cases", verifyToken, injectOrgContext, caseController.listCases);
router.get(
  "/cases/mine/export.xlsx",
  verifyToken,
  injectOrgContext,
  caseController.exportMyRequests,
);
router.get(
  "/cases/analytics",
  verifyToken,
  injectOrgContext,
  requireAnalyticsModeAccess,
  caseController.getCaseAnalytics,
);
router.get(
  "/cases/analytics/export.csv",
  verifyToken,
  injectOrgContext,
  requireAnalyticsModeAccess,
  caseController.exportCaseAnalyticsCsv,
);
router.get(
  "/cases/analytics/export.xlsx",
  verifyToken,
  injectOrgContext,
  requireAnalyticsModeAccess,
  caseController.exportCaseAnalyticsWorkbook,
);
// Same export, plus the IDs of the cases on screen in the body. Mode, scope and filters stay in
// the query string, which the access check above reads, so the body can only narrow the file.
router.post(
  "/cases/analytics/export.xlsx",
  verifyToken,
  injectOrgContext,
  requireAnalyticsModeAccess,
  caseController.exportCaseAnalyticsWorkbook,
);
router.get(
  "/cases/all",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.view.all"]),
  caseController.listAllCases,
);
router.get(
  "/cases/all/export.xlsx",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.view.all"]),
  caseController.exportAllCases,
);

// --- Bulk import of legacy initiatives ---
function receiveImportFile(req, res, next) {
  xlsxUpload.single("file")(req, res, (err) => {
    if (err) {
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? "The file is larger than the 10 MB limit."
          : err.message || "Upload failed.";
      return res.status(400).json({ error: message });
    }
    return next();
  });
}
router.get(
  "/cases/import/template.xlsx",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.import"]),
  bulkImportController.downloadTemplate,
);
router.get(
  "/cases/import/batches",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.import"]),
  bulkImportController.listBatches,
);
router.post(
  "/cases/import/error-report.xlsx",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.import"]),
  bulkImportController.downloadErrorReport,
);
router.post(
  "/cases/import",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.import"]),
  receiveImportFile,
  bulkImportController.importCases,
);
router.delete(
  "/cases/import/batches/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.import"]),
  bulkImportController.deleteBatch,
);
router.delete(
  "/cases/import/cases/:id",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.import"]),
  bulkImportController.deleteImportedCase,
);
router.get(
  "/cases/portfolio",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.view", "cases.decide", "dashboard.review"]),
  caseController.listPortfolio,
);
router.get(
  "/cases/portfolio/export.xlsx",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.view", "cases.decide", "dashboard.review"]),
  caseAdmissionController.exportPortfolio,
);
router.post(
  "/cases/portfolio/export.xlsx",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.view", "cases.decide", "dashboard.review"]),
  caseAdmissionController.exportPortfolio,
);
router.post(
  "/cases/portfolio/reprioritize",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.portfolio.reprioritize"]),
  caseAdmissionController.reprioritize,
);
router.get(
  "/cases/admitted",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.admitted.view"]),
  caseAdmissionController.listAdmitted,
);
router.get(
  "/cases/admitted/export.xlsx",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.admitted.view"]),
  caseAdmissionController.exportAdmitted,
);
router.get(
  "/cases/work-queue",
  verifyToken,
  injectOrgContext,
  caseController.listWorkQueue,
);
router.get(
  "/cases/tasks/mine",
  verifyToken,
  injectOrgContext,
  caseController.listMyTasks,
);
router.post(
  "/cases/tasks/:taskId/complete",
  verifyToken,
  injectOrgContext,
  caseTaskController.completeTask,
);
router.post(
  "/cases/tasks/:taskId/send-back",
  verifyToken,
  injectOrgContext,
  caseTaskController.sendBackTask,
);
router.post(
  "/cases/tasks/:taskId/resolve-rework",
  verifyToken,
  injectOrgContext,
  caseTaskController.resolveRework,
);
router.get(
  "/cases/tasks/:taskId/eligible-assignees",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin", "cases.task.reassign"]),
  caseTaskController.listEligibleAssignees,
);
router.post(
  "/cases/tasks/:taskId/reassign",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin", "cases.task.reassign"]),
  caseTaskController.reassignTask,
);
router.post(
  "/cases/attachments/upload",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.submit", "cases.submit", "cases.view", "cases.decide"]),
  (req, res, next) => {
    caseAttachmentUpload.single("file")(req, res, (err) => {
      if (err)
        return res.status(400).json({ error: err.message || "Invalid file" });
      next();
    });
  },
  caseAttachmentController.uploadAttachment,
);
router.delete(
  "/cases/attachments/pending",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.submit", "cases.submit", "cases.view", "cases.decide"]),
  caseAttachmentController.discardPendingAttachment,
);
router.get(
  "/cases/attachments/preview-pending",
  verifyToken,
  injectOrgContext,
  caseAttachmentController.downloadPendingByKey,
);
router.post(
  "/cases/:id/attachments",
  verifyToken,
  injectOrgContext,
  (req, res, next) => {
    caseAttachmentUpload.single("file")(req, res, (err) => {
      if (err)
        return res.status(400).json({ error: err.message || "Invalid file" });
      next();
    });
  },
  caseAttachmentController.uploadAndAttachToCase,
);
router.get(
  "/cases/:id/attachments/:attachmentId",
  verifyToken,
  injectOrgContext,
  caseAttachmentController.downloadAttachment,
);
router.get(
  "/cases/:id/decision-record",
  verifyToken,
  injectOrgContext,
  caseController.getDecisionRecord,
);
router.post(
  "/cases/:id/reopen-effort",
  verifyToken,
  injectOrgContext,
  caseTaskController.reopenEffort,
);
router.post(
  "/cases/:id/suspend",
  verifyToken,
  injectOrgContext,
  caseController.suspendCase,
);
router.post(
  "/cases/:id/resume",
  verifyToken,
  injectOrgContext,
  caseController.resumeCase,
);
router.post(
  "/cases/:id/admit",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.admitted.admit"]),
  caseAdmissionController.admit,
);
router.post(
  "/cases/:id/deprioritize",
  verifyToken,
  injectOrgContext,
  verifyRole(["cases.admitted.deprioritize"]),
  caseAdmissionController.deprioritize,
);
router.get(
  "/cases/:id/timeline",
  verifyToken,
  injectOrgContext,
  caseController.getCaseTimeline,
);
router.get("/cases/:id", verifyToken, injectOrgContext, caseController.getCase);

// --- Business calendar (SLA) ---
router.get(
  "/business-calendar",
  verifyToken,
  injectOrgContext,
  businessCalendarController.getCalendar,
);
router.put(
  "/business-calendar",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  businessCalendarController.updateCalendar,
);

// --- Mosaic v2 admin config ---
router.get(
  "/reference-data",
  verifyToken,
  injectOrgContext,
  mosaicAdminController.getReferenceData,
);
router.put(
  "/reference-data",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mosaicAdminController.putReferenceData,
);
router.get(
  "/task-templates",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mosaicAdminController.getTaskTemplates,
);
router.post(
  "/task-templates/publish",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mosaicAdminController.publishTaskTemplatesHandler,
);
router.post(
  "/task-templates/preview",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mosaicAdminController.previewTaskRoutingHandler,
);
router.get(
  "/notification-templates",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mosaicAdminController.getNotificationTemplates,
);
router.put(
  "/notification-templates",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mosaicAdminController.putNotificationTemplates,
);
router.get(
  "/gate1-config",
  verifyToken,
  injectOrgContext,
  mosaicAdminController.getGate1Config,
);
router.put(
  "/gate1-config",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mosaicAdminController.putGate1Config,
);
router.get(
  "/retention-policy",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mosaicAdminController.getRetentionPolicy,
);
router.put(
  "/retention-policy",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mosaicAdminController.putRetentionPolicy,
);
router.post(
  "/retention-policy/run",
  verifyToken,
  injectOrgContext,
  verifyRole(["Admin"]),
  mosaicAdminController.runRetentionNow,
);

// --- In-app notifications (polled) ---
router.get(
  "/notifications",
  verifyToken,
  injectOrgContext,
  notificationController.listNotifications,
);
router.get(
  "/notifications/unread-count",
  verifyToken,
  injectOrgContext,
  notificationController.unreadCount,
);
router.post(
  "/notifications/read-all",
  verifyToken,
  injectOrgContext,
  notificationController.markAllRead,
);
router.post(
  "/notifications/:id/read",
  verifyToken,
  injectOrgContext,
  notificationController.markRead,
);

// --- Audit Trail (superadmin: platform-wide; org admin: current organisation) ---
router.get(
  "/audit-logs",
  verifyToken,
  injectOrgContext,
  requireAuditAccess,
  auditLogController.list,
);
router.get(
  "/audit-logs/export.csv",
  verifyToken,
  injectOrgContext,
  requireAuditAccess,
  auditLogController.exportCsv,
);
router.get(
  "/audit-logs/meta",
  verifyToken,
  injectOrgContext,
  requireAuditAccess,
  auditLogController.meta,
);

// Dashboard stats
router.get(
  "/dashboard/stats",
  verifyToken,
  injectOrgContext,
  verifyRole(["dashboard.review"]),
  mainController.getDashboardStats,
);

// --- Tiered Approval Workflow ---
router.post(
  "/projects/governance-review",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.review.governance"]),
  mainController.governanceReview,
);
router.post(
  "/projects/executive-review",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.review.executive"]),
  mainController.executiveReview,
);
router.post(
  "/projects/coe-review",
  verifyToken,
  injectOrgContext,
  verifyRole(["projects.review.coe"]),
  mainController.centerOfExcellenceReview,
);
router.get(
  "/projects/pending-reviews",
  verifyToken,
  injectOrgContext,
  verifyRole(["dashboard.review"]),
  mainController.getPendingReviews,
);

module.exports = router;

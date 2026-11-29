import { Router, type IRouter } from "express";
import { z } from "zod";
import { patchOf } from '../utils/zodPatch'

import { authenticate } from "../middleware/authenticate";
import { requireRole } from "../middleware/require-role";
import { validate } from "../middleware/validate";
import * as adminController from "../controllers/admin.controller";
import * as offersCtrl from "../controllers/offers.controller";
import * as analyticsController from "../controllers/admin.analytics.controller";
import { listAdminMentorSessions } from "../services/admin.mentorSessions.service";
import { getRecordingSetting, setRecordingSetting } from "../services/platformSettings.service";

const router: IRouter = Router();

// ---------------------------------------------------------------------------
// Admin guard
// ---------------------------------------------------------------------------
// Every route in this file requires a valid JWT *and* the 'admin' role.
// These two middleware functions are applied once at the router level so they
// cannot be accidentally omitted from an individual route.
router.use(authenticate, requireRole("admin"));

// ---------------------------------------------------------------------------
// Invite code routes
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/invites
 * Lists all invite codes with optional usedBy user details.
 */
router.get("/invites", adminController.listInvites);

/**
 * GET /api/admin/needs-attention
 * Dashboard "Needs attention" counts (pending applications, draft courses,
 * unused invite codes, mentor sessions needing completion).
 */
router.get("/needs-attention", adminController.getNeedsAttention);

/**
 * POST /api/admin/invites
 * Creates a new invite code attributed to the requesting admin.
 */
router.post("/invites", adminController.createInvite);

// ---------------------------------------------------------------------------
// Mentor application routes
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/mentor-applications
 * Lists mentor applications. Accepts optional ?status= query param.
 */
router.get("/mentor-applications", adminController.listMentorApplications);

/**
 * POST /api/admin/mentor-applications/:id/approve
 * Approves a pending mentor application and emails the setup link.
 */
router.post("/mentor-applications/:id/approve", adminController.approveMentorApplication);

/**
 * POST /api/admin/mentor-applications/:id/reject
 * Rejects a mentor application.
 */
router.post("/mentor-applications/:id/reject", adminController.rejectMentorApplication);

/**
 * POST /api/admin/mentor-applications/:id/resend-setup
 * Emails an approved mentor who has not set up their account a new setup
 * link (the old one stops working). Refused within a minute of the last one.
 */
router.post("/mentor-applications/:id/resend-setup", adminController.resendMentorSetupLink);

// ---------------------------------------------------------------------------
// Stakeholder application routes
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/stakeholder-applications
 * Lists stakeholder registrations. Accepts optional ?type= query param.
 */
router.get("/stakeholder-applications", adminController.listStakeholderApplications);

// ---------------------------------------------------------------------------
// Offers CRUD routes
// ---------------------------------------------------------------------------

/** Valid category values for offers — mirrors the frontend constant. */
const OFFER_CATEGORIES = [
  "AI",
  "Marketing",
  "IT",
  "Finance",
  "PR",
  "Ecommerce",
  "Training",
] as const;

/** "" clears an optional text field; a field left out stays undefined, so a PATCH leaves it alone. */
const blankToNull = (v: string | null | undefined) => (v === undefined ? undefined : v || null);

/** http(s) only: zod's .url() also accepts `javascript:` and `data:`, which run as script in an <a href>. */
const isHttpUrl = (v: string) => /^https?:\/\/[^\s]+$/i.test(v) && z.string().url().safeParse(v).success;

/**
 * DTO for creating a new offer.
 * `imageUrl` accepts a full URL, a local path starting with `/`, or an empty string (coerced to undefined).
 */
const createOfferDto = z.object({
  title: z.string().min(1).max(300).trim(),
  category: z.enum(OFFER_CATEGORIES),
  priceLabel: z.string().min(1).max(200).trim(),
  priceBefore: z.string().max(200).trim().optional(),
  price: z.number().int().min(0),
  pointsCost: z.number().int().min(0),
  imageUrl: z
    .string()
    .refine(
      (val) => val.startsWith('/') || z.string().url().safeParse(val).success,
      { message: "imageUrl must be a valid URL or a path starting with '/'" },
    )
    .optional()
    .or(z.literal("").transform(() => undefined)),
  status: z.enum(["published", "draft"]).default("published"),
  // Partner offers (e.g. ngb.ai), optional. An empty string clears the field.
  provider: z.string().max(100).trim().nullable().optional().transform(blankToNull),
  description: z.string().max(2000).trim().nullable().optional().transform(blankToNull),
  included: z.array(z.string().min(1).max(300).trim()).max(20).nullable().optional()
    .transform((v) => (v === undefined ? undefined : v && v.length ? v : null)),
  bestFor: z.string().max(500).trim().nullable().optional().transform(blankToNull),
  trialLabel: z.string().max(100).trim().nullable().optional().transform(blankToNull),
  ctaLabel: z.string().max(60).trim().nullable().optional().transform(blankToNull),
  // Set: the offer's button opens this link and it can't be redeemed with points here.
  ctaUrl: z
    .string()
    .trim()
    .max(1000)
    .refine((val) => val === "" || isHttpUrl(val), { message: "ctaUrl must be a full https:// URL" })
    .nullable()
    .optional()
    .transform(blankToNull),
});

/** DTO for partially updating an existing offer — all fields optional. */
const updateOfferDto = patchOf(createOfferDto);

/**
 * GET /api/admin/offers
 * Returns all offers (any status) with total redemption counts.
 */
router.get("/offers", offersCtrl.adminListOffers);

/**
 * POST /api/admin/offers
 * Creates a new offer. Slug is auto-generated from the title.
 */
router.post("/offers", validate(createOfferDto), offersCtrl.adminCreateOffer);

/**
 * PATCH /api/admin/offers/:id
 * Partially updates an existing offer.
 */
router.patch("/offers/:id", validate(updateOfferDto), offersCtrl.adminUpdateOffer);

/**
 * DELETE /api/admin/offers/:id
 * Permanently deletes an offer (cascades to redemptions).
 */
router.delete("/offers/:id", offersCtrl.adminDeleteOffer);

// ── Analytics routes ────────────────────────────────────────────────────────
/** GET /api/admin/stats — KPI counts for the Overview dashboard */
router.get("/stats", analyticsController.getKpiStats);

/** GET /api/admin/analytics/kpi-overview?range=7d|30d|12m */
router.get("/analytics/kpi-overview", analyticsController.getOverviewKpis);

/** GET /api/admin/analytics/user-growth?range=7d|30d|12m */
router.get("/analytics/user-growth", analyticsController.getUserGrowthTrend);

/** GET /api/admin/analytics/enrollments — monthly enrollments for Overview dashboard */
router.get("/analytics/enrollments", analyticsController.getEnrollmentTrend);

/** GET /api/admin/analytics/course-engagement — for Overview dashboard */
router.get("/analytics/course-engagement", analyticsController.getCourseEngagement);

/** GET /api/admin/analytics/course-completion?range=7d|30d|12m */
router.get("/analytics/course-completion", analyticsController.getCourseCompletionRates);

/** GET /api/admin/analytics/course-performance — all-time course table */
router.get("/analytics/course-performance", analyticsController.getCoursePerformance);

/** GET /api/admin/analytics/stakeholder-kpis — count per stakeholder type */
router.get("/analytics/stakeholder-kpis", analyticsController.getStakeholderKpis);

/** GET /api/admin/analytics/stakeholder-trend?range=7d|30d|12m */
router.get("/analytics/stakeholder-trend", analyticsController.getStakeholderTrend);

/** GET /api/admin/analytics/stakeholder-trend-by-type?range=7d|30d|12m */
router.get("/analytics/stakeholder-trend-by-type", analyticsController.getStakeholderTrendByType);

// ---------------------------------------------------------------------------
// Mentor sessions and in-platform calls (Zoom Video SDK)
// ---------------------------------------------------------------------------

/** GET /api/admin/mentor-sessions — upcoming and recent sessions: how each is held, call status, who joined. */
router.get("/mentor-sessions", async (_req, res, next) => {
  try {
    res.json({ success: true, data: await listAdminMentorSessions() });
  } catch (err) {
    next(err);
  }
});

/** GET /api/admin/video-settings — "Record video sessions" (default off) and whether the server can record. */
router.get("/video-settings", async (_req, res, next) => {
  try {
    res.json({ success: true, data: { recording: await getRecordingSetting() } });
  } catch (err) {
    next(err);
  }
});

/** PUT /api/admin/video-settings — switch recording on or off for new calls (audited, before and after). */
router.put("/video-settings", validate(z.object({ recording: z.boolean() }).strict()), async (req, res, next) => {
  try {
    const { recording } = req.body as { recording: boolean };
    const data = await setRecordingSetting(recording, req.user!, { method: req.method, path: req.originalUrl.split("?")[0]!, ip: req.ip ?? null });
    res.json({ success: true, data: { recording: data } });
  } catch (err) {
    next(err);
  }
});

export default router;

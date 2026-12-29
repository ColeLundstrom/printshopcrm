import { usageEligible, USAGE_KINDS } from './lib/usage.mjs'
import { contactSearchFilter } from './lib/contact-filters.mjs'
import { normalizeLocationItem } from './public/js/shared/location-pricing.js'
import { withImportCheckpoints, shutdownImportCheckpoints } from './lib/import-checkpoints.mjs'
import { postalPatch, postalDefaults, postalAddress } from './lib/addresses.mjs'
import { paymentTerm, paymentDueDate } from './lib/payment-terms.mjs'
import { publicProofDecision } from './lib/proof-decision.mjs'
import * as artProduction from './lib/art-production.mjs'
import { inspectArtAsset, ART_ASSET_EXTENSIONS, ART_ASSET_LIMIT } from './lib/art-file-validation.mjs'
import { saveMockupComposition } from './lib/mockup-compositions.mjs'
import { projectSupportConfig } from './lib/project-support.mjs'
import { createPlatformSubscriptionEventProcessor } from './lib/platform-subscription-events.mjs'
import { retrievePlatformSubscription } from './lib/billing.mjs'
import { readRasterHeader, MOCKUP_LIMITS } from './public/js/shared/raster-header.js'
import { createCatalogMedia } from './lib/catalog-media.mjs'
import { createCatalog, catalogLogins } from './lib/catalog.mjs'
import { open as openFile } from 'node:fs/promises'
import { createWithRetry, createResult } from './lib/api-retries.mjs'
import { AGENT_SCOPES, requiredAgentScope } from './lib/agent-access.mjs'
import * as agentProduction from './lib/production.mjs'
import { operatorConfig, saveOperatorConfig, operatorMessage } from './lib/slack-operator.mjs'
import { validBrandColor, BRAND_THEMES } from './public/js/shared/branding.js'
import { registerCostingRoutes } from './lib/costing-routes.mjs'
import { forgetMember } from './lib/member-cleanup.mjs'
import { registerProductionRoutes } from './lib/production-routes.mjs'
import { tvSnapshot } from './lib/tv.mjs'
import { shopInsights } from './lib/insights.mjs'
import { registerPortalRoutes } from './lib/portal-routes.mjs'
import { registerMerchRoutes } from './lib/merch-stores.mjs'
import { registerReportRoutes } from './lib/reports.mjs'
import { shippingView, mutateShipment, legacyOrderTracking } from './lib/shipping.mjs'
import { registerShippingLabelRoutes } from './lib/shipping-labels.mjs'
import { guardWorkflowStage, workflow as productionWorkflow } from './lib/production.mjs'
import express from 'express'
import { verifyTwilio, ingestSms, phoneKey } from './lib/inbound-sms.mjs'
import multer from 'multer'
import crypto from 'node:crypto'
import { mkdirSync, existsSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { join, dirname, extname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzip } from 'node:zlib'
import {
  all, get, run, iterate, tx, now, round2, getSettings, setSetting, publicSettings, applySettingsPatch, shopFormat, logActivity, computeTotals, getUpcharges,
  freezeUpcharges,
  syncInvoiceStatus, EFFECTIVE_STATUS_SQL, JOB_STAGES, JOB_STAGE_KEYS, todayIso, utcStartOfLocalDay, localDateOf, isoDaysFrom, pruneWebhookDeliveries, nextEstimateNumber, nextInvoiceNumber, nextJobNumber, sizeSummary, rollupSizes, garmentLines, lineQty, sizeTotal,
  lineAmount, lineUpcharge, SIZES, SIZE_KEY,
  scheduleFor, addBusinessDays, businessDaysBetween, templateValue, taxRateFor, clampRate, onContactCreated, onPaymentRecorded, onOpportunityStage, onJobStage, statusForStage, canWrite, SECRET_KEYS,
  stampShipDate,
} from './lib/db.mjs'
import { renderDocument, packingSlip, pickTicket, customerStatement } from './lib/pdf.mjs'
import { db, tenantStore, getDb } from './lib/db.mjs'
// Money rounded to the shop currency's minor unit (pricing.js) — ¥ whole, $ cents.
import { roundMoney } from './lib/db.mjs'
import { lineUpcharges, upchargeFor } from './public/js/shared/pricing.js'
import {
  createTenant, authMember, createSession, getSession, getSessionTenant, deleteSession,
  openTenantDb, withTenant, getTenantByEmbedKey, getTenantBySlug, tenantOpen, saveOnboarding, tenantPublic,
  billingState, setSubscription, getTenantById, getTenantByStripeCustomer,
  getPlatformConfig, setPlatformConfig, isAdminEmail,
  listMembers, addMember, updateMember, deleteMember, getMemberById, ROLES, ROLE_RANK,
  activeTenantSlugs, automationTenantSlugs, purgeExpiredSessions, enrollNurture, stopNurtureByToken,
  listTenantsAdmin, setTenantStatus, deleteTenantWithHostingCheck,
  verifyMemberPassword, setMemberPassword, setPassword, MIN_PASSWORD,
  createPasswordReset, checkPasswordReset, consumePasswordReset,
  getTenantByApiKey, rotateApiKey, revokeApiKey, brokenTenants, agentAccess,
  firstOwnerId, hostingCheckouts, usage,
} from './lib/tenants.mjs'
import {
  PLANS, createBillingPortal, verifyWebhook, webhookSecret,
  billingLive, setPlatformCredentials, LITE_PLAN_ORDER, PLAN_ORDER, litePlanAllows, isFreePlan,
} from './lib/billing.mjs'
import { initAutomations, seedAutomations, listAutomations, needsSetup, fire, tick, TRIGGERS, ACTIONS, CONDITIONS, STARTER_AUTOMATIONS } from './lib/automations.mjs'
import { parseIntake, aiStatus, draftReply, testAi, AI_PROVIDERS, DEFAULT_MODELS, parseSizeRun } from './lib/ai.mjs'
import * as pipeline from './lib/pipeline.mjs'
import { capacityReport, promise as capacityPromise, colorsFromItems, jobMinutes, jobPieces } from './lib/capacity.mjs'
import { runNext, nextStep } from './lib/run-next.mjs'
import { listStatuses, statusMarks, statusesWithCounts, saveStatuses, findStatus, markJob, SUGGESTED_STATUSES, STATUS_COLORS } from './lib/job-statuses.mjs'
import { blanksToOrder, recordOrderForJobs } from './lib/blanks-to-order.mjs'
import { plainPrintSpec } from './public/js/shared/plain-words.js'
import { isScreenPrintMethod } from './public/js/shared/capacity-scope.js'
import { reorderRadar, snoozeReorder, unsnoozeReorder } from './lib/reorder.mjs'
import { estimateTermsIn, commercialEstimateChanged, invalidateEstimateApproval, recordEstimateApproval, estimateApprovalHistory, latestAcceptedEstimate, assertEstimateRevision } from './lib/estimate-approvals.mjs'
import { qrSvg } from './lib/qr.mjs'
import { parseCsv, mapContactRow, detectColumns, mapOrderRows, summarizeImport, interruptedImportReport, strictImportStatus, importOrderStatus, importPaymentState, importMapping, isLateNumberHeader, applyImportMapping } from './lib/csv.mjs'
import { writeContactImport } from './lib/contact-import.mjs'
import { quoteScreenPrint, pricingMatrix, embroideryMatrix, dtfMatrix } from './public/js/shared/pricing.js'
import { isCurrencyCode, isLocale } from './public/js/shared/format.js'
import { canonicalTimezone, requestZone } from './lib/shop-time.mjs'
import { ask } from './lib/assistant.mjs'
import { initSuppliers, listGarments, supplierStatus, lookupLive, buildPurchaseOrder, buildJobPurchaseOrder, submitPurchaseOrder, blankCost, blankCostLabel, createPurchaseOrder, getPurchaseOrder, purchaseOrdersForJob, receivePurchaseOrder, poAlreadySent, purchaseOrderReview, confirmManualPurchaseOrder } from './lib/suppliers.mjs'
import { deliverWebhook, assertPublicUrl } from './lib/webhook.mjs'
import * as qbo from './lib/quickbooks.mjs'
import { registerQuickbooksRoutes } from './lib/quickbooks-routes.mjs'
import * as gdrive from './lib/gdrive.mjs'
import { liveInventory } from './lib/suppliers.mjs'
import { registerStockRoutes } from './lib/stock-routes.mjs'
import { isStockCatalogSku } from './lib/suppliers.mjs'
import { sanitizeLineSkus } from './lib/stock.mjs'
import { jobRoi, shopRoi, laborActualMinutes } from './lib/roi.mjs'
import { code128Svg } from './lib/barcode.mjs'
import { nest, priceSheet } from './public/js/shared/gangnest.js'
import { createCheckout, stripeConfigured, retrieveSession, retrieveStripeRefund, createStripeCollectionClient } from './lib/stripe.mjs'
import { recordReversal, recentReversals } from './lib/payment-reversals.mjs'
import { addInvoiceCredit, cancelInvoiceCredit, invoiceCreditSummary, creditRemaining } from './lib/invoice-credits.mjs'
import { receivableInvoice, collectionReview } from './lib/receivables-review.mjs'
import { currencyCode } from './lib/payment-currency.mjs'
import { billingDefaults, recipientSnapshot, documentRecipient, documentForRecipient, recipientMessageIssue, updateDocumentRecipients } from './lib/billing-recipients.mjs'
import { authorizeConfigured, createAuthorizeCheckout, retrieveAuthorizeTransaction, verifyAuthorizeWebhook, testAuthorize, createAuthorizeCollectionClient } from './lib/authorizenet.mjs'
import { newPaymentAttempt, paymentAttempt, attemptBySession, readyAttempt, failAttempt, completeAttempt, recentAttempts } from './lib/payment-attempts.mjs'
import { connectReady, createExpressAccount, createAccountLink, getConnectAccount, createConnectedCheckout, retrieveConnectedSession, FEE_PCT, createConnectedCollectionClient } from './lib/connect.mjs'
import { initPaymentCollections, collectionSnapshot, collectionSnapshotHash, collectionError, reserveCollection, resumeCollection, checkCollection, paymentCollection, finishCollection, verifyCollectionPayment, receiveCollectionPayment, markCollectionReceipt, holdCollectionReceipt, publicCollection, collectionStatus, invoiceCollectionHold } from './lib/payment-collections.mjs'
import { parseShopProfile, onboardingChecklist, onboardingSteps, SERVICE_DEFAULTS } from './lib/onboarding.mjs'
import { initAgent, getBotConfig, saveBotConfig, startSession, sessionByPublicId, sessionMessages, listSessions, respond, agentReply, OFFLINE_REPLY, MESSAGE_CAP, transcriptFor } from './lib/agent.mjs'
import { sendEmail, sendSms, notifyStatus, verifyEmail, captureLead, platformEmailDeliverable, oneRecipient, oneDestination, smtpHostProblem } from './lib/notify.mjs'
import { verifySlackSignature, postMessage as slackPost, testAuth as slackTestAuth, slackToPlain, findEmail, quoteBlocks, needsMoreBlocks, slackConfigured } from './lib/slack.mjs'
import { quickQuote, priceIntake, priceIntakeLive } from './lib/quickquote.mjs'
import { resolveBook, serviceMatrix, serviceNames, STOCK_SERVICES, QTY_BANDS, AXIS, AXIS_LABEL, bandMinFor, bandFor } from './lib/pricebook.mjs'
import * as matrices from './lib/matrices.mjs'
import { runNurtureDrip } from './lib/nurture.mjs'
import { initRealtime, closeRealtime, broadcast, roomSize } from './lib/realtime.mjs'
import { createServer } from 'node:http'

initAutomations(db)
seedAutomations()
initSuppliers(db)
initAgent(db)

// Load the platform billing credentials (the owner's Stripe) from the control store so shops can be charged.
try { const pc = getPlatformConfig(); setPlatformCredentials({ secret: pc.platform_secret, webhookSecret: pc.webhook_secret }) } catch (e) { console.error('billing cred load:', e.message) }

// Conversations: one unified thread per customer, both directions, email + SMS. This is
// GHL's inbox, built in — the reason a shop doesn't also pay for a separate CRM.
// (The messages table itself is declared in db.mjs so seed.mjs can populate it too.)
db.exec('CREATE INDEX IF NOT EXISTS idx_msg_contact ON messages(contact_id)')

/** Record a message on the thread. Every outbound touch (email, SMS, nudge) also lands here. */
function recordMessage({ contact_id, direction, channel = 'email', subject = '', body = '', kind = '', read, recipient_name='', recipient_email='' }) {
  if (!contact_id) return
  run('INSERT INTO messages (contact_id, direction, channel, subject, body, kind, read, created_at,recipient_name,recipient_email) VALUES (?,?,?,?,?,?,?,?,?,?)',
    contact_id, direction, channel, subject, body, kind, read ?? (direction === 'in' ? 0 : 1), now(),recipient_name,recipient_email)
  if (direction === 'in') { try { broadcast(curSlug(), 'conversation', { contact_id, channel, preview: String(body).slice(0, 80) }) } catch {} }
}

const ROOT = dirname(fileURLToPath(import.meta.url))
const PORT = process.env.PORT || 3333
/**
 * The interface to listen on. Unset means every interface, which is what this server has always
 * done and what a container needs.
 *
 * INSTALL.md has described the reference deployment as "nginx terminating SSL, the app on
 * 127.0.0.1:3870" since it was written, and there was no way to do that: `server.listen(PORT)`
 * binds every interface, so on that reference install the app was also answering on the box's LAN
 * and public addresses, bypassing nginx and its TLS. Setting PSC_HOST=127.0.0.1 now does what the
 * documentation already promised.
 */
const HOST = String(process.env.PSC_HOST || '').trim()
const SECRET = process.env.PSC_SECRET || 'preview-secret-change-in-prod'
const catalogMedia = createCatalogMedia({ secret: crypto.createHmac('sha256',SECRET).update('catalog-media-v1').digest('hex') })
const catalog = createCatalog({ secret: crypto.createHmac('sha256',SECRET).update('catalog-v1').digest('hex') })
// In production (multi-tenant), the share-link HMAC secret MUST be set. Booting with the in-repo
// default would make every estimate/pay/proof/ticket token forgeable — refuse to start.
if (process.env.PSC_AUTH === '1' && SECRET === 'preview-secret-change-in-prod') {
  console.error('FATAL: PSC_SECRET is unset in multi-tenant mode — share-link tokens would be forgeable. Set PSC_SECRET.')
  process.exit(1)
}
const UPLOADS = join(ROOT, 'public', 'uploads')
mkdirSync(UPLOADS, { recursive: true })

const app = express()
// Trust X-Forwarded-* so req.protocol says https (customer links) and req.ip is the real client
// (per-IP rate limiting). "1" means trust exactly one proxy hop — correct behind a single nginx/
// Caddy/Fly/Render, which is every recommended deployment.
//
// It MUST be 0 if the app's port is exposed directly to the internet with no proxy in front (e.g.
// `docker run -p 3333:3333` straight onto a public IP). With trust-proxy on and nothing stripping
// the header, a client sets its own X-Forwarded-For and Express believes it — so a rotating XFF
// walks straight past the login, signup and embed rate limiters, one fresh bucket per forged IP.
// Configurable so a direct-exposure install can turn it off; defaults to 1 because behind-a-proxy
// is the documented setup and flipping the default would break https link-building on every
// existing proxied install. PSC_TRUST_PROXY also accepts a subnet or "true"/"false" per Express.
const TRUST_PROXY = process.env.PSC_TRUST_PROXY ?? '1'
app.set('trust proxy', /^\d+$/.test(TRUST_PROXY) ? Number(TRUST_PROXY) : TRUST_PROXY === 'false' ? false : TRUST_PROXY === 'true' ? true : TRUST_PROXY)
// Express matches routes case-insensitively by default, but the auth gate below tested the path
// with a case-sensitive startsWith('/api/'). That mismatch let `/API/contacts` slip past the gate
// and still reach the handler — a full auth + paywall bypass. Make routing case-sensitive so a
// mangled-case path can never match a route, and (belt + suspenders) the gate normalises too.
app.set('case sensitive routing', true)
// Hosting responses contain private payment state, including validation and auth failures.
// The viewer's own zone as a fallback "today" for a shop that has not saved one (see shop-time.mjs).
// Validated and canonicalised, so the header can only ever name a real IANA zone.
app.use((req, _res, next) => requestZone.run(canonicalTimezone(String(req.get('x-psc-timezone') || '')) || '', next))
app.use('/api/billing', (_req,res,next) => { res.setHeader('Cache-Control','private, no-store'); next() })
app.use('/api/admin', (_req,res,next) => { res.setHeader('Cache-Control','private, no-store'); next() })

// Express advertises itself by default; the version is a free hint for anyone matching CVEs.
app.disable('x-powered-by')

/**
 * A request whose path is not already canonical never reaches a route.
 *
 * Same family as the case-sensitivity note above, and it re-opened the same crit. The Express
 * ROUTER does not normalise a path; express.static does. `GET /uploads/:file` is the one place
 * tenant ownership of an uploaded file is checked — so every other spelling of that file skipped
 * the guard and was served off disk by the static mount, with no cookie at all. Measured on a
 * two-shop install, anonymously:
 *
 *   /uploads/F              404   ← the guard doing its job
 *   //uploads/F             200   /./uploads/F   200   /uploads//F   200   /uploads/./F  200
 *   ///uploads/F            200   /uploads/%2e/F 200   /uploads/../uploads/F  200
 *
 * That is round 15's crit back in full: no session, no ?t= token, no ownership re-read (so
 * deleting a proof stopped revoking the art), and express.static answers `Cache-Control: public`
 * where the guard deliberately answers `private`, so a shared proxy caches one shop's artwork for
 * the next caller. It also covers `//api/...`, which had been missing both the auth gate's API
 * branch and the JSON 404 and answering 200 + the whole SPA shell to an anonymous caller.
 *
 * REFUSED, not rewritten. Rewriting means decoding first, and `/api/contacts/%2e%2e/admin` decoded
 * and re-normalised is `/api/admin` — that hands the caller a DIFFERENT route than the one they
 * asked for, which is a worse bug than the one being closed. A 404 grants nothing.
 *
 * Deliberately narrow so it cannot break a legitimate URL: only an empty segment, a `.`/`..`
 * segment, or an encoded slash/dot/backslash. `%20` and every other ordinary escape pass
 * untouched, so a path parameter like /api/pricebook/Screen%20Print still works.
 */
/**
 * Gzip every text response worth gzipping.
 *
 * Nothing this app has ever served has been compressed — not by the app, and not by the shipped
 * deploy/nginx.conf either, which has no gzip block at all. So every shop pays full uncompressed
 * bytes for everything. Measured on this tree: **866 KB of JS/CSS/HTML on a cold load, which
 * gzips to 250 KB**; css/app.css alone is 121,235 → 25,164; and a board fetch that measured
 * 3.66 MB on a three-year shop against 267 KB compressed. On the counter tablet over the shop's
 * phone hotspot that is the difference between a screen that paints and one that does not.
 *
 * node:zlib is built in, so this costs no dependency.
 *
 * **It only ever touches a response whose length is already known.** That is the whole safety
 * argument, and it is not a shortcut — it is the rule that keeps this from undoing a fix that is
 * already in the gate. `GET /api/export/*.csv` deliberately streams: it sets no Content-Length,
 * answers chunked, and gets its first byte out in milliseconds on a file that runs to 8 MB and
 * up. A compressor that buffered it would rebuild exactly the whole-file-in-memory behaviour that
 * export was rewritten to remove, and it would do it silently, because the gate case that proves
 * the streaming sends no Accept-Encoding while every real browser does. So: Content-Length
 * present and under MAX_BYTES, or we do not touch the response at all. Everything worth
 * compressing sets one — res.send/res.json set it for every string and Buffer body, and
 * express.static sets it before it pipes.
 *
 * Also left alone: anything already encoded; any 204/304 or partial (Content-Range) response;
 * HEAD, whose Content-Length must keep describing the identity representation; every media type
 * outside COMPRESSIBLE, because PDFs, PNGs and the JPEGs of customer art are compressed already
 * and gzip only spends CPU to add bytes; and anything under MIN_BYTES, where the gzip header
 * costs more than the saving (`/api/jobs` on an empty shop is 93 bytes raw and 100 gzipped).
 *
 * BREACH: the session cookie is SameSite=Lax, so a cross-site request carries no session and an
 * attacker has no compressed authenticated response to measure. Same reasoning the CSRF note
 * further down gives, and it is why turning compression on here is not the trade it would be on
 * a cookie-anywhere app.
 */
const COMPRESSIBLE = /^(?:text\/|application\/(?:json|javascript|xml|manifest\+json)|image\/svg\+xml)/i
const MIN_BYTES = 1024
const MAX_BYTES = 4 * 1024 * 1024
app.use((req, res, next) => {
  // `gzip;q=0` means "do not send me gzip". Reading it with a bare /gzip/ test would compress for
  // exactly the client that asked us not to.
  const wantsGzip = String(req.headers['accept-encoding'] || '').split(',').some((part) => {
    const [name, ...params] = part.trim().split(';')
    if (name.toLowerCase() !== 'gzip') return false
    const q = params.map((x) => x.trim()).find((x) => x.toLowerCase().startsWith('q='))
    return !q || Number(q.slice(2)) > 0
  })
  if (!wantsGzip || req.method === 'HEAD') return next()

  const rawWrite = res.write.bind(res)
  const rawEnd = res.end.bind(res)
  let chunks = []
  let decided = false
  let compress = false

  const buf = (chunk, enc) => (Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), typeof enc === 'string' ? enc : 'utf8'))

  /**
   * Decided once, at the first body byte — by then the handler has set its status, its
   * Content-Type and its Content-Length, and none of it has gone out on the wire yet.
   */
  const decide = () => {
    if (decided) return compress
    decided = true
    if (res.headersSent || res.statusCode === 204 || res.statusCode === 304) return compress
    if (res.getHeader('Content-Encoding') || res.getHeader('Content-Range')) return compress
    if (!COMPRESSIBLE.test(String(res.getHeader('Content-Type') || ''))) return compress
    const len = Number(res.getHeader('Content-Length'))
    // No length means it is being streamed. See the note above: buffering it is the bug.
    if (!Number.isFinite(len) || len < MIN_BYTES || len > MAX_BYTES) return compress
    // Vary goes on even in the cases below that decline, because a shared cache must not hand
    // this body to a client that asked for a different encoding.
    const vary = String(res.getHeader('Vary') || '')
    if (!/\bAccept-Encoding\b/i.test(vary)) res.setHeader('Vary', vary ? `${vary}, Accept-Encoding` : 'Accept-Encoding')
    compress = true
    return compress
  }

  res.write = function (chunk, enc, cb) {
    if (!decide()) return rawWrite(chunk, enc, cb)
    if (chunk !== undefined && chunk !== null && chunk !== '') chunks.push(buf(chunk, enc))
    const done = typeof enc === 'function' ? enc : cb
    if (typeof done === 'function') done()
    return true
  }

  res.end = function (chunk, enc, cb) {
    if (typeof chunk === 'function') { cb = chunk; chunk = undefined; enc = undefined }
    else if (typeof enc === 'function') { cb = enc; enc = undefined }
    if (!decide()) return rawEnd(chunk, enc, cb)
    if (chunk !== undefined && chunk !== null && chunk !== '') chunks.push(buf(chunk, enc))
    const body = Buffer.concat(chunks)
    chunks = []
    // Async, not gzipSync: a multi-megabyte board is ~60-100 ms of gzip, and blocking the event
    // loop for that long on every board load trades one measured defect for another.
    gzip(body, { level: 6 }, (err, out) => {
      if (res.writableEnded || res.destroyed) return
      // Nothing is lost on a failure — the identity body is still in hand and no header has gone
      // out, so the response goes out exactly as it would have without this middleware.
      if (err) { rawWrite(body); return rawEnd(undefined, undefined, cb) }
      if (!res.headersSent) {
        res.setHeader('Content-Encoding', 'gzip')
        res.setHeader('Content-Length', String(out.length))
      }
      rawWrite(out)
      rawEnd(undefined, undefined, cb)
    })
    return res
  }
  next()
})

const NON_CANONICAL_PATH = /\/\/|(^|\/)\.\.?(\/|$)|%2f|%5c|%2e/i
app.use((req, res, next) => {
  if (!NON_CANONICAL_PATH.test(req.path)) return next()
  // 404, not 400: the same reasoning as the uploads guard — a distinct status would confirm to a
  // prober that the canonical path is worth trying.
  if (req.path.startsWith('/api/') || req.path.startsWith('//api/')) return res.status(404).json({ error: 'Not found' })
  return res.status(404).end()
})

/**
 * Security response headers.
 *
 * This app shipped with none of these, so a browser had no instruction to keep the CRM out of a
 * frame, to stop sniffing a response's type, or to refuse plain http on a return visit.
 *
 * The one thing that stops this from being a copy-paste of the usual block: /embed/* is *designed*
 * to be framed cross-origin — the gang-sheet builder and the AI receptionist widget run inside an
 * iframe on the SHOP'S OWN website. A blanket X-Frame-Options: DENY / frame-ancestors 'self' would
 * silently break the embed for every shop, so those paths opt out of the framing rules only, and
 * keep the rest.
 *
 * CSP allows 'unsafe-inline' for scripts and styles deliberately: index.html carries the no-flash
 * theme boot script inline, and the canvas/kanban/mockup code writes el.style at runtime, which a
 * strict style-src blocks. Locking those down means nonces + a refactor of the drag and canvas
 * layers; the value here is object-src/base-uri/form-action/frame-ancestors, which cost nothing.
 */
const EMBEDDABLE = /^\/(embed|api\/embed)\//
app.use((req, res, next) => {
  const embeddable = EMBEDDABLE.test(req.path)
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    // https: keeps supplier/product artwork loading; it grants no script execution.
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    embeddable ? 'frame-ancestors *' : "frame-ancestors 'self'",
  ].join('; ')
  res.setHeader('Content-Security-Policy', csp)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  // `camera=()` is an EMPTY allowlist, which disables getUserMedia for this document — not just
  // for embedded frames. So Floor Mode's barcode scanner (public/js/views/scan.js) has never
  // worked on any install: getUserMedia rejects with `NotAllowedError: Permissions policy
  // violation` before the browser shows a permission prompt, and the screen toasts an error
  // naming a policy the shop cannot change from anywhere in the product. It only ever ran on
  // Chromium, because scan.js gates the camera on BarcodeDetector — which is exactly where this
  // header is enforced. manifest.json's start_url is /#/scan, so the installed tablet PWA opens
  // straight onto the broken screen. `(self)` grants the app's own origin and nothing else.
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()')
  if (!embeddable) res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  // Only assert HSTS on a request that actually arrived over TLS — sending it on plain http in
  // local dev would pin localhost to https and make the dev server unreachable.
  if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  next()
})

/**
 * CORS for the embed API, and ONLY the embed API.
 *
 * These three routes exist to be called from the shop's OWN website — that is the entire feature,
 * and the app hands the shop a one-line script tag with "paste this before </body> on any page".
 * No Access-Control header was ever sent, so the browser blocked every call and the widget showed
 * the visitor "Sorry, chat is unavailable right now." Verified in real headless Chrome from a
 * second origin: `BLOCKED Failed to fetch`. The same request over curl returned 200 and a live
 * session, which is why it looked fine in the app — /embed/chatdemo is same-origin.
 *
 * '*' is correct here and nowhere else: these routes take no cookie, and the credential is the
 * public shop key that is published in the shop's own page source. Allow-Credentials is
 * deliberately absent, and the path prefix must never widen beyond /api/embed — every other /api
 * route is cookie-authenticated and leans on SameSite=Lax plus the same-origin policy. The
 * per-IP+shop limiter still bounds abuse.
 *
 * Registered before express.json so a preflight is answered without parsing a body.
 */
app.use('/api/embed', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Access-Control-Max-Age', '600')
  if (req.method === 'OPTIONS') return res.status(204).end()
  next()
})

// Stripe webhook needs the RAW body for signature verification — register it before express.json,
// which then skips re-parsing (body-parser sets req._body). This route bypasses the auth gate.
app.post('/webhooks/stripe', express.raw({ type: '*/*' }), (req, res) => stripeWebhook(req, res))

/* ================= SLACK — one bot per shop, on the shop's own workspace ================= */

/**
 * Slack signs the RAW body, so these routes are registered before express.json and take the body
 * as a Buffer — exactly like the Stripe webhook above. Parsing first would re-serialise the JSON
 * and the signature would never match.
 *
 * The shop is identified by its embed_key in the path, so no session cookie is involved and one
 * indexed lookup resolves the tenant. Every reply is posted back through the shop's own bot token.
 */
/**
 * The address this shop is reachable at. Prefers PSC_PUBLIC_URL because the alternative — trusting
 * the request's Host header — lets a caller decide what link we paste into the shop's Slack and
 * what URLs we bake into the manifest they hand to Slack.
 */
const publicOrigin = (req) => String(process.env.PSC_PUBLIC_URL || '').replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`

/**
 * The origin an emailed link may point at when the request that triggered it is UNAUTHENTICATED.
 *
 * publicOrigin() falls back to the request's own Host header, and Host is chosen by whoever sent
 * the request. On the password-reset route that is a complete account takeover: POST
 * /api/auth/reset with `Host: evil.example` mails the REAL owner a working, one-time link that
 * sets their password — hosted by the attacker. PSC_PUBLIC_URL closes it, the app has warned at
 * boot when it is unset since 3527b14, and it is STILL unset on the install this was found on,
 * four releases later. A warning nobody acts on is not a fix; it is a fix that lives in someone
 * else's todo list.
 *
 * So the app learns the answer rather than asking for it. A signed-in OWNER loading the app is
 * proof of a host the shop genuinely uses. That host is remembered on the control database and
 * used for links built off unauthenticated requests from then on.
 *
 * PER SHOP, and this is the whole of it. The first version of this kept ONE platform-wide value,
 * written by whichever owner happened to make the last GET — and on an open-signup install
 * anybody is an owner five seconds after they arrive. One free trial and one GET with a chosen
 * Host header repointed the reset link for EVERY shop on the box, which is the exact takeover the
 * learned origin was added to prevent, one signup further away: the next owner anywhere on the
 * install to forget their password handed a live token to a stranger. It was persisted, so it
 * survived restarts, and nothing in the product could show or clear it. A shop may only ever
 * teach us its OWN address, and ann@alpha's reset link is built from what ALPHA's owners have
 * actually signed in on.
 *
 * It is deliberately NOT used for the rest of them. Every other link is generated behind auth,
 * where Host is whatever the shop's own staff are looking at, and overriding it there would send a
 * share link to the wrong address for anyone whose office URL and public URL differ. And on a
 * brand-new install where nobody has signed in yet this falls straight through to today's
 * behaviour, because refusing to send a new shop its welcome email is the worse failure.
 */
let learnedOrigins = null // tenant id -> origin; null = not read from the control db yet
const ORIGIN_RE = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i
/* Keyed by tenant ID, never by slug. A slug is freed when its shop is deleted and handed to the
 * next signup with the same name, and the origin used to go with it: an owner could teach the
 * server a Host they control, delete the shop, and every reset or welcome link for the stranger
 * who registered that name next was built on their domain — an account takeover one signup away.
 * Tenant ids come from a sequence and are never reused. The old `origin:<slug>` rows are ignored
 * rather than migrated, because nothing can tell a live shop's row from a dead one's; an owner's
 * next signed-in page view relearns it, and PSC_PUBLIC_URL (set on any real install) wins anyway. */
const learnedOriginFor = (tenant) => {
  if (learnedOrigins === null) {
    learnedOrigins = new Map()
    try {
      for (const [k, v] of Object.entries(getPlatformConfig())) {
        if (/^origin:t\d+$/.test(k)) learnedOrigins.set(Number(k.slice(8)), String(v || ''))
      }
    } catch { /* start empty — the PSC_PUBLIC_URL and Host fallbacks below still work */ }
  }
  return (tenant?.id && learnedOrigins.get(Number(tenant.id))) || ''
}
const rememberPublicOrigin = (req) => {
  const id = Number(req.tenant?.id) || 0
  const o = `${req.protocol}://${req.get('host') || ''}`
  if (!id || !ORIGIN_RE.test(o) || o === learnedOriginFor(req.tenant)) return
  try { setPlatformConfig({ [`origin:t${id}`]: o }); learnedOrigins.set(id, o) } catch (e) { console.error('learn origin:', e.message) }
}
// `tenant` is the shop the LINK is for, which on /api/auth/forgot is not the shop that sent the
// request — an unauthenticated request has no shop at all. createPasswordReset() returns it.
const trustedOrigin = (req, tenant = req.tenant) =>
  String(process.env.PSC_PUBLIC_URL || '').replace(/\/$/, '') || learnedOriginFor(tenant) || publicOrigin(req)

const slackRaw = express.raw({ type: '*/*', limit: '256kb' }) // Slack payloads are far under this

/**
 * These two routes are unauthenticated by necessity, and the embed_key in their path is public —
 * it ships inside the gang-sheet snippet a shop pastes on its own website. Without a brake, anyone
 * who scrapes that key can flood us: every request costs a control-DB read plus a settings scan on
 * a SYNCHRONOUS sqlite handle shared by every tenant, so a flood blocks the event loop for all
 * shops. The limiter runs before the body parser so oversized bodies are never buffered.
 */
const slackLimit = rateLimit({
  windowMs: 60_000, max: 120,
  // The RESOLVED shop, not the string in the path — the same mistake the embed limiter's comment
  // describes further down. `req.params.key` is wholly the caller's, so varying it minted a fresh
  // 120/minute bucket per request and the ceiling was whatever the attacker felt like. Unresolvable
  // keys share one bucket, so hammering junk is throttled rather than free.
  keyFn: (req) => {
    const raw = String(req.params.key || '')
    const t = raw ? getTenantByEmbedKey(raw) : null
    return `${clientIp(req)}:${t ? t.slug : 'unknown'}`
  },
  message: 'Too many Slack requests.',
})

// Slack retries anything it doesn't hear back from in 3s. Work happens after the ack, so we track
// the event ids we've already accepted and drop the duplicates a retry brings.
const slackSeen = new Map()
setInterval(() => { const t = Date.now(); for (const [k, v] of slackSeen) if (t - v > 600_000) slackSeen.delete(k) }, 120_000).unref?.()
const slackDupe = (id) => { if (!id) return false; if (slackSeen.has(id)) return true; slackSeen.set(id, Date.now()); return false }

/** The endpoint handshake Slack sends to prove a Request URL is live, or null if this isn't one. */
function readChallenge(raw) {
  try {
    const b = JSON.parse(raw)
    return b && b.type === 'url_verification' ? String(b.challenge || '') : null
  } catch { return null } // form-encoded slash commands land here; they are never a handshake
}

/**
 * Resolve shop → verify signature → hand the parsed payload to `fn`.
 *
 * ORDERING IS LOAD-BEARING. Slack mints the signing secret at the moment it creates the app, and
 * it verifies the Request URL as part of that same creation step — so at handshake time the shop
 * cannot possibly have pasted a secret to us yet. Gating the handshake behind the secret made
 * setup unsatisfiable in both directions: no app without a verified URL, no secret without an app.
 * The handshake therefore answers before the secret gate.
 *
 * That is safe: the challenge is an opaque nonce Slack itself just sent us, we echo it and nothing
 * else, no state changes, and the shop must already be resolved by embed_key. Once a secret IS
 * stored we still verify the signature on handshakes, so the unverified path closes as soon as
 * setup is finished.
 */
function slackRun(req, res, fn) {
  const tenant = getTenantByEmbedKey(String(req.params.key || ''))
  if (!tenantOpen(tenant)) return res.status(404).send('unknown shop')
  return withTenant(tenant.slug, async () => {
    const s = getSettings()
    const secret = String(s.slack_signing_secret || '').trim()
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : ''
    const verify = () => verifySlackSignature({
      signingSecret: secret,
      rawBody: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
      timestamp: req.get('x-slack-request-timestamp'),
      signature: req.get('x-slack-signature'),
    })

    const challenge = readChallenge(raw)
    if (challenge !== null) {
      if (secret && !verify()) return res.status(401).send('bad signature')
      return res.type('text/plain').send(challenge)
    }

    if (!secret) return res.status(400).send('Slack is not configured for this shop')
    if (!verify()) return res.status(401).send('bad signature')
    // The web UI refuses writes when a shop's trial or subscription has lapsed; Slack is registered
    // above that gate, so without this check it stayed a way in after the front door was locked.
    try { if (billingState(tenant).locked) return res.status(402).send('This shop needs an active plan.') } catch {}
    return fn({ tenant, settings: s, raw })
  })
}

/** Turn a Slack message into a draft estimate and post the result back in-thread. */
async function slackQuoteAndReply({ slug, token, channel, thread_ts, text, origin }) {
  await withTenant(slug, async () => {
    try {
      const body = slackToPlain(text)
      const result = await quickQuote({ text: body, contact_email: findEmail(body), source: 'slack' })
      const blocks = result.ok ? quoteBlocks({ result, origin }) : needsMoreBlocks(result.reason)
      const fallback = result.ok ? `${result.estimate.estimate_number} — ${money(result.total)}` : 'I need a bit more detail to quote that.'
      await slackPost({ token, channel, thread_ts, text: fallback, blocks })
    } catch (e) {
      console.error('slack quote:', e)
      try { await slackPost({ token, channel, thread_ts, text: `Couldn't build that quote: ${e.message}` }) } catch {}
    }
  })
}

async function slackOperatorReply({tenant,settings,team_id,user_id,channel,thread,request_id,message,origin}) {
  await withTenant(tenant.slug, async () => {
    const result=await operatorMessage({team_id,user_id,channel,thread,request_id,message:slackToPlain(message)}, {tenantKey:tenant.slug,members:()=>listMembers(tenant.id)})
    const text=result.reply.slice(0,2900)
    const links=(result.links || []).slice(0,5)
    const blocks=[{type:'section',text:{type:'plain_text',text}}]
    if(links.length)blocks.push({type:'actions',elements:links.map((l,i)=>({type:'button',action_id:'open_'+i,text:{type:'plain_text',text:l.label.slice(0,70)},url:origin+'/#'+l.path}))})
    const posted=await slackPost({token:settings.slack_bot_token,channel,thread_ts:/^(command|dm):/.test(thread)?undefined:thread,text,blocks,plain:true})
    if(thread.startsWith('command:') && posted.ts)run('UPDATE slack_operator_threads SET thread_key=? WHERE thread_key=?',JSON.stringify([team_id,channel,posted.ts,user_id]),JSON.stringify([team_id,channel,thread,user_id]))
    rtBroadcast('production',{})
  })
}

app.post('/api/slack/:key/events', slackLimit, slackRaw, (req, res) => slackRun(req, res, async ({ tenant, settings, raw }) => {
  let body = null
  try { body = JSON.parse(raw) } catch { /* handled below */ }
  if (!body || typeof body !== 'object') return res.status(400).send('bad json')

  const ev = body.event || {}
  const isBot = !!ev.bot_id || ev.subtype === 'bot_message'
  // A DM that is edited or deleted re-fires message.im with the text nested under ev.message, so
  // without the subtype guard the bot answered an edit nobody addressed to it.
  const wanted = !ev.subtype && (ev.type === 'app_mention' || (ev.type === 'message' && ev.channel_type === 'im'))
  // Ack FIRST — everything below this line is best-effort background work.
  res.status(200).send('')
  if (isBot || !wanted || slackDupe(body.event_id && `${tenant.slug}:${body.event_id}`)) return
  const token = String(settings.slack_bot_token || '').trim()
  if (!token) return
  const origin = publicOrigin(req)
  if (operatorConfig().enabled) {
    slackOperatorReply({tenant,settings,team_id:body.team_id,user_id:ev.user,channel:ev.channel,thread:ev.channel_type==='im'?'dm:'+ev.channel:ev.thread_ts || ev.ts,request_id:body.event_id,message:ev.text,origin}).catch(e=>console.error('slack operator delivery:',e.message))
    return
  }
  // Reply in the thread when there is one, so a busy channel doesn't get a wall of loose quotes.
  slackQuoteAndReply({ slug: tenant.slug, token, channel: ev.channel, thread_ts: ev.thread_ts || ev.ts, text: ev.text, origin })
    .catch((e) => console.error('slack async:', e.message))
}))

app.post('/api/slack/:key/command', slackLimit, slackRaw, (req, res) => slackRun(req, res, async ({ tenant, settings, raw }) => {
  const form = new URLSearchParams(raw)
  const text = form.get('text') || ''
  const channel = form.get('channel_id')
  // Slash commands carry no event_id, so a captured signed request stayed replayable for the whole
  // 5-minute window — each replay a new estimate and a new billed model call. trigger_id is unique
  // per invocation.
  const trigger = form.get('trigger_id')
  const replay = slackDupe(trigger && `${tenant.slug}:${trigger}`)
  const token = String(settings.slack_bot_token || '').trim()
  // Slash commands get an immediate ephemeral ack, then the quote lands in the channel.
  res.json({ response_type: 'ephemeral', text: text.trim() ? 'Working on that quote…' : 'Paste the customer request after the command and I will draft an estimate.' })
  if (!text.trim() || !token || replay) return
  const origin = publicOrigin(req)
  if (operatorConfig().enabled) {
    slackOperatorReply({tenant,settings,team_id:form.get('team_id'),user_id:form.get('user_id'),channel,thread:'command:'+trigger,request_id:trigger,message:'quote '+text,origin}).catch(e=>console.error('slack operator command:',e.message))
    return
  }
  slackQuoteAndReply({ slug: tenant.slug, token, channel, text, origin })
    .catch((e) => console.error('slack cmd:', e.message))
}))


// 1 MB, not 25. This parser runs on every JSON route, and it runs BEFORE the auth gate and every
// rate limiter — there is no way to authenticate a request before its body is read. At 25 MB, 35
// anonymous POSTs of a 24 MB body to /api/auth/login took the process from 38 MB to 1.08 GB of RSS
// and the 401s cost the memory anyway: one unauthenticated loop OOMed the box for all 14 shops.
//
// Nothing legitimate needs more than a fraction of this. File uploads and CSV imports go through
// multer, not here; the largest JSON body the app sends is a pasted price matrix, far under 1 MB.
// Express answers an oversize body with 413 as soon as the declared length exceeds the cap, so the
// giant payload is refused, not buffered. PSC_JSON_LIMIT can raise it for an unusual integration.
app.post('/api/sms/:key/incoming', slackLimit, express.urlencoded({extended:false,limit:'64kb',parameterLimit:100}), (req,res,next) => {
  const tenant=getTenantByEmbedKey(String(req.params.key || ''))
  if (!tenantOpen(tenant)) return res.status(404).send('Unknown shop')
  try {
    return withTenant(tenant.slug, () => {
      const s=getSettings(), p=req.body || {}
      // No Host-header fallback: use exactly the trusted URL shown in this shop's setup.
      const origin=String(process.env.PSC_PUBLIC_URL || '').replace(/\/$/,'') || learnedOriginFor(tenant)
      const url=origin+`/api/sms/${tenant.embed_key}/incoming`
      if (!origin || req.originalUrl.includes('?') || !verifyTwilio({token:s.twilio_token,url,params:p,signature:req.get('x-twilio-signature')})) return res.status(401).send('Invalid signature')
      if (!s.twilio_sid || p.AccountSid !== s.twilio_sid) return res.status(403).send('Wrong account')
      const sender=String(s.twilio_from || '')
      if (!sender || (sender.startsWith('MG') ? p.MessagingServiceSid !== sender : phoneKey(p.To)!==phoneKey(sender))) return res.status(403).send('Wrong receiving number')
      const result=ingestSms(p)
      if(!result.duplicate) broadcast(tenant.slug,'conversation',{contact_id:result.contact_id,channel:'sms'})
      return res.type('text/xml').send('<Response></Response>')
    })
  } catch(e) { if(e.status===400) return res.status(400).send(e.message); next(e) }
})

app.post('/webhooks/payments/:key/:provider', slackLimit, express.raw({type:'application/json',limit:'256kb'}), async (req,res) => {
  const tenant=AUTH_ENABLED ? getTenantByEmbedKey(String(req.params.key || '')) : null
  if(AUTH_ENABLED ? !tenantOpen(tenant) : !getSettings().payment_callback_key || req.params.key!==getSettings().payment_callback_key) return res.status(404).send('Unknown shop')
  if(!Buffer.isBuffer(req.body)) return res.status(415).send('Expected JSON')
  try {
    const receive=async () => {
      const s=getSettings(), provider=req.params.provider, raw=req.body
      const valid=provider==='stripe' ? verifyWebhook(raw.toString('utf8'),req.get('stripe-signature'),s.stripe_webhook_secret)
        : provider==='authorize_net' ? verifyAuthorizeWebhook(raw,req.get('x-anet-signature'),s.anet_signature_key) : false
      if(!valid) return res.status(401).send('Invalid signature')
      const event=JSON.parse(raw.toString('utf8'))
      if(provider==='stripe') {
        if(['refund.created','refund.updated','refund.failed'].includes(event.type)) {
          const result=await reconcileReversal('stripe',String(event.data?.object?.id || ''))
          return res.json({received:true,...result})
        }
        if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) return res.json({received:true,ignored:true})
        const sessionId=String(event.data?.object?.id || '')
        const gateway=isLite?'stripe_connect':'stripe'
        const {session,account}=await paymentEvidence(gateway,sessionId)
        acceptPaymentEvidence(gateway,session,account,sessionId)
      } else {
        if(['net.authorize.payment.refund.created','net.authorize.payment.void.created'].includes(event.eventType)) {
          const result=await reconcileReversal('authorize_net',String(event.payload?.id || ''))
          return res.json({received:true,...result})
        }
        if(!['net.authorize.payment.authcapture.created','net.authorize.payment.capture.created','net.authorize.payment.priorAuthCapture.created','net.authorize.payment.fraud.approved'].includes(event.eventType)) return res.json({received:true,ignored:true})
        const {session,account}=await paymentEvidence('authorize_net',event.payload?.id)
        acceptPaymentEvidence('authorize_net',session,account,session.transactionId)
      }
      return res.json({received:true})
    }
    await (tenant ? withTenant(tenant.slug,receive) : receive())
  } catch(e) { console.error('payment webhook:',e.message); if(!res.headersSent) res.status(503).json({error:'Payment confirmation needs a retry or manual reconciliation.'}) }
})

app.use(express.json({ limit: process.env.PSC_JSON_LIMIT || '1mb' }))

const upload = multer({
  limits: { fileSize: 40 * 1024 * 1024 },
  storage: multer.diskStorage({
    destination: UPLOADS,
    // The extension comes from the uploader's filename, so it is attacker-controlled: `a.png"onerror=x`
    // yields an extension carrying quotes and an event handler, which breaks out of any src attribute
    // that renders it unescaped. Keep only a short, plain alphanumeric extension.
    filename: (_req, file, cb) => {
      const raw = extname(file.originalname || '').toLowerCase()
      const ext = /^\.[a-z0-9]{1,8}$/.test(raw) ? raw : ''
      cb(null, `${Date.now()}-${crypto.randomBytes(16).toString('hex')}${ext}`)
    },
  }),
})
// CSV imports stay in memory (they're text, and we never keep the file) — a separate, smaller cap.
const uploadMem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } })

// Originals and the composed PNG stream to disk. Two saves at a time bound subsequent raster
// metadata inspection; nothing decodes pixels or renders artwork in the server process.
const mockupUpload = multer({
  limits: { fileSize: 16 * 1024 * 1024, files: 3, fields: 4, parts: 8, fieldSize: 8192, fieldNameSize: 40, fieldNestingDepth: 0, fieldArrayIndexLimit: 0 },
  storage: multer.diskStorage({ destination: UPLOADS, filename: (_req,file,cb) => {
    const ext = extname(file.originalname || '').toLowerCase()
    cb(null,`${Date.now()}-${crypto.randomBytes(16).toString('hex')}${/^\.[a-z0-9]{1,8}$/.test(ext) ? ext : ''}`)
  } }),
})
let activeMockupSaves = 0
const mockupSaveLimit = (req,res,next) => {
  if (activeMockupSaves >= 2) { res.setHeader('Retry-After','3'); return res.status(429).json({error:'Mockup saving is busy. Keep this draft and try again shortly.'}) }
  activeMockupSaves++
  let released = false
  const timer = setTimeout(() => { if (!res.headersSent) res.status(408).json({error:'The mockup upload timed out. Keep this draft and retry with a stable connection.'}); req.destroy() },60000)
  timer.unref?.()
  req.mockupWork = { processing: false, release() { if (released) return; released = true; clearTimeout(timer); activeMockupSaves-- } }
  const abandoned = () => {
    if (req.mockupWork.processing) return
    // For example, the shop database may become unavailable after multipart parsing. The save
    // route has not started, so none of these staged files can have acquired a database owner.
    for (const file of Object.values(req.files || {}).flat()) { try { unlinkSync(file.path) } catch { /* multer may already have removed it */ } }
    req.mockupWork.release()
  }
  res.once('finish',abandoned)
  res.once('close',abandoned)
  next()
}

/* ---------- helpers ---------- */

/**
 * Read a JSON blob column, with a fallback for anything unreadable.
 *
 * The `v == null` clause is load-bearing: a LEFT JOIN that misses hands back SQL NULL, and
 * `JSON.parse(null)` is `JSON.parse('null')`, which SUCCEEDS and returns null. So the fallback
 * never fired and the caller's `.filter` / `.map` threw. That is how the work ticket — the page
 * the press operator runs the job from — returned a bare 500 for every job with no estimate
 * behind it, including one in the shipped demo data. The two call sites that pass `null` as the
 * fallback are unaffected: null is what they wanted anyway.
 */
const parse = (s, fallback) => { try { const v = JSON.parse(s); return v == null ? fallback : v } catch { return fallback } }

/**
 * The largest piece count any single line or capacity question may carry. A million shirts in one
 * size cell is already three orders of magnitude past a real screen-print run; past that the
 * number is not an order, and it reaches the day-by-day scheduling loops in lib/capacity.mjs.
 */
const MAX_PIECES = 1_000_000
// node:sqlite refuses to bind undefined, an object, or an array, and surfaces it as
// "Provided value cannot be bound to SQLite parameter N" — a 500. Request bodies are external
// input, so an omitted field, or a client that sends {} or [] where a string is expected, must not
// crash the route. Coerce anything that isn't a usable scalar to a safe string before it is bound.
const str = (v, fallback = '') =>
  v == null ? fallback : typeof v === 'string' ? v : (typeof v === 'number' || typeof v === 'boolean') ? String(v) : fallback
// A due date is a calendar day. `jobs` was the one write path in the product that never said so —
// PUT /api/invoices/:id has checked the identical field since it was written — so it was the free
// text column an attacker reached for: a `staff` account POSTed `<img src=x onerror=…>` into it
// and the payload came back out of GET /api/contacts/:id, /api/dashboard and /api/followups, into
// five screens that render fmtDate() unescaped. The formatter no longer emits markup either; this
// closes the source so the value cannot exist in the column at all. Refuse rather than silently
// drop, because a date the shop typed and the app quietly discarded is worse than an error.
const realCalendarDate = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value
// A real day, not just the shape of one: the regex alone stored 2026-02-30, which sorts between
// real dates, never equals today, and prints as March 2 on every screen that parses it.
const badDate = (v) => v !== undefined && v !== null && String(v).trim() !== '' && !realCalendarDate(String(v).trim())
const BAD_DATE = { error: 'Due date must be a calendar date, as YYYY-MM-DD', code: 'bad_due_date' }
/**
 * A body field that must be text but arrived as an object or array. node:sqlite reads a bare
 * object as a named-parameter bag and `{}.trim` is not a function, so these were 500s. Numbers and
 * booleans are allowed — str() turns them into text, the way a form would have.
 */
const notText = (v) => v != null && typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean'
const textFieldError = (b, fields) => {
  const bad = fields.find((f) => notText(b?.[f]))
  return bad ? { error: `${bad} must be text`, code: 'invalid_field', field: bad } : null
}
/**
 * Resolve the customer a document is being raised for, or answer why not.
 *
 * `if (!b.contact_id)` is a truthiness check, and contact_id is a real foreign key on estimates,
 * jobs and opportunities — so an id that no longer resolves raised `FOREIGN KEY constraint
 * failed`, which wrap() turned into a bare 500 with no `code` and nothing the caller could act on.
 * Two ordinary paths reach it: a customer <select> rendered before someone else deleted that
 * customer (two tabs, or two people), and an integration posting an id it cached. The v1 API got
 * this exact refusal in round 4; the app's own create routes never did.
 */
const resolveContactId = (raw, res, verb) => {
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: `Pick a customer to ${verb} for.`, code: 'customer_required' })
    return null
  }
  if (!get('SELECT id FROM contacts WHERE id = ?', id)) {
    res.status(404).json({
      error: 'That customer no longer exists — they may have been deleted while this screen was open. Reload and pick again.',
      code: 'customer_not_found',
    })
    return null
  }
  return id
}
// HTML-escape for server-rendered customer-facing /p/ pages. Shop- and customer-entered strings
// (names, notes, item descriptions — some from PUBLIC lead/gang-sheet forms) must never reach the
// page as live markup, or a crafted name becomes stored XSS on the customer's proof/pay page.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
// The current tenant's slug (empty in single-tenant dev). Customer-facing links carry it so a
// proof/estimate link resolves to the right shop's isolated database.
const curSlug = () => tenantStore.getStore()?.slug || ''
// Which table each /p/ link kind lives in — see the share_key migration in lib/db.mjs.
const SHARE_TABLES = { estimate: 'estimates', pay: 'invoices', ticket: 'jobs', art: 'art_versions' }
// A row's own random key, or '' for a row created before that migration — '' reproduces the legacy
// token, so links already in customers' inboxes keep verifying. Without this the token was a pure
// function of a REUSABLE rowid, and a deleted quote's link opened the next customer's order.
const shareKey = (kind, id) => {
  const t = SHARE_TABLES[kind]
  if (!t) return ''
  try { return String(get(`SELECT share_key FROM ${t} WHERE id = ?`, Number(id))?.share_key || '') } catch { return '' }
}
// `key` lets a caller that ALREADY holds the row hand its share_key straight in. A list route
// selecting `a.*` has it in memory and was re-SELECTing it once per row: /api/art issued 39,906
// hidden single-row lookups for a column it had already fetched, 214ms of pure redundancy inside
// a 700ms synchronous block that stops every tenant on the box. Omit it and the lookup happens
// exactly as before; the token is byte-identical either way.
const token = (kind, id, slug = curSlug(), key) => {
  const k = key === undefined ? shareKey(kind, id) : String(key ?? '')
  return crypto.createHmac('sha256', SECRET).update(`${kind}:${id}:${slug}${k ? `:${k}` : ''}`).digest('hex').slice(0, 16)
}
const checkToken = (kind, id, k, slug = curSlug()) => {
  const want = Buffer.from(token(kind, id, slug))
  const got = Buffer.from(String(k || ''))
  return want.length === got.length && crypto.timingSafeEqual(want, got)
}
// Build a customer-facing share URL, carrying the shop slug when multi-tenant is on.
const shareUrl = (kind, id, key) => {
  const s = curSlug()
  return `/p/${kind}/${id}?k=${token(kind, id, s, key)}${s ? `&s=${s}` : ''}`
}
/**
 * A capability token for ONE uploaded file, bound to ONE shop.
 *
 * Uploaded art is customer property — unreleased logos, team rosters with player names, brand
 * assets under NDA — and it used to be served straight out of public/uploads by express.static,
 * which runs after the auth gate has already waved every non-/api path through. So a second
 * shop's signed-in owner, and an anonymous caller with no cookie at all, both fetched another
 * shop's proof: 200, full bytes. The database layer is airtight; this was the one surface where
 * tenants shared storage.
 *
 * Staff are resolved by their session like every other route. Customers have no session, so the
 * images on the server-rendered /p/ pages carry this instead — the same promise the page's own
 * ?k= makes, narrowed to a single filename. It is scoped to the shop, so it cannot be replayed
 * against another shop's file, and the handler re-checks that the shop still owns the file, so
 * deleting a proof really does take the artwork off the internet.
 */
const fileToken = (filename, slug = curSlug()) =>
  crypto.createHmac('sha256', SECRET).update(`file:${slug}:${filename}`).digest('hex').slice(0, 16)
/** The customer-facing URL for an uploaded file: the path, plus proof the shop handed it out. */
const uploadUrl = (filename, slug = curSlug()) => {
  const f = String(filename || '')
  return `/uploads/${encodeURIComponent(f)}?t=${fileToken(f, slug)}${slug ? `&s=${encodeURIComponent(slug)}` : ''}`
}
// Every amount this file prints — activity lines, emails, the public estimate and pay pages, the
// dashboard's "Collect $X from" — in the shop's own currency and locale (lib/db.mjs shopFormat,
// public/js/shared/format.js). Negatives read as -$40.00, not $-40.00 — discount credits appear on
// customer documents.
const money = (n) => shopFormat().money(n)

/**
 * Timestamps are stored as UTC "YYYY-MM-DD HH:MM:SS". Without the Z, JS parses them as
 * local time, which makes anything logged in the last few hours look like the future and
 * produces negative ages. Always parse them as UTC, and never report a negative age.
 */
const parseUtc = (s) => new Date(`${String(s).replace(' ', 'T')}${/[Z+]/.test(String(s).slice(-6)) ? '' : 'Z'}`)
const ageInDays = (s) => (s ? Math.max(0, Math.floor((Date.now() - parseUtc(s).getTime()) / 864e5)) : null)
// Unexpected throws only — routes with user-facing errors catch their own. Never hand the raw
// message to the client: it leaks internals ("rows.flatMap is not a function") and file paths.
const wrap = (fn) => async (req, res, next) => {
  try { await fn(req, res, next) } catch (e) { next(e) }
}

/** Run a DB function in the right tenant context after the request has ended (async delivery). */
const withSlugDb = (slug, fn) => (AUTH_ENABLED && slug ? withTenant(slug, fn) : fn())

/** Push a realtime event to the current shop's room (no-op when nobody's connected). */
const rtBroadcast = (type, data) => { try { broadcast(curSlug(), type, data) } catch (e) { console.error('rt:', e.message) } }

/**
 * Stamp an outbox row with its real delivery result, back in the shop's own database. Runs
 * after the request completes, so it re-enters the tenant context by slug.
 */
function markDelivery(slug, rowId, result) {
  if (!rowId) return
  // Best-effort bookkeeping that runs AFTER the response is sent. It must never throw: there is no
  // Express frame left to catch it, so a throw here becomes an unhandled rejection that (Node 22
  // default) exits the shared process and takes every tenant down. A locked/full/read-only DB is
  // enough to trigger it, so swallow everything.
  try {
    withSlugDb(slug, () => {
      run('UPDATE email_log SET delivered = ?, via = ?, delivery_error = ?, sending_at=NULL WHERE id = ?',
        result.delivered ? 1 : 0, result.via || 'logged', result.error || null, rowId)
    })
  } catch (e) { console.error('markDelivery:', e && e.message) }
}

/**
 * Renders a template, records it on the thread + outbox, and ACTUALLY sends it when the shop
 * has wired SMTP. With no credentials the message still records (tagged "logged"), so nothing
 * silently vanishes — the honesty rule, now with real delivery on top.
 */
/**
 * Where a link in an email may point when there is no request to read it from (a timed follow-up):
 * the operator's configured address, else the origin this shop's owner has signed in on.
 */
const mailOrigin = () => String(process.env.PSC_PUBLIC_URL || '').replace(/\/$/, '') || learnedOriginFor(tenantStore.getStore()?.tenant) || ''
/**
 * Every email about a document carries the link to it.
 *
 * Until 1.39 none did. "Estimate EST-1009 for $67.00 is attached and viewable at the link below"
 * went out with nothing attached and no link below: the share URL was returned to the shop's own
 * screen and never put in the message, so the customer could not view, approve or pay from the
 * email that asked them to. The link is resolved here, once, for every sender: a `{{link}}` in
 * the template is filled in, and a template without one (every shop's saved template, today) has
 * the link added on its own line above the sign-off.
 */
const withDocumentLink = (body, link) => {
  if (!link || body.includes(link)) return body
  const line = `View it here: ${link}`
  const sign = body.lastIndexOf('\n\n— ')
  return sign > 0 ? `${body.slice(0, sign)}\n\n${line}${body.slice(sign)}` : `${body.replace(/\s+$/, '')}\n\n${line}`
}
function queueEmail({ contact, subject, template, vars, kind, invoice_id=null, estimate_id=null, recipient_revision, deliver = true, origin = '' }) {
  const s = getSettings()
  const slug = curSlug()
  const base = String(origin || '').replace(/\/$/, '') || mailOrigin()
  const link = vars?.link || (base && estimate_id ? base + shareUrl('estimate', estimate_id) : base && invoice_id ? base + shareUrl('pay', invoice_id) : '')
  const {to,body,rowId}=tx(()=>{
  const type=invoice_id?'invoice':estimate_id?'estimate':null
  const doc=type?documentForRecipient(type,invoice_id || estimate_id):null
  if(doc && doc.contact_id!==contact?.id) throw Object.assign(new Error('Document customer changed. Reload before sending.'),{status:409,expose:true})
  const recipient=doc?documentRecipient(doc,type):{name:contact?.name || '',email:contact?.email || ''}
  if(doc && (recipient.blocked || (recipient_revision!==undefined && recipient_revision!==recipient.revision)))
    throw Object.assign(new Error(recipient.blocked || 'Document recipients changed. Create a fresh message.'),{status:409,expose:true,code:'recipient_review'})
  const merged = { ...vars, link, first_name: String(recipient.name).split(' ')[0], recipient_name:recipient.name, recipient_first_name:String(recipient.name).split(' ')[0] }
  const body = withDocumentLink(String(template || '').replace(/\{\{(\w+)\}\}/g, (_, k) => templateValue(k, merged, s)), kind === 'reply' || kind === 'chat' ? '' : link)
  const to = recipient.email
  const rowId = Number(run('INSERT INTO email_log (contact_id,to_email,subject,body,kind,via,created_at,invoice_id,estimate_id,recipient_name,recipient_revision,sending_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    contact?.id ?? null,to,subject,body,kind,deliver?'logged':'draft',now(),invoice_id,estimate_id,recipient.name,doc?recipient.revision:null,deliver&&to?now():null).lastInsertRowid)
  recordMessage({ contact_id: contact?.id, direction: 'out', channel: 'email', subject, body, kind,recipient_name:recipient.name,recipient_email:to })
  return {to,body,rowId}
  })
  if (deliver && to) sendEmail({ to, subject, body, settings: s }).then((r) => markDelivery(slug, rowId, r)).catch((e) => markDelivery(slug, rowId, { delivered: false, via: 'error', error: String(e.message) })).catch(() => {})
  return body
}

/** SMS: same path as email, delivered over Twilio when the shop has wired it. */
function queueSms({ contact, body, invoice_id=null, deliver = true }) {
  const s = getSettings()
  const slug = curSlug()
  const rowId = Number(run('INSERT INTO email_log (contact_id, to_email, subject, body, kind, via, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    contact?.id ?? null, contact?.phone ?? '', 'SMS', body, 'sms', deliver ? 'logged' : 'draft', now()).lastInsertRowid)
  if(invoice_id)run('UPDATE email_log SET invoice_id=? WHERE id=?',invoice_id,rowId)
  recordMessage({ contact_id: contact?.id, direction: 'out', channel: 'sms', subject: 'SMS', body, kind: 'sms' })
  const to = contact?.phone
  if (deliver && to) sendSms({ to, body, settings: s }).then((r) => markDelivery(slug, rowId, r)).catch((e) => markDelivery(slug, rowId, { delivered: false, via: 'error', error: String(e.message) })).catch(() => {})
  return body
}

// Injected into the automation engine so every side effect stays in this file. Automated
// customer messages respect the shop's follow-up mode: in Manual mode they still render and
// land in the outbox as drafts for a person to send, but nothing goes out on its own.
/**
 * Fire-and-forget webhook: SSRF-guarded delivery (lib/webhook.mjs) plus a timeline note on the
 * shop's own database. A webhook must never block or crash an automation, so this is detached.
 */
function fireWebhook(rawUrl, payload) {
  const slug = curSlug()
  deliverWebhook(rawUrl, payload).then((r) => {
    let host = rawUrl; try { host = new URL(r.url || rawUrl).host } catch { /* keep */ }
    try {
      withSlugDb(slug, () => logActivity('note', `Webhook ${r.ok ? 'delivered to' : 'FAILED to'} ${host}${r.error ? ` — ${String(r.error).slice(0, 80)}` : ''}`, {}))
    } catch (e) { console.error('markWebhook:', e && e.message) }
  }).catch(() => {})
}

const autoDeps = {
  fireWebhook,
  queueEmail: (o) => queueEmail({ ...o, deliver: getSettings().mode_followups !== 'manual' }),
  queueSms: (o) => queueSms({ ...o, deliver: getSettings().mode_followups !== 'manual' }),
}

/**
 * Fan an event out to the shop's webhook subscriptions (public API, Settings → Developers).
 * Separate from automation-rule webhooks: subscriptions get EVERY matching event, signed with
 * the subscription's secret, with delivery receipts and two retries (30s, 5m). Runs detached.
 */
function dispatchSubscriptions(event, data) {
  let subs
  try {
    subs = all('SELECT * FROM webhook_subscriptions WHERE active = 1')
      .filter((s) => s.events === '*' || String(s.events).split(',').map((x) => x.trim()).includes(event))
  } catch (e) { console.error('webhook subs:', e.message); return }
  if (!subs.length) return
  const slug = curSlug()
  const payload = { event, at: now(), data }
  for (const sub of subs) {
    const deliveryId = Number(run('INSERT INTO webhook_deliveries (subscription_id, event, payload, status, next_attempt_at) VALUES (?,?,?,?,?)',
      // Held 60s, like a retry's claim: stamped `now()` the row was already "due", and a tick landing
      // during the immediate attempt below sent the same delivery a second time.
      sub.id, event, JSON.stringify(payload), 'pending', new Date(Date.now() + 60_000).toISOString().replace('T', ' ').slice(0, 19)).lastInsertRowid)
    // One immediate attempt for responsiveness; every retry after that is owned by the tick drain
    // (retryDueWebhooks), which reads next_attempt_at from the row — so a restart mid-wait resumes
    // the retry instead of losing it. No in-process setTimeout to drop on a deploy.
    attemptWebhookDelivery(slug, { id: deliveryId, url: sub.url, secret: sub.secret, event, payload, attempts: 0 })
  }
}

// Backoff schedule by attempt number (0-indexed): first retry ~30s out, then 5 minutes. Capped at
// MAX_WEBHOOK_ATTEMPTS total tries, after which the delivery is 'failed' and stops.
const MAX_WEBHOOK_ATTEMPTS = 3
const webhookBackoffMs = (attempts) => (attempts <= 1 ? 30_000 : 300_000)

// Deliver once, record the outcome, and — on a retryable failure — stamp next_attempt_at so the
// tick can pick it up later. Runs after the response, so it must never throw into an empty stack.
function attemptWebhookDelivery(slug, d) {
  const n = (Number(d.attempts) || 0) + 1
  deliverWebhook(d.url, d.payload, { secret: d.secret, event: d.event }).then((r) => {
    try {
      withSlugDb(slug, () => {
        if (r.ok) {
          run("UPDATE webhook_deliveries SET status = 'delivered', attempts = ?, delivered_at = ?, last_error = NULL, next_attempt_at = NULL WHERE id = ?", n, now(), d.id)
        } else if (n < MAX_WEBHOOK_ATTEMPTS) {
          const next = new Date(Date.now() + webhookBackoffMs(n)).toISOString().replace('T', ' ').slice(0, 19)
          run("UPDATE webhook_deliveries SET status = 'retrying', attempts = ?, last_error = ?, next_attempt_at = ? WHERE id = ?", n, String(r.error || '').slice(0, 200), next, d.id)
        } else {
          run("UPDATE webhook_deliveries SET status = 'failed', attempts = ?, last_error = ?, next_attempt_at = NULL WHERE id = ?", n, String(r.error || '').slice(0, 200), d.id)
        }
      })
    } catch (e) { console.error('webhook delivery log:', e && e.message) }
  }).catch(() => {})
}

/**
 * Drain webhook deliveries whose retry time has come. This is the durable half of the retry:
 * dispatchSubscriptions does one immediate attempt, and everything after that is picked up here
 * from next_attempt_at — so a deploy or crash during a backoff wait resumes the retry rather than
 * stranding the delivery in 'retrying' forever. Rescues 'pending' rows too (a process that died
 * between the INSERT and the first attempt). Runs inside a tenant context, like the QBO drain.
 */
function retryDueWebhooks(limit = 20) {
  const due = all(
    `SELECT d.id, d.attempts, d.payload, s.url, s.secret, d.event
       FROM webhook_deliveries d JOIN webhook_subscriptions s ON s.id = d.subscription_id
      WHERE s.active = 1 AND d.status IN ('retrying', 'pending')
        AND (d.next_attempt_at IS NULL OR d.next_attempt_at <= ?)
        AND d.attempts < ?
      ORDER BY d.id LIMIT ?`,
    now(), MAX_WEBHOOK_ATTEMPTS, limit,
  )
  const slug = curSlug()
  for (const row of due) {
    // Claim it so two overlapping ticks can't double-send: bump next_attempt_at forward first.
    const hold = new Date(Date.now() + 60_000).toISOString().replace('T', ' ').slice(0, 19)
    run("UPDATE webhook_deliveries SET next_attempt_at = ? WHERE id = ?", hold, row.id)
    let payload
    try { payload = JSON.parse(row.payload) } catch { payload = { event: row.event } }
    attemptWebhookDelivery(slug, { id: row.id, url: row.url, secret: row.secret, event: row.event, payload, attempts: row.attempts })
  }
  return due.length
}

// Small, stable event payloads: ids + the human-facing numbers, never whole rows (a webhook
// body ends up in other systems' logs — keep money fields, drop notes/PII beyond the basics).
function subscriptionData(ctx) {
  const c = ctx || {}
  const out = {}
  if (c.contact) out.contact = { id: c.contact.id, name: c.contact.name, company: c.contact.company || '', email: c.contact.email || '' }
  if (c.estimate) out.estimate = { id: c.estimate.id, number: c.estimate.estimate_number, status: c.estimate.status, total: c.estimate.total }
  if (c.invoice) out.invoice = { id: c.invoice.id, number: c.invoice.invoice_number, status: c.invoice.status, amount_due: c.invoice.amount_due, amount_paid: c.invoice.amount_paid, due_date: c.invoice.due_date }
  if (c.job) out.job = { id: c.job.id, number: c.job.job_number, title: c.job.title, stage: c.job.stage, due_date: c.job.due_date }
  if (c.opportunity) out.opportunity = { id: c.opportunity.id, title: c.opportunity.title, stage: c.opportunity.stage, value: c.opportunity.value }
  if (c.days != null) out.days = c.days
  return out
}

const fireAuto = (trigger, ctx) => {
  if(ctx.invoice?.id && get('SELECT payment_review FROM invoices WHERE id=?',ctx.invoice.id)?.payment_review) return
  try { fire(trigger, ctx, autoDeps) } catch (e) { console.error('automation:', e.message) }
  try { dispatchSubscriptions(trigger, subscriptionData(ctx)) } catch (e) { console.error('webhook dispatch:', e.message) }
}

// AI-created contacts (receptionist, quick-quote/autopilot) create their rows inside lib/, which
// cannot import this file — they emit a signal through db.mjs instead. Wire it to the same
// automation dispatch the manual and API paths use, so a bot-captured lead gets the nurture drip.
onContactCreated((contact) => { try { fireAuto('contact.created', { contact }) } catch (e) { console.error('contact.created:', e && e.message) } })
// Every writer that wins or loses a deal goes through lib/pipeline.mjs setStage(), so this is the
// one place opportunity.won / opportunity.lost is turned into an automation and a webhook. It used
// to be fired inline by the hand-drag route only, which is not how deals are actually won —
// approving the quote is, and that path fired nothing at all.
onOpportunityStage(({ opportunity, stage }) => {
  try {
    fireAuto(`opportunity.${stage}`, {
      opportunity,
      contact: get('SELECT * FROM contacts WHERE id = ?', opportunity.contact_id),
      total: opportunity.value,
    })
  } catch (e) { console.error(`opportunity.${stage}:`, e && e.message) }
})
/* Stage moves made from lib/ (the assistant, workflow task completion) get the same three side
 * effects the board drag does: the job_scans timeline row, `job.stage` automations + webhooks, and
 * the realtime board push. Re-read, so a move that was rolled back (or already superseded) is
 * not announced. */
onJobStage(({ job_id, from, to, source, actor }) => {
  const job = get('SELECT * FROM jobs WHERE id = ?', job_id)
  if (!job || job.stage !== to) return
  orderFollowsJob(job)
  run('INSERT INTO job_scans (job_id, from_stage, to_stage, actor, source, created_at) VALUES (?,?,?,?,?,?)', job_id, from, to, actor || source, source, now())
  fireAuto('job.stage', { job, contact: get('SELECT * FROM contacts WHERE id = ?', job.contact_id) })
  rtBroadcast('board', { job_id, stage: to, from, actor: source })
})

/**
 * The one way invoice.paid is announced: the order card walks to Paid and the shop's automations
 * and webhook subscribers hear about it — once per time the invoice becomes paid.
 *
 * Every payment door used to fire it inline on `status flipped to paid AND no payment review`.
 * A review (a credit, a reversal, money that arrived after the checkout changed) is cleared later
 * by a manager, and nothing ran then — so an invoice settled under review stayed silent forever:
 * no thank-you, no webhook, and its order card never reached Paid. paid_notified_at is the latch:
 * stamped here atomically, cleared by syncInvoiceStatus when the invoice stops being paid, so the
 * review clearing announces a held-back payment and never repeats one that already went out.
 */
/* The other half of POST /api/invoices/:id/payments, for the doors that live in lib/ and cannot
 * import this file. Everything below the INSERT there happens here too, so a payment is the same
 * payment whichever door it came through: the order card walks forward, the shop's own
 * "Thank the customer when they pay" rule and every invoice.paid webhook subscriber fire once, and
 * the books are queued without anyone clicking. */
onPaymentRecorded(({ invoice_id }) => {
  const inv = get('SELECT * FROM invoices WHERE id = ?', invoice_id)
  if (!inv || inv.payment_review) return
  advanceOrder(inv.estimate_id, 'paid')   // money in — never backward; see advanceOrder
  announceInvoicePaid(inv.id)
  enqueueQbo(inv.id)
})
// announceInvoicePaid: see the note above onPaymentRecorded.
function announceInvoicePaid(invoiceId, effects = null) {
  const inv = get('SELECT * FROM invoices WHERE id = ?', invoiceId)
  if (!inv || inv.payment_review || inv.status !== 'paid') return false
  advanceOrder(inv.estimate_id, 'paid')
  if (!run('UPDATE invoices SET paid_notified_at = ? WHERE id = ? AND paid_notified_at IS NULL', now(), inv.id).changes) return false
  const announce = () => fireAuto('invoice.paid', { invoice: inv, contact: get('SELECT * FROM contacts WHERE id = ?', inv.contact_id), total: inv.amount_due })
  if (effects) effects.push(announce); else announce()
  return true
}

/* ================= AUTH & MULTI-TENANCY =================
 * When PSC_AUTH=1, every request is resolved to a logged-in shop and run inside that shop's
 * own isolated database. When it is unset (single-tenant dev), everything uses the default
 * database and the gate is a no-op — the existing local workflow is unchanged. */
const AUTH_ENABLED = process.env.PSC_AUTH === '1'

const parseCookies = (req) => {
  const out = {}
  ;(req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=')
    if (i <= 0) return
    const raw = p.slice(i + 1).trim()
    // decodeURIComponent THROWS on a malformed percent-escape ("%", "%zz", "%e0%a4"), and a cookie
    // is attacker-controlled — a browser or a curl can send any bytes. This runs on every request
    // before the auth gate, so one bad cookie 500'd every route, login included: a single
    // malformed value locked the user out of their own shop until they cleared site data. Decode
    // defensively and fall back to the raw value rather than taking down the request.
    let val = raw
    try { val = decodeURIComponent(raw) } catch { /* keep the raw bytes */ }
    out[p.slice(0, i).trim()] = val
  })
  return out
}
// Secure is keyed off the actual request protocol (works behind a TLS-terminating proxy via
// x-forwarded-proto), not the auth flag — so http://localhost testing works and prod stays secure.
const isHttps = (req) => req.secure || req.headers['x-forwarded-proto'] === 'https'
const setSessionCookie = (res, tok, req) =>
  res.setHeader('Set-Cookie', `psc_session=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 864e2}${isHttps(req) ? '; Secure' : ''}`)
const clearSessionCookie = (res) =>
  res.setHeader('Set-Cookie', 'psc_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0')

// Lower-cased path for gate decisions, so the gate never disagrees with the case-sensitive router
// about what counts as an /api/ route.
const gatePath = (req) => String(req.path || '').toLowerCase()
const isApiPath = (lp) => lp === '/api' || lp.startsWith('/api/')
// API paths that never require a logged-in shop.
const isPublicApi = (p) => p.startsWith('/api/auth/') || p.startsWith('/api/embed/') || p === '/api/capture' || /^\/api\/slack\/[^/]+\/(events|command)$/.test(p)

// Role hierarchy for gating. In single-tenant dev (no auth) every check passes as owner.
const hasRole = (req, min) => !AUTH_ENABLED || (ROLE_RANK[req.role] || 0) >= (ROLE_RANK[min] || 0)
const requireRole = (min) => (req, res, next) => hasRole(req, min) ? next() : res.status(403).json({ error: `This needs ${min} access.`, code: 'forbidden' })

// The gate. A valid session runs the request inside its shop's database via AsyncLocalStorage,
// with the signed-in member and their role attached for permission checks.
app.use((req, res, next) => {
  if (!AUTH_ENABLED) return next()
  const lp = gatePath(req)
  // A caller that sent an API key has told us which shop this request is for. A browser cookie
  // that happens to ride the same connection must never answer for it. The session branch below
  // ran first and returned, so a cookie silently overrode the key: an INVALID key returned 200, a
  // REVOKED key returned 200 — and revoking is a shop's only response to a leak — a key belonging
  // to a DIFFERENT shop was served (and written into) the cookie's shop, and the published 120/min
  // limiter never ran. Every integration built or debugged in a browser holds both.
  // Only a Bearer psc_… on /api/v1 suppresses the cookie; a plain cookie request to /api/v1 still
  // authenticates as the session with its real role, which is what requireRole() there depends on.
  if(/^Bearer\s+psc_agent_/i.test(req.headers.authorization || '') && !lp.startsWith('/api/v1/'))return res.status(403).json({error:'Agent keys can only use the public API.',code:'agent_scope_denied'})
  const bearer = lp.startsWith('/api/v1/') ? /^Bearer\s+(psc_\S+)$/i.exec(req.headers.authorization || '') : null
  const session = bearer ? null : getSession(parseCookies(req).psc_session)
  if (session) {
    const { tenant, member } = session
    req.tenant = tenant
    req.member = member
    req.role = member?.role || 'staff'
    res.once('finish', () => { if (usageEligible(req,res.statusCode)) usage.record(tenant.id,parseCookies(req).psc_session) })
    // A host an OWNER really signed in on is the only host we have any evidence for. Remember it,
    // so an emailed reset link never has to trust a Host header a stranger chose — trustedOrigin().
    if (req.role === 'owner' && req.method === 'GET') rememberPublicOrigin(req)
    // Soft paywall: once the trial lapses with no plan, block new work (writes) but keep read + billing open.
    const isWrite = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE'
    // Cross-site request forgery. The session cookie is SameSite=Lax, which stops other SITES but
    // not other ORIGINS of this site — any sibling subdomain could fire a body-less POST as the
    // signed-in owner (rotate the API key, disconnect payments). Every current browser labels a
    // request with Sec-Fetch-Site; a write that says it came from anywhere but this origin (or
    // from the user directly: 'none') is refused. Absent header = not a browser, and those callers
    // hold the cookie on purpose (the e2e gate, curl). Public endpoints never reach this branch
    // with authority that matters, and are exempt so an embed on a shop's own site keeps working.
    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase()
    if (isWrite && isApiPath(lp) && !isPublicApi(lp) && fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none')
      return res.status(403).json({ error: 'That request came from another site and was refused. Open the app and try again.', code: 'cross_site_request' })
    const exempt = lp.startsWith('/api/auth/') || lp.startsWith('/api/billing') || lp.startsWith('/api/admin/') || lp.startsWith('/api/onboarding') || lp.startsWith('/api/stripe/')
    if (isWrite && isApiPath(lp) && !exempt && billingState(tenant).locked) {
      return res.status(402).json({ error: 'Your free trial has ended — choose a plan to keep working.', code: 'payment_required' })
    }
    return tenantStore.run({ db: openTenantDb(tenant.slug), slug: tenant.slug, tenant }, () => next())
  }
  // Public REST API: Authorization: Bearer psc_live_… resolves the shop the same way a session
  // does — same store shape, same billing paywall — so every /api/v1 handler runs in the right
  // tenant database. Available on EVERY plan; the incumbents gate this behind their top tier.
  if (lp.startsWith('/api/v1/')) {
    const agent = bearer?.[1].startsWith('psc_agent_') ? agentAccess.resolve(bearer[1]) : null
    const tenant = agent?.tenant || (bearer && !bearer[1].startsWith('psc_agent_') ? getTenantByApiKey(bearer[1]) : null)
    if (!tenant) return res.status(401).json({ error: 'Provide your API key: Authorization: Bearer psc_live_…  (Settings → Developers)', code: 'invalid_api_key' })
    // Mirror the session rule: a lapsed shop can still READ (so an integration can export its own
    // data — the Data Freedom promise is worth nothing if a lapsed shop is locked out of it) but
    // cannot create new work until it subscribes.
    const isWriteReq = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE'
    if (isWriteReq && billingState(tenant).locked) return res.status(402).json({ error: 'This shop’s trial has ended — choose a plan to keep creating work. Reads still work so you can export.', code: 'payment_required' })
    const lim = apiV1RateLimit(tenant.id)
    if (lim) {
      res.setHeader('Retry-After', String(lim))
      res.setHeader('X-RateLimit-Limit', '120')
      res.setHeader('X-RateLimit-Remaining', '0')
      return res.status(429).json({ error: `Rate limit exceeded (120 requests/min). Retry in ${lim}s.`, code: 'rate_limited' })
    }
    req.tenant = tenant
    req.role = agent?.member.role || 'manager'
    if(agent){
      req.member=agent.member; req.agentKey=agent.key
      const scope=requiredAgentScope(req.method,lp)
      const auditPath=scope?lp:'/api/v1/(unrecognized)'
      res.once('finish',()=>{try{agentAccess.record(agent.key.id,req.method,auditPath,res.statusCode)}catch{console.error('Could not record agent API request audit')}})
      if(!scope || (scope!=='identity' && !agent.key.scopes.includes(scope)))return res.status(403).json({error:'This agent key does not have permission for this operation.',code:'agent_scope_denied',required_scope:scope})
    }
    req.apiKeyAuth = true
    return tenantStore.run({ db: openTenantDb(tenant.slug), slug: tenant.slug, tenant }, () => {
      if (!agent && getSettings().api_access === 'read' && !['GET','HEAD','OPTIONS'].includes(req.method)) return res.status(403).json({error:'This API key is read-only. An owner or manager can change access in Setup & connections.',code:'read_only_key'})
      return next()
    })
  }
  if (isApiPath(lp)) {
    if (isPublicApi(lp)) return next()
    return res.status(401).json({ error: 'Not signed in' })
  }
  return next() // the SPA shell, static assets, /login, /signup, /embed, /p/ serve themselves
})

// Published, honest rate limit for the public API: 120 req/min per shop, sliding minute window.
// Printavo's is 10 requests per 5 seconds on an unpublished-price tier; ours is on every plan.
const apiV1Hits = new Map()
function apiV1RateLimit(tenantId) {
  const now = Date.now()
  const hits = (apiV1Hits.get(tenantId) || []).filter((t) => now - t < 60_000)
  // Return the TRUE wait, so an obedient client's retry doesn't land inside the same window.
  if (hits.length >= 120) { apiV1Hits.set(tenantId, hits); return Math.max(1, Math.ceil((60_000 - (now - hits[0])) / 1000)) }
  hits.push(now)
  apiV1Hits.set(tenantId, hits)
  return 0
}
setInterval(() => {
  const now = Date.now()
  for (const [k, hits] of apiV1Hits) {
    const live = hits.filter((t) => now - t < 60_000)
    if (live.length) apiV1Hits.set(k, live)
    else apiV1Hits.delete(k)
  }
}, 120_000).unref()

/**
 * Re-enter the shop's database context after a multipart body has been parsed.
 *
 * The gate above establishes the tenant inside tenantStore.run(...), but multer consumes the
 * request stream and its completion callback fires from the socket's async resource — created
 * before that scope existed — so the store is gone by the time the route handler runs. Every query
 * then silently falls back to getDb()'s shared default database: CSV imports were written into a
 * pooled file the shop never reads back (it saw "created: N" and zero new customers), and art
 * uploads attached to whatever job happened to hold that id there. express.json is unaffected
 * because it is registered before the gate.
 *
 * Must sit AFTER the multer middleware and BEFORE the handler. Mirrors the gate's store shape.
 */
/**
 * Lite plan gate. In the Print Shop Control edition, the catalog and the pricing matrix are what the
 * $40 plan buys, so a Free shop's requests for them are refused with a 402 the client turns into an
 * upgrade prompt. Deliberately narrow: estimates, invoices, customers, payments and settings are
 * never gated, so a Free shop can always do the thing it signed up for — invoice and get paid.
 *
 * Registered after the auth gate (needs req.tenant) and before the routes it protects. No-ops
 * entirely in pro, where every plan includes these.
 */
// Feature gating removed 2026-08-21: one product, every feature, every shop. Kept as a pass-through
// so the middleware chain and its registration site stay intact (and so there is exactly one place
// a future gate would have to be re-argued). See lib/billing.mjs for the reasoning.
const litePlanGate = (_req, _res, next) => next()

const reTenant = (req, _res, next) => (
  AUTH_ENABLED && req.tenant
    ? tenantStore.run({ db: openTenantDb(req.tenant.slug), slug: req.tenant.slug, tenant: req.tenant }, () => next())
    : next()
)

app.use(litePlanGate)

/**
 * Liveness AND readiness. This answered `{ok:true}` unconditionally, which meant it stayed 200
 * while the database behind it was unopenable — and deploy/ship.sh now rolls a release back on
 * this endpoint, so a health check that cannot fail is a rollback that never fires. Touch the
 * database: a locked, missing or closed handle is exactly the failure a restart needs to catch.
 */
/**
 * Which code is actually answering.
 *
 * /health returned a bare {"ok":true} through 28 releases, and package.json still said 1.0.0. That
 * is not cosmetic: a deploy interrupted between the symlink flip and the service restart leaves
 * `current` pointing at the new release while the OLD process keeps serving, and every check in
 * the product agreed it had worked — verify-sync.sh said "in sync", check-drift.sh said "GitHub,
 * the app server and the website agree" and exited 0, `systemctl is-active` said active, and
 * /health said ok. Four green checks, none of which asked the RUNNING PROCESS what it was. The
 * migration then fired unattended at the next restart, hours later, and took 59 rows with it.
 *
 * `release` is read from the directory this file is executing out of, which is the one fact a
 * stale process cannot lie about — a symlink flip does not move a running process. ship.sh now
 * compares it against the release it just deployed and refuses to call the deploy done otherwise.
 */
const BUILD_ID = (() => {
  const dir = dirname(fileURLToPath(import.meta.url))
  let version = ''
  try { version = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version || '' } catch { /* not fatal */ }
  return { version, release: basename(dir), started_at: new Date().toISOString() }
})()

app.get('/health', (req, res) => {
  // A WRITE probe, not `SELECT 1`. On a full disk reads keep working while every write fails, so
  // the old read-only check answered {"ok":true} 200 while the shop could not save anything —
  // and this is the signal deploy/ship.sh polls to decide whether to roll back a release.
  const w = canWrite()
  if (!w.ok) {
    console.error('health:', w.detail)
    return res.status(503).json({ ok: false, error: w.error })
  }
  // ...and canWrite() with no tenant context probes the DEFAULT database, which in multi-tenant
  // mode holds no shop at all. A release whose migration threw on one shop's real data left that
  // shop 100% down — login succeeded, then every screen answered "Something went wrong on our
  // end." forever — while this endpoint answered {"ok":true} throughout, and ship.sh polls
  // exactly this to decide whether to roll back. The deploy was declared successful with the
  // shops dark. Answer for the databases that actually hold shops.
  //
  // …but that answer is for the DEPLOY GATE, and it is not the same question the platform's
  // liveness probe is asking. Dockerfile's HEALTHCHECK, fly.toml's [[http_service.checks]] and
  // render.yaml's healthCheckPath all poll this same URL to decide whether the CONTAINER is dead.
  // One shop's lost file is not a reason to take every other shop on the box out of the load
  // balancer — on Fly, with min_machines_running = 1, that is a total outage for shops whose data
  // is perfectly fine; on Render it is a restart loop into the same state, forever; and ship.sh's
  // own rollback poll then refuses to ship the release that would have fixed it.
  //
  // So split the two questions. Plain /health answers for the PROCESS and reports the dark shops
  // as `degraded` — visible, named, and still 200. /health?strict=1 answers for the SHOPS, and is
  // what deploy/ship.sh polls. Nothing about openTenantDb's refusal changes: a shop whose database
  // is missing still gets a 503 with the restore command on every one of its own requests, which
  // is the half that protects its books.
  // A slug that is no longer an active shop cannot hold the deploy gate down. deleteTenantFully
  // clears its own entry now, but /health is the thing that stops a release, so it does not take
  // that on trust: anything not in the live registry is filtered out here as well.
  const live = AUTH_ENABLED ? new Set(activeTenantSlugs()) : new Set()
  const broken = AUTH_ENABLED ? [...brokenTenants.keys()].filter((slug) => live.has(slug)) : []
  if (broken.length && String(req.query.strict || '') === '1') {
    return res.status(503).json({ ok: false, error: `${broken.length} shop database(s) unavailable`, shops: broken.slice(0, 20), ...BUILD_ID })
  }
  res.json(broken.length
    ? { ok: true, degraded: true, error: `${broken.length} shop database(s) unavailable`, shops: broken.slice(0, 20), ...BUILD_ID }
    : { ok: true, ...BUILD_ID })
})

/**
 * Login/signup rate limiter — a brute-force brake. In-memory sliding window keyed by client IP
 * (and, for login, the target email), so spraying passwords from one IP trips it. Successful
 * logins clear the counter. Single-process app, so a Map is enough; behind a proxy it honors
 * X-Forwarded-For's first hop.
 *
 * NOTE: because the key includes the IP, this alone does NOT stop one account being guessed from
 * many IPs — each host simply gets its own fresh bucket. loginBackoff() below closes that gap.
 */
const rlHits = new Map()
setInterval(() => { const now = Date.now(); for (const [k, v] of rlHits) if (now - v.first > v.win) rlHits.delete(k) }, 60_000).unref?.()
/**
 * The key is built from the caller's own request body, and it is RETAINED for the full 15-minute
 * window. Nothing bounded either half of that.
 *
 * Measured on a two-shop instance: 400 POSTs to /api/auth/login carrying a 900 KB `email` (under
 * the 1 MB JSON cap, so accepted) took the process from 81 MB to 516 MB of RSS in under four
 * seconds — and every one of the 400 answered 401, because a fresh email is a fresh bucket, so
 * `max: 12` never binds and nothing is ever rate limited. authMember() returns null before it
 * reaches scrypt, so the attacker is not CPU-bound either. deploy/fly.toml sizes the reference VM
 * at 512 MB: one anonymous host OOM-kills every shop on the box in about four seconds.
 *
 * Two bounds, because either alone is insufficient. RFC 5321 caps a real address at 254 octets,
 * so truncating costs nothing any legitimate caller can notice — but 254 bytes × unbounded keys
 * still grows without limit, so the map also refuses to admit a NEW key past a ceiling far above
 * any real install (50k distinct IP+email pairs inside one 15-minute window). Refusing is the
 * right direction to fail: it is a 429 that drains itself on the next prune, where the alternative
 * is a process death that takes every other shop with it.
 */
const RL_EMAIL_MAX = 254
const RL_MAX_KEYS = 50_000
// req.ip (with `trust proxy: 1`) is the real client as seen past exactly one proxy hop (nginx) —
// a client-supplied X-Forwarded-For can't spoof it. Reading the raw header's first entry could.
const clientIp = (req) => req.ip || req.socket?.remoteAddress || 'unknown'
// keyFn lets a route scope its bucket differently — login keys on the submitted email so one person
// fumbling their password can't lock out the rest of an office behind the same NAT IP, while the
// anonymous embed routes key on IP+shop since there is no email to key on.
function rateLimit({ windowMs = 15 * 60_000, max = 12, keyFn = null, message = null, bucket: fixedBucket = null } = {}) {
  return (req, res, next) => {
    // The bucket is the ROUTE PATTERN, never the concrete path. `req.path` carries whatever the
    // caller put in a path parameter and whatever trailing slash they felt like adding, and both
    // minted fresh buckets:
    //
    //  · `/api/auth/signup/` matches the same route (strict routing is off) but is a different
    //    req.path, so every limit in the product was exactly doubled by one keystroke.
    //  · the 60-per-hour outbound relay cap added to close the authenticated open relay is
    //    applied to `/api/conversations/:contactId/reply` — so it was a cap per CUSTOMER, not per
    //    member. POST /api/contacts has no role check, so a staff account made another contact
    //    with any external address and got another 60. Measured: 60 to contact 1 then 429, three
    //    to contact 2 immediately after on the same session, all 200. The cap never bound.
    //
    // Every rateLimit() in this file is route-level middleware, so req.route is always set by the
    // time this runs; baseUrl keeps two identically-named routes under different mounts apart.
    //
    // `bucket:` overrides that per-route default with one FIXED name shared across every route
    // that carries the same limiter. A capability spread over ten routes needs one allowance, not
    // ten: see outboundLimit below, where the per-route default silently multiplied the cap.
    const bucket = fixedBucket || `${req.baseUrl || ''}${req.route?.path || req.path.replace(/\/+$/, '')}`
    const key = keyFn ? `${bucket}:${keyFn(req)}` : `${bucket}:${clientIp(req)}:${String(req.body?.email || '').toLowerCase().slice(0, RL_EMAIL_MAX)}`
    const now = Date.now()
    let e = rlHits.get(key)
    if (!e && rlHits.size >= RL_MAX_KEYS) {
      // Past the ceiling and this key is new: something is minting buckets. Do not grow.
      return res.status(429).json({ error: 'Too many attempts. Try again shortly.', code: 'rate_limited' })
    }
    if (!e || now - e.first > windowMs) { e = { first: now, count: 0, win: windowMs }; rlHits.set(key, e) }
    e.count++
    if (e.count > max) {
      const retry = Math.ceil((e.first + windowMs - now) / 1000)
      res.setHeader('Retry-After', String(retry))
      return res.status(429).json({ error: message || `Too many attempts. Try again in ${Math.ceil(retry / 60)} minute(s).`, code: 'rate_limited' })
    }
    req._rlKey = key
    next()
  }
}
/**
 * Outbound customer mail and SMS, on the SHOP'S own SMTP and Twilio credentials.
 *
 * `POST /api/notify/test` carries a manager gate and a recipient allowlist, and its own comment
 * says why: "with a free-form `to` this was an authenticated open relay — any member could mail or
 * text arbitrary strangers from the shop's SMTP and Twilio accounts, on the shop's dime and its
 * sending reputation." The conversation reply routes are the same capability one door over, and
 * they had no gate of any kind. They send to a real contact row rather than a free-form address —
 * which is the reason they stay open to staff, because answering a customer is what staff do —
 * but POST /api/contacts is ungated too, so the recipient is still the sender's choice, the
 * subject and the body are wholly theirs, and it goes out From: the shop with the shop's SPF
 * alignment. Measured off the wire: one `staff` account sent "Your invoice is overdue — pay here"
 * to an arbitrary external address from the shop's real relay.
 *
 * Keyed per MEMBER, not per IP: the point is to bound what one signed-in account can send.
 *
 * It landed on 2 of the 12 routes with that capability, and the other ten were the loud ones:
 * `POST /api/contacts` (no role check) → `POST /api/estimates` → loop `POST /api/estimates/:id/nudge`
 * is a mail cannon at any address on earth from a STAFF account, From: the shop, with the shop's
 * SPF alignment — and on a shop with no SMTP of its own lib/notify.mjs relays it through the
 * PLATFORM's account, so it is the platform's reputation being spent. Same for /invoices/:id/send,
 * /art/:id/send, /mockups/:id/send, /reorders/:id/nudge, /invoices/:id/request-payment and
 * /outbox/:id/send.
 *
 * ONE bucket for the lot (`bucket: 'outbound'`). The per-route default would have handed the same
 * member twelve independent allowances, which is not a cap, it is a speed bump.
 *
 * Sharing the bucket means the ceiling has to cover the whole capability, not one route of it —
 * a shop mailing out a month of invoices does 100+ sends in a sitting, and the old per-route 60
 * would have turned this fix into a broken Send button. 300/hour is far above any person clicking
 * Send in a UI and far below anything worth calling a cannon, and a 429 here drains itself: the
 * message says so, and nothing is lost, because every one of these routes writes its outbox row
 * before it sends, so the message is sitting in Outbox waiting to be re-sent. `PSC_OUTBOUND_MAX`
 * moves it for an install that really does mail at volume.
 *
 * Deliberately NOT on `/api/notify/test`: that one is allowlisted to the shop's own address and
 * the caller's own sign-in email, so it cannot reach a stranger, and it is the diagnostic a shop
 * hammers while wiring SMTP up.
 */
const OUTBOUND_MAX = Math.max(1, Number(String(process.env.PSC_OUTBOUND_MAX ?? '').trim()) || 300)
const outboundLimit = rateLimit({
  windowMs: 60 * 60_000, max: OUTBOUND_MAX, bucket: 'outbound',
  keyFn: (req) => (req.tenant?.id ? `shop:${req.tenant.id}` : `member:${req.member?.id || clientIp(req)}`), // per SHOP: a per-member cap multiplied by every staff login the shop minted
  message: 'That is a lot of messages in one hour — give it a moment before sending more.',
})

// The embed chat is unauthenticated and the shop key is public (it sits in the widget script tag on
// the shop's own website), so anyone can call it. Each message runs a billed LLM call and writes a
// chat_sessions row, so without a cap one scraper can burn a shop's AI budget and grow its DB
// unbounded. Scoped per IP+shop so one abuser can't throttle a different shop's real visitors.
//
// The shop half of that key is the RESOLVED shop, not the string the caller sent — which is the
// mistake the comment three lines below already describes for signup and lead capture. On a
// single-tenant install (PSC_AUTH unset, which is the default for every self-hoster) embedRun
// does not validate ?shop= at all, so varying it minted a fresh bucket per request: 300 chat
// messages accepted from one IP against a designed ceiling of 180, up to 900 model calls billed
// to the shop's own API key. An unresolvable key shares one bucket, so hammering junk keys is
// throttled rather than free.
const embedBucketOf = (req) => {
  if (!AUTH_ENABLED) return 'single'  // one shop; a caller-chosen string must not mint buckets
  const raw = String(req.query.shop || req.body?.shop || req.query.s || '')
  const t = raw ? getTenantByEmbedKey(raw) : null
  return t ? t.slug : 'unknown'
}
const embedLimit = (max, message) => rateLimit({ windowMs: 15 * 60_000, max, message, keyFn: (req) => `${clientIp(req)}:${embedBucketOf(req)}` })
// Signup and lead capture also take an email, but there it is the *caller's* choice rather than a
// target account: mixing it into the key let one host mint an unlimited number of fresh buckets by
// varying the field, so those routes get a plain per-IP ceiling instead.
const ipLimit = (max) => rateLimit({ max, keyFn: clientIp })
const clearRateLimit = (req) => { if (req._rlKey) rlHits.delete(req._rlKey) }

/**
 * Account-wide login backoff — the half the per-IP limiter can't cover.
 *
 * rateLimit() keys on IP+email, so a password spray spread over a botnet gets a fresh 12 guesses
 * per host and never trips it. This tracks consecutive failures against the ACCOUNT, wherever they
 * come from, and makes each one after the fourth cost exponentially more waiting: 30s, 60s, 2m,
 * 4m… capped at 15 minutes.
 *
 * It is a delay, not a permanent lockout, and a correct password clears it instantly — so someone
 * who knows a victim's email can slow that account down but can never lock them out of their shop.
 * That promise is kept by WHERE the login route acts on this, not by this function: the backoff is
 * applied only after authMember() has refused the password. Checked before it, as it was until
 * round 23, the same guesser locked the owner out permanently and neither the reset link nor
 * `npm run admin -- reset-password` could lift it.
 * Counters live in memory: a restart forgives everyone, which is the safe direction to fail.
 */
const loginFails = new Map()
const FAIL_GRACE = 4          // honest typos shouldn't cost anything
const FAIL_CAP_MS = 15 * 60_000
setInterval(() => { const t = Date.now(); for (const [k, v] of loginFails) if (t - v.last > FAIL_CAP_MS) loginFails.delete(k) }, 60_000).unref?.()
// Same bound as the rate-limit key, and for the same reason: this is the caller's own string and
// it is held for 15 minutes. A real address cannot exceed 254 octets (RFC 5321).
const acctKey = (email) => String(email || '').trim().toLowerCase().slice(0, RL_EMAIL_MAX)

/** How much longer this account must wait, in seconds (0 = go ahead). */
function loginBackoff(email) {
  const e = loginFails.get(acctKey(email))
  if (!e || !e.until) return 0
  return Math.max(0, Math.ceil((e.until - Date.now()) / 1000))
}
function recordLoginFail(email) {
  const k = acctKey(email)
  if (!k) return
  // recordLoginFail runs on every 401, including an email that matches no account at all, so this
  // map is as caller-driven as rlHits is. Same ceiling, same reasoning.
  if (!loginFails.has(k) && loginFails.size >= RL_MAX_KEYS) return
  const e = loginFails.get(k) || { count: 0, until: 0, last: 0 }
  e.count++
  e.last = Date.now()
  if (e.count > FAIL_GRACE) e.until = e.last + Math.min(FAIL_CAP_MS, 30_000 * 2 ** (e.count - FAIL_GRACE - 1))
  loginFails.set(k, e)
}
const clearLoginFails = (email) => loginFails.delete(acctKey(email))

app.post('/api/auth/signup', ipLimit(6), wrap(async (req, res) => {
  if (!AUTH_ENABLED) return res.status(400).json({ error: 'Signups are disabled in single-tenant mode' })
  const b = req.body || {}
  // Honeypot: the form carries an off-screen "website" field no human can see or tab into, so
  // anything in it means a script filled every input on the page. Answer 200 with a plausible
  // shape and create nothing — a bot that gets a clean error learns to try again without it.
  if (String(b.website || '').trim()) {
    console.log('signup honeypot tripped from', clientIp(req))
    return res.json({ ok: true, slug: 'pending', shop_name: b.shop_name || '', onboarding: true })
  }
  // requireAdmin() grants the Control Room — the shop list, delete, suspend and one-click sign-in
  // as any shop — on one test: isAdminEmail(tenant.owner_email). tenants.owner_email is written in
  // exactly one place, createTenant(), reached from THIS unauthenticated form, and nothing
  // reserved the address. An operator sets PSC_ADMIN_EMAIL and restarts; the app is live from that
  // second and their own account does not exist until they register. Whoever signs up with it
  // first owns the platform. It is normally the support address printed on the operator's own
  // site, so it is not a guess. The operator makes their shop with `npm run admin -- create-shop`.
  if (isAdminEmail(b.owner_email || b.email)) {
    return res.status(403).json({ error: 'That address is reserved for this install\u2019s operator. Use another one.', code: 'reserved_email' })
  }
  try {
    const t = await createTenant({ shop_name: b.shop_name, owner_name: b.owner_name, owner_email: b.owner_email || b.email, password: b.password })
    // Bind the session to the owner's own member row. Left null it falls back to "first owner by
    // id" on every request — unrevocable by deleteMember, and it resolves to nobody (dropping the
    // founder to 'staff' mid-session) the day that owner is demoted.
    const owner = listMembers(t.id).find((m) => m.role === 'owner')
    setSessionCookie(res, createSession(t.id, owner?.id || null, 'member'), req)
    sendWelcomeEmail(t, trustedOrigin(req, t)) // fire-and-forget; delivers if platform SMTP is set
    res.json({ ok: true, slug: t.slug, shop_name: t.shop_name, onboarding: true })
  } catch (e) {
    // Only the app's OWN coded errors carry a message fit for a public, unauthenticated page.
    // Anything else is a raw thrown string — signup reached one from the filesystem and printed
    // `EACCES: permission denied, mkdir '/var/lib/printshopcrm/tenants/northside-threads'` to the
    // form, which hands the server's layout to anyone who can load it.
    const SAFE = ['dupe_email', 'weak_password', 'missing', 'reserved_email', 'retry', 'provisioning_failed']
    const status = e.code === 'dupe_email' ? 409 : e.code === 'provisioning_failed' ? 503 : 400
    res.status(status).json({
      error: SAFE.includes(e.code) ? e.message : 'We could not create your shop just now — please try again.',
      code: e.code || null,
    })
  }
}))

/**
 * Change your own password.
 *
 * There was previously no way to do this anywhere in the product, while the staff-invite email
 * instructed every new hire to "change your password from your profile". Emailed temporary
 * passwords were therefore permanent, and a forgotten owner password orphaned the whole shop.
 *
 * Requires the current password so a borrowed/stolen session can't lock the real owner out.
 */
app.post('/api/auth/password', rateLimit({ max: 10 }), wrap(async (req, res) => {
  if (!AUTH_ENABLED || !req.member) return res.status(401).json({ error: 'Sign in first.' })
  const cur = String(req.body?.current_password || '')
  const next = String(req.body?.new_password || '')
  if (!cur || !next) return res.status(400).json({ error: 'Enter your current password and a new one.' })
  if (next.length < MIN_PASSWORD) return res.status(400).json({ error: `Your new password needs at least ${MIN_PASSWORD} characters.` })
  if (!await verifyMemberPassword(req.member.id, cur)) return res.status(401).json({ error: "That current password isn't right." })
  await setMemberPassword(req.member.id, next)
  // Owners also carry a legacy hash on the tenant row; leaving it stale would keep the old
  // password working through authTenant.
  if (req.role === 'owner' && req.tenant) await setPassword(req.tenant.id, next)
  // setMemberPassword just signed out every session for this member, including this one. Mint a
  // fresh session for the device that made the change, so the person changing their password stays
  // signed in here while any other logged-in session — the one they are worried about — is dropped.
  setSessionCookie(res, createSession(req.member.tenant_id, req.member.id, 'member'), req)
  clearRateLimit(req)
  res.json({ ok: true })
}))

/**
 * Forgotten password — request a reset link.
 *
 * Always answers the same way whether or not the address has an account. Saying "no such user"
 * would turn this into a free membership check against any email list, and the shops on here are
 * exactly the audience a competitor would like to enumerate.
 *
 * Capped per-IP and per-address so it can't be used to flood someone's inbox.
 */
app.post('/api/auth/forgot', ipLimit(6), rateLimit({ max: 4 }), wrap((req, res) => {
  if (!AUTH_ENABLED) return res.status(400).json({ error: 'Password reset is unavailable in single-tenant mode' })
  const email = String(req.body?.email || '').trim()
  const generic = { ok: true, message: 'If that email has an account, a reset link is on its way.' }
  // Before promising a link, check that this install can send one at all. Reset mail goes out on
  // the SERVER's own mail — `platform: true` below, with no shop SMTP behind it — so on an install
  // with none of the three arrangements configured the answer is always "nothing will arrive", and
  // the owner sat waiting, retried, hit the 4/hour limit, and was locked out of a database sitting
  // on their own disk. The fix was logged to stdout, where someone running under systemd or Docker
  // will never see it.
  //
  // This is an install-wide fact, not a per-address one, so answering honestly reveals nothing
  // about whether the account exists — the enumeration guard below still stands.
  // Ask whether ANY route can deliver it, not whether one particular relay is wired up. Gating on
  // GoHighLevel alone refused installs whose SMTP_HOST/USER/PASS — the arrangement .env.example
  // documents — would have sent the mail, and then told the owner to fix it in a Settings card that
  // does not exist in this edition and would not have applied to reset mail if it did.
  if (!platformEmailDeliverable()) {
    return res.status(503).json({
      ok: false,
      error: 'This install has no email configured, so a reset link cannot be sent.',
      fix: `Whoever runs this server can set the password directly:\n  npm run admin -- reset-password ${email || '<your-email>'}\n\nReset mail goes out on the SERVER's own mail settings, not a shop's. To make this work next time set SMTP_HOST / SMTP_USER / SMTP_PASS (or PSC_POSTMARK_TOKEN, or PSC_RESEND_KEY) in the server's .env and restart — see .env.example.`,
    })
  }
  if (!email) return res.json(generic)
  let r = null
  try { r = createPasswordReset(email) } catch (e) { console.error('reset create:', e.message) }
  if (!r) return res.json(generic) // unknown address — identical response, nothing sent
  // NEVER build this from the raw Host header. The link carries a one-time token that sets the
  // account password, and Host is chosen by whoever sent the request — so `Host: evil.example`
  // mailed the real owner a working reset link pointing at the attacker, who then owned the shop.
  // trustedOrigin() prefers PSC_PUBLIC_URL and then the host an owner has actually signed in on,
  // and only falls back to this request's Host on an install where neither exists yet.
  const origin = trustedOrigin(req, r.tenant)
  const link = `${origin}/reset?token=${encodeURIComponent(r.token)}`
  const body = `Hi${r.member.name ? ' ' + r.member.name : ''},

Someone asked to reset the password for your ${BRAND_NAME} account (${r.member.email}).

Set a new password: ${link}

This link works once and expires in 60 minutes. If you didn't ask for it you can ignore this email — your password stays as it is.

— The ${BRAND_NAME} team`
  sendEmail({ to: r.member.email, toName: r.member.name, subject: `Reset your ${BRAND_NAME} password`, body, settings: { shop_name: BRAND_NAME }, platform: true })
    .then((d) => {
      if (d.delivered) return console.log('reset email sent via', d.via, 'to', r.member.email)
      // No mail configured — the user is staring at "a reset link is on its way" and nothing is
      // coming. Tell the operator, in the logs they can actually see, how to unlock the account.
      // The token itself is deliberately not logged: logs get shipped to aggregators, and the
      // offline command below is a better path anyway.
      console.warn(`reset email NOT delivered to ${r.member.email} — no mail is configured.${d.error ? ' (' + d.error + ')' : ''}`)
      console.warn(`  → unlock it from the server:  npm run admin -- reset-password ${r.member.email}`)
    })
    .catch((e) => console.error('reset email:', e.message))
  res.json(generic)
}))

/** Is this reset link still good? Lets /reset show "expired" instead of a form that will fail. */
app.get('/api/auth/reset', wrap((req, res) => {
  const found = checkPasswordReset(String(req.query.token || ''))
  res.json({ valid: !!found, email: found?.member?.email || null })
}))

/** Spend the token and set the new password. */
app.post('/api/auth/reset', ipLimit(10), wrap(async (req, res) => {
  if (!AUTH_ENABLED) return res.status(400).json({ error: 'Password reset is unavailable in single-tenant mode' })
  try {
    // Awaited: unawaited, this returned before the password was written and the detached write then
    // deleted the session minted two lines below, bouncing every reset back to the login form.
    const { member } = await consumePasswordReset(String(req.body?.token || ''), String(req.body?.password || ''))
    // Every old session for this member was just dropped, so sign them straight into a new one
    // rather than bouncing them to a login form with a password they only typed a second ago.
    setSessionCookie(res, createSession(member.tenant_id, member.id, 'member'), req)
    clearLoginFails(member.email) // the reset is proof enough; don't leave them in a backoff window
    res.json({ ok: true })
  } catch (e) {
    res.status(e.code === 'bad_token' ? 410 : 400).json({ error: e.message })
  }
}))

app.get('/reset', (_req, res) => res.type('html').send(authHtml()))

// CORS for the public capture endpoint — the marketing site (printshopcrm.com) is a different origin
// than this app (pro.printshopcrm.com), so the browser needs an explicit allow. Scoped to the two
// marketing origins and this one endpoint; nothing else on the app is cross-origin accessible.
const CAPTURE_ORIGINS = new Set(['https://printshopcrm.com', 'https://www.printshopcrm.com'])
function captureCors(req, res) {
  const origin = req.get('origin')
  if (origin && CAPTURE_ORIGINS.has(origin)) {
    res.set('Access-Control-Allow-Origin', origin)
    res.set('Vary', 'Origin')
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
  }
}
app.options('/api/capture', (req, res) => { captureCors(req, res); res.status(204).end() })

/**
 * Public lead capture from the marketing landing page. A visitor who isn't ready to create an
 * account yet leaves just an email; we save+tag them in GHL and send the trial link, so a landing
 * view is no longer a dead end. Never creates a tenant — that's what /signup is for.
 */
app.post('/api/capture', ipLimit(10), wrap(async (req, res) => {
  captureCors(req, res)
  const b = req.body || {}
  const email = String(b.email || '').trim().toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'A valid email is required' })
  try {
    const r = await captureLead({ email, name: b.name, shop: b.shop, source: b.source || 'landing' })
    if (!r.ok) return res.status(502).json({ error: 'Could not save right now — please try again' })
    // Enroll into the follow-up drip (day-0 was just sent by captureLead; the rest fires on schedule).
    try { enrollNurture({ email, name: b.name, shop: b.shop, source: b.source || 'landing' }, Date.now()) } catch (e) { console.error('nurture enroll:', e.message) }
    res.json({ ok: true, emailed: r.emailed })
  } catch (e) { res.status(502).json({ error: String(e.message || e).slice(0, 160) }) }
}))

// One-click unsubscribe from the nurture drip (CAN-SPAM). Public, GET so the email link just works.
app.get('/unsub', (req, res) => {
  try { stopNurtureByToken(String(req.query.t || '')) } catch { /* ignore — always confirm */ }
  res.set('Content-Type', 'text/html').send(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${SOURCE_FOOT_CSS}</style><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#0b1220;color:#e6edf3;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0"><div style="text-align:center;max-width:420px;padding:24px"><h1 style="font-size:20px;margin:0 0 8px">You're unsubscribed</h1><p style="color:#9aa4b2;line-height:1.6">You won't get any more PrintShopCRM emails. Changed your mind? You can always <a href="https://pro.printshopcrm.com/signup" style="color:#3ba">start a free trial</a>.</p></div>${sourceFooterHtml()}</body></html>`)
})

/**
 * Welcome a self-serve signup. Delivers via platform SMTP when configured (the shop is brand new
 * and has none of its own yet); silently no-ops otherwise, so a missing relay never breaks signup.
 * They're already logged in and dropped into the wizard, so this is a friendly confirmation.
 */
function sendWelcomeEmail(tenant, origin) {
  const to = tenant.owner_email
  // Edition-aware: lite ships as its own product (Print Shop Control), and its setup is one screen
  // with no distributor/AI/Stripe-key steps — promising those would send a new shop looking for
  // screens that its edition doesn't have.
  const setupLine = EDITION === 'lite'
    ? 'When you sign in, a one-screen setup asks for your shop name and logo, and your pricing is already built in. It takes about a minute.'
    : 'When you sign in, a short guided setup walks you through your pricing, your own Stripe and AI keys, distributor accounts, and importing your customers from a CSV. Every step is optional and you can finish it later.'
  const body = `Hi${tenant.owner_name ? ' ' + tenant.owner_name : ''},

Welcome to ${BRAND_NAME} — your ${tenant.shop_name} account is live and your 30-day free trial has started.

Sign in anytime: ${origin}/login
Your email: ${to}

${setupLine}

Anything you need, just reply.

— The ${BRAND_NAME} team`
  sendEmail({ to, toName: tenant.owner_name, subject: `Welcome to ${BRAND_NAME} — ${tenant.shop_name} is ready`, body, settings: { shop_name: BRAND_NAME }, platform: true })
    .then((r) => { if (!r.delivered) console.log('welcome email not delivered (no platform relay):', to, r.error || ''); else console.log('welcome email sent via', r.via, 'to', to) })
    .catch((e) => console.error('welcome email:', e.message))
}

/**
 * Email a newly-added staff member their own login. The owner set a temporary password when adding
 * them; we hand it to the person directly so the owner doesn't have to relay it, and nudge them to
 * change it on first sign-in. Platform mail (the shop may have no SMTP), so it routes via GHL.
 */
function sendStaffInviteEmail({ tenant, member, tempPassword, inviterName, origin }) {
  const to = member.email
  if (!to) return
  const roleWord = member.role === 'manager' ? 'a manager' : member.role === 'owner' ? 'an owner' : 'a team member'
  const body = `Hi${member.name ? ' ' + member.name : ''},

${inviterName ? inviterName + ' added you' : "You've been added"} to ${tenant.shop_name} on ${BRAND_NAME} as ${roleWord}.

SIGN IN
Web address: ${origin}/login
Email: ${to}
Temporary password: ${tempPassword}

Please sign in and change your password from your profile the first time you're in. If you weren't expecting this, you can ignore this email.`
  sendEmail({ to, toName: member.name, subject: `You've been added to ${tenant.shop_name} on ${BRAND_NAME}`, body, settings: { shop_name: BRAND_NAME }, platform: true })
    .then((r) => { if (!r.delivered) console.log('staff invite not delivered (no platform relay):', to, r.error || ''); else console.log('staff invite sent via', r.via, 'to', to) })
    .catch((e) => console.error('staff invite email:', e.message))
}

// The 12-per-window limit above is keyed on IP + email, so one address could try one password
// against every account it liked and never meet a 429. A second, wider ceiling on the IP alone.
const loginIpLimit = rateLimit({ max: 40, bucket: 'login-ip', keyFn: (req) => clientIp(req), message: 'Too many sign-in attempts from this connection. Wait a few minutes and try again.' })
app.post('/api/auth/login', loginIpLimit, rateLimit({ max: 12 }), wrap(async (req, res) => {
  const b = req.body || {}
  // The account-wide backoff is what a distributed spray runs into, since the per-IP window above
  // hands every new host its own budget. But it is read here and ACTED ON only below, after the
  // password has been checked — the order is the whole fix.
  //
  // Consulting it first meant the owner's own correct password was never evaluated once the
  // account was in backoff, which turned a delay into a permanent remote lockout. A sign-in
  // address is printed on every estimate a shop sends, so it is public; one wrong guess every 15
  // minutes is four requests an hour from one IP, inside rateLimit({max: 12}), and each one renews
  // a ceiling that therefore never lapses. Both documented escapes fail on a default self-host:
  // /api/auth/forgot 503s with no platform relay, and the fix that 503 body recommends —
  // `npm run admin -- reset-password` — writes control.db from a DIFFERENT PROCESS, so the
  // in-memory counter is untouched and the brand-new password comes back 429 as well. Only a
  // restart cleared it, and a restart needs a shell the shop owner does not have.
  //
  // Nothing about the brake changes for a guesser: every wrong password is still counted, still
  // answered 429 while the window is open, and still says nothing about whether the account
  // exists. The only behaviour that changes is that the person who actually knows the password is
  // no longer collateral. The cost is one scrypt per guess instead of zero, which the per-IP
  // limiter on this same route already bounds.
  const wait = loginBackoff(b.email)
  const r = await authMember(b.email, b.password)
  if (!r) {
    recordLoginFail(b.email)
    if (wait > 0) {
      res.setHeader('Retry-After', String(wait))
      return res.status(429).json({ error: `Too many failed sign-ins for this account. Try again in ${wait < 60 ? `${wait} seconds` : `${Math.ceil(wait / 60)} minute(s)`}.`, code: 'rate_limited' })
    }
    return res.status(401).json({ error: 'Wrong email or password' })
  }
  // The password was RIGHT. Do not count it as a failure — the account backoff is for guessing,
  // and a suspended owner retrying their own correct password used to walk straight into it on
  // top of being told the password was wrong. Name the real reason and who can lift it.
  if (r.blocked === 'member_disabled') {
    return res.status(403).json({
      error: 'Your access to this shop was turned off. Ask an owner to switch it back on in Settings → Staff & Logins.',
      code: 'member_disabled',
    })
  }
  if (r.blocked) {
    return res.status(403).json({
      error: `This shop's account is ${r.tenant.status}. Your password is correct — contact your provider to reopen it.`,
      code: 'tenant_suspended',
    })
  }
  clearRateLimit(req) // a correct login shouldn't count against the window
  clearLoginFails(b.email)
  setSessionCookie(res, createSession(r.tenant.id, r.member.id, 'member'), req)
  res.json({ ok: true, slug: r.tenant.slug, shop_name: r.tenant.shop_name, role: r.member.role })
}))

app.post('/api/auth/logout', wrap((req, res) => {
  deleteSession(parseCookies(req).psc_session)
  clearSessionCookie(res)
  res.json({ ok: true })
}))

app.get('/api/auth/me', wrap((req, res) => {
  if (!AUTH_ENABLED) return res.json({ authed: true, single_tenant: true, demo: process.env.PSC_DEMO === '1', shop_name: getSettings().shop_name, role: 'owner', can_manage: true, is_owner: true })
  if (!req.tenant) return res.json({ authed: false })
  const onboarding = parse(req.tenant.onboarding, {})
  res.json({
    authed: true, shop_name: req.tenant.shop_name, slug: req.tenant.slug, embed_key: req.tenant.embed_key,
    onboarding_done: !!onboarding.done, is_admin: isAdminEmail(req.tenant.owner_email),
    billing: billingState(req.tenant),
    // Who's signed in + what they may do — the client hides controls it isn't allowed to use.
    member: req.member ? { name: req.member.name, email: req.member.email, role: req.member.role } : null,
    role: req.role, is_owner: req.role === 'owner', can_manage: hasRole(req, 'manager'),
    // The department queue this member opens to. Boot used to fetch the whole /api/production
    // queue on every cold load only to read this one field.
    preferred_department: req.member ? (get('SELECT department FROM production_preferences WHERE member_id=?', req.member.id)?.department || '') : '',
  })
}))

// Owner-only and shape-limited: this row lives in the control db every shop shares, and it used to
// take any staff member's whole request body (900 KB was accepted) and replace the owner's answers.
app.post('/api/auth/onboarding', requireRole('owner'), wrap((req, res) => {
  const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const kept = {}
  for (const [k, v] of Object.entries(b).slice(0, 40)) {
    if (!/^[a-z0-9_]{1,40}$/i.test(k)) continue
    if (v === null || typeof v === 'boolean' || typeof v === 'number') kept[k] = v
    else if (typeof v === 'string') kept[k] = v.slice(0, 2000)
  }
  if (JSON.stringify(kept).length > 16384) return res.status(413).json({ error: 'Onboarding answers are too large.' })
  if (req.tenant) saveOnboarding(req.tenant.id, { ...kept, done: true })
  res.json({ ok: true })
}))

app.get(['/login', '/signup'], (_req, res) => res.type('html').send(authHtml()))

/* ---- AI-assisted onboarding ---- */

/** The welcome screen's state: shop name, guided-setup steps + progress, and the embed snippet key. */
app.get('/api/onboarding', wrap((req, res) => {
  const s = getSettings()
  const ctx = {
    stripeOn: paymentsReady(s),
    // The 'cli' provider runs on the platform's own OAuth'd Claude binary, so lib/ai.mjs only
    // honours it in single-tenant mode. Counting it as "connected" in production would tick the
    // onboarding checklist for a shop whose AI calls will actually be refused.
    aiOn: !!String(s.ai_api_key || '').trim() || (s.ai_provider === 'cli' && !AUTH_ENABLED),
    suppliersOn: supplierStatus(s).connected,
    customers: get('SELECT COUNT(*) AS n FROM contacts').n,
  }
  res.json({
    shop_name: s.shop_name,
    embed_key: req.tenant ? req.tenant.embed_key : '',
    checklist: onboardingChecklist(s),      // kept for any older client
    onboarding: onboardingSteps(s, ctx),    // the wizard's step list + progress
    service_defaults: SERVICE_DEFAULTS,
    service_pricing: parse(s.service_pricing, {}),
    // Current values the wizard prefills from (secrets stay redacted — only *_set flags leak).
    settings: publicSettings(),
  })
}))

/** Record a wizard step as done/skipped so setup can be resumed later. Merges into the progress map. */
app.post('/api/onboarding/step', wrap((req, res) => {
  const { key, status } = req.body || {}
  if (!key) return res.status(400).json({ error: 'Missing step key' })
  const prog = parse(getSettings().onboarding_progress, {})
  prog[String(key)] = status === 'done' ? 'done' : 'skipped'
  setSetting('onboarding_progress', JSON.stringify(prog))
  res.json({ ok: true, progress: prog })
}))

/** Save the shop's per-service pricing rules (multipliers vs. a screen-print base of 1.0). */
app.put('/api/onboarding/service-pricing', requireRole('manager'), wrap((req, res) => {
  const clean = {}
  for (const [k, v] of Object.entries(req.body || {})) {
    const n = Number(v)
    if (SERVICE_DEFAULTS[k] != null && n > 0 && n < 20) clean[k] = Math.round(n * 100) / 100
  }
  setSetting('service_pricing', JSON.stringify(clean))
  res.json({ ok: true, service_pricing: clean })
}))

/**
 * "Tell us about your shop" → configure settings from one plain-English description.
 * Deterministic parse; only sets values it actually finds; returns exactly what changed so the
 * owner can see it and edit anything in Settings. This is the "just say it" path — the manual
 * path (Settings) is always there and never limited.
 */
app.post('/api/onboarding/configure', requireRole('manager'), wrap((req, res) => {
  const { settings, applied, methods } = parseShopProfile((req.body || {}).description)
  for (const [k, v] of Object.entries(settings)) setSetting(k, v)
  res.json({ applied, methods, changed: Object.keys(settings).length })
}))

/* ---- subscription billing (shops pay PrintShopCRM) ---- */

// Public checkout destinations only; no shop data, payment calls or billing state changes.
app.get('/api/project-support', (_req,res) => {
  res.setHeader('Cache-Control','private, no-store')
  res.json(projectSupportConfig())
})

app.get('/api/billing', wrap((req, res) => {
  // `order` drives what the billing page renders: one plan, everything included. PLANS still
  // carries the retired tier ids so an existing tenant row's plan_tier resolves to a name.
  res.setHeader('Cache-Control','private, no-store')
  res.json({ live: billingLive(), plans: PLANS, order: PLAN_ORDER, can_manage: hasRole(req,'owner'),
    has_subscription: !!req.tenant?.stripe_subscription_id, state: req.tenant ? billingState(req.tenant) : null,
    hosting_checkout: req.tenant && hasRole(req,'owner') ? hostingCheckouts.status(req.tenant.id) : null })
}))

// Only locally defined errors reach the browser. A raw provider or database error must never
// expose credentials, payment URLs or another shop's data through either logs or this response.
const hostingActionError = (res,error) => {
  if(error?.hostingSafe === true && Number.isInteger(error.status) && error.status >= 400 && error.status <= 599) {
    if(error.status === 503) res.setHeader('Retry-After','10')
    return res.status(error.status).json({error:error.message,code:error.code})
  }
  console.error('hosting checkout: request failed')
  res.setHeader('Retry-After','10')
  return res.status(503).json({error:'Could not verify hosting checkout. Check its status before starting another payment.',code:'hosting_checkout_unavailable'})
}
const hostingActionResult = (res,result) => {
  res.setHeader('Cache-Control','private, no-store')
  return res.json({...result,url:result.intent?.url || null})
}

/** Start or resume the shop's one recorded hosting checkout. Owner-only. */
app.post('/api/billing/checkout', requireRole('owner'), async (req, res) => {
  try {
    if (!req.tenant) return res.status(401).json({ error: 'Not signed in' })
    if (!billingLive()) return res.status(503).json({ error: 'Billing is not live yet — the owner needs to connect the platform Stripe.' })
    const b = req.body || {}
    if (!PLAN_ORDER.includes(b.plan)) return res.status(400).json({error:'Choose the current managed hosting plan.',code:'hosting_plan_unavailable'})
    if (b.interval != null && !['month','year'].includes(b.interval)) return res.status(400).json({error:'Choose monthly or annual hosting.',code:'hosting_interval_invalid'})
    if (req.tenant.stripe_subscription_id && !['canceled','incomplete_expired'].includes(req.tenant.subscription_status)) {
      return res.status(409).json({error:'This shop already has a hosting subscription. Use Manage hosting to update or cancel it.',code:'hosting_subscription_exists'})
    }
    hostingActionResult(res,await hostingCheckouts.start({tenantId:req.tenant.id,plan:b.plan,interval:b.interval || 'month',origin:trustedOrigin(req)}))
  } catch(error) { hostingActionError(res,error) }
})

app.post('/api/billing/checkout/reconcile', requireRole('owner'), async (req,res) => {
  try {
    if(!req.tenant) return res.status(401).json({error:'Not signed in'})
    const sessionId=req.body?.session_id
    if(sessionId != null && (typeof sessionId !== 'string' || /\s/.test(sessionId) || !/^cs_[A-Za-z0-9_]{1,200}$/.test(sessionId))) return res.status(400).json({error:'Enter the Checkout Session ID from Stripe.',code:'hosting_session_invalid'})
    hostingActionResult(res,await hostingCheckouts.reconcile({tenantId:req.tenant.id,...(sessionId?{sessionId}:{})}))
  } catch(error) { hostingActionError(res,error) }
})

app.post('/api/billing/checkout/expire', requireRole('owner'), async (req,res) => {
  try {
    if(!req.tenant) return res.status(401).json({error:'Not signed in'})
    hostingActionResult(res,await hostingCheckouts.expire({tenantId:req.tenant.id}))
  } catch(error) { hostingActionError(res,error) }
})

/**
 * Switch to the Free plan. There is nothing to charge, so this never touches Stripe — it just marks
 * the shop active on 'free', which billingState() treats as a never-locking plan (the platform earns
 * on the 4% payment fee instead of a subscription). Owner-only.
 *
 * A shop with a live paid subscription is sent to the Stripe portal instead: silently flipping them
 * to free here would leave Stripe still billing them $40 while the app said the plan was free.
 */
app.post('/api/billing/free', requireRole('owner'), wrap((req, res) => {
  if (!req.tenant) return res.status(401).json({ error: 'Not signed in' })
  // There is no free tier to switch to any more — one plan, everything included. Kept so an old
  // client build gets a clear answer instead of a confusing 404 from the SPA fallback.
  if (!LITE_PLAN_ORDER.includes('free')) return res.status(410).json({ error: 'PrintShopCRM is one plan with every feature — there is no separate Free tier to switch to.', code: 'plan_retired' })
  const st = billingState(req.tenant)
  if (st.subscribed && st.plan && st.plan !== 'free') {
    return res.status(409).json({ error: 'You have a paid subscription — cancel it from Manage subscription first, then switch to Free.', code: 'has_subscription' })
  }
  setSubscription(req.tenant.id, { plan: 'free', status: 'active' })
  res.json({ ok: true, plan: 'free' })
}))

/** Stripe billing portal so a subscribed shop can manage or cancel. Owner-only. */
app.post('/api/billing/portal', requireRole('owner'), async (req, res) => {
  try {
    if(!billingLive()) return res.status(503).json({error:'Hosting billing is not connected.'})
    const st = req.tenant ? billingState(req.tenant) : null
    if (!st?.stripe_customer_id) return res.status(400).json({ error: 'No subscription on file yet' })
    const origin = trustedOrigin(req)
    const { url } = await createBillingPortal({ customerId: st.stripe_customer_id, origin })
    res.json({ url })
  } catch {
    console.error('hosting portal: request failed')
    res.status(503).json({error:'Could not open hosting management. Try again shortly or contact the server operator.'})
  }
})

/* ---- platform admin: connect the owner's Stripe (owner-only, key never sent back) ---- */

const requireAdmin = (req, res) => {
  // Platform-admin config (the owner's Stripe) requires BOTH the admin shop AND that the signed-in
  // member is that shop's owner — not merely any staff/manager of the admin shop.
  if (!req.tenant || !isAdminEmail(req.tenant.owner_email) || !hasRole(req, 'owner')) { res.status(403).json({ error: 'Admins only' }); return false }
  return true
}

app.get('/api/admin/billing', wrap((req, res) => {
  if (!requireAdmin(req, res)) return
  res.json({ is_admin: true, live: billingLive(), webhook_set: !!webhookSecret(), hosting_checkouts:hostingCheckouts.health() })
}))

app.post('/api/admin/billing', wrap((req, res) => {
  if (!requireAdmin(req, res)) return
  const b = req.body || {}
  const cfg = {}
  if (typeof b.platform_secret === 'string' && b.platform_secret.trim()) cfg.platform_secret = b.platform_secret.trim()
  if (typeof b.webhook_secret === 'string') cfg.webhook_secret = b.webhook_secret.trim()
  setPlatformConfig(cfg)
  setPlatformCredentials({ secret: cfg.platform_secret, webhookSecret: cfg.webhook_secret })
  res.json({ ok: true, live: billingLive(), webhook_set: !!webhookSecret() })
}))

/* ---- platform admin: the control room for every shop on this deployment (admin-owner only) ---- */

app.get('/api/admin/usage', wrap((req,res) => {
  if (!requireAdmin(req,res)) return
  res.json(usage.report(listTenantsAdmin()))
}))
app.post('/api/admin/shops/:id/classification', wrap((req,res) => {
  if (!requireAdmin(req,res)) return
  const id=Number(req.params.id),kind=req.body?.kind
  if (!Number.isSafeInteger(id) || !getTenantById(id)) return res.status(404).json({error:'Shop not found.'})
  if (!USAGE_KINDS.includes(kind)) return res.status(400).json({error:'Choose a valid account classification.'})
  try { usage.classify(id,kind);res.json({ok:true}) }
  catch { res.status(503).json({error:'Usage measurement unavailable. Classification was not saved.'}) }
}))

app.get('/api/admin/shops', wrap((req, res) => {
  if (!requireAdmin(req, res)) return
  res.json({ shops: listTenantsAdmin(), admin_email: (process.env.PSC_ADMIN_EMAIL || '').toLowerCase() })
}))

app.get('/api/admin/shops/:id/hosting', wrap((req,res) => {
  if(!requireAdmin(req,res)) return
  const tenant=getTenantById(Number(req.params.id))
  if(!tenant) return res.status(404).json({error:'Shop not found.'})
  res.json({state:billingState(tenant),...hostingCheckouts.status(tenant.id)})
}))

app.post('/api/admin/hosting-checkout/resolve', async (req,res) => {
  if(!requireAdmin(req,res)) return
  try {
    const b=req.body || {}
    if(!Number.isSafeInteger(b.tenant_id) || b.tenant_id < 1 || typeof b.anomaly_id !== 'string' || b.anomaly_id.length !== 64 || !/^[a-f0-9]{64}$/.test(b.anomaly_id)
        || typeof b.note !== 'string' || !b.note.trim() || b.note.length > 1000) return res.status(400).json({error:'Choose a payment review and enter what you checked (up to 1,000 characters).',code:'hosting_review_invalid'})
    hostingActionResult(res,await hostingCheckouts.resolveAnomaly({tenantId:b.tenant_id,anomalyId:b.anomaly_id,note:b.note.trim()}))
  } catch(error) { hostingActionError(res,error) }
})

app.post('/api/admin/hosting-verification/reconcile', async (req,res) => {
  if(!requireAdmin(req,res)) return
  try {
    const b=req.body || {}
    if(!Number.isSafeInteger(b.tenant_id) || b.tenant_id < 1 || typeof b.verification_id !== 'string' || !/^[a-f0-9]{64}$/.test(b.verification_id)) {
      return res.status(400).json({error:'Choose a saved hosting payment to check.',code:'hosting_verification_invalid'})
    }
    hostingActionResult(res,await hostingCheckouts.reconcileVerification({tenantId:b.tenant_id,verificationId:b.verification_id},processPlatformSubscriptionEvent))
  } catch(error) { hostingActionError(res,error) }
})

// Create a client's shop for them (the hands-on onboarding Stan does) — returns the temp password
// once so it can be handed off. Never emails it from here; the admin shares it directly.
app.post('/api/admin/shops', wrap(async (req, res) => {
  if (!requireAdmin(req, res)) return
  const b = req.body || {}
  // A shop OWNER's login, and the one credential in the product that did not come from the CSPRNG:
  // sessions, API keys, reset tokens and webhook secrets all use crypto.randomBytes. Math.random
  // is seeded per process and predictable from a handful of observed draws, and this endpoint hands
  // the result back in a response an operator then reads out.
  // It was also intermittently WRONG: Math.random().toString(36) drops trailing zeros, so a draw
  // like 0.5 renders "0.i" and .slice(2, 6) yields one character. Two short draws put the password
  // under MIN_PASSWORD, so createTenant threw weak_password and the operator got
  // "400 Password must be at least 8 characters" for a password they never typed. base64url is a
  // fixed length, so that cannot happen.
  const password = String(b.password || '').trim() || `${crypto.randomBytes(4).toString('base64url')}-${crypto.randomBytes(6).toString('base64url')}`
  try {
    const t = await createTenant({ shop_name: b.shop_name, owner_name: b.owner_name, owner_email: b.owner_email, password })
    logActivity('admin', `Admin created shop ${t.shop_name} (${b.owner_email})`)
    res.json({ ok: true, shop: { id: t.id, slug: t.slug, shop_name: t.shop_name, owner_email: t.owner_email }, password })
  } catch (e) { res.status(e.code === 'dupe_email' ? 409 : 400).json({ error: e.message }) }
}))

app.post('/api/admin/shops/:id/status', wrap((req, res) => {
  if (!requireAdmin(req, res)) return
  if (+req.params.id === req.tenant?.id) return res.status(400).json({ error: "You can't suspend your own admin account." })
  res.json({ ok: true, tenant: tenantPublic(setTenantStatus(+req.params.id, req.body?.status)) })
}))

// Fixed public messages keep provider diagnostics out of an irreversible account operation.
const hostingDeletionErrors = Object.freeze({
  hosting_deletion_active: [409, 'Hosting is still active. End the recorded subscriptions in Stripe, then retry deleting this shop.'],
  hosting_deletion_review: [409, 'Hosting payment history needs review before this shop can be deleted. Open Hosting to review its saved payments.'],
  hosting_deletion_busy: [503, 'A hosting operation is already in progress. Wait for it to finish, then retry deleting this shop.'],
  hosting_deletion_unavailable: [503, 'Could not verify that hosting has ended. The shop has been kept. Check the billing connection and retry.'],
  hosting_deletion_changed: [409, 'Hosting changed during verification. The shop has been kept. Review its current hosting status, then retry.'],
  hosting_deletion_verification_required: [409, 'Verify that hosting has ended before deleting this shop.'],
  import_in_progress: [409, 'This shop has an import in progress. Try deleting it after the import finishes.'],
})

app.delete('/api/admin/shops/:id', wrap(async (req, res) => {
  if (!requireAdmin(req, res)) return
  const tenantId = Number(req.params.id)
  if (!Number.isSafeInteger(tenantId) || tenantId <= 0) return res.status(400).json({ error: 'Choose a valid shop.' })
  if (tenantId === req.tenant?.id) return res.status(400).json({ error: "You can't delete your own admin account here." })
  let r
  try { r = await deleteTenantWithHostingCheck(tenantId) }
  catch (error) {
    const known = Object.hasOwn(hostingDeletionErrors, error?.code)
    const code = known ? error.code : 'hosting_deletion_unavailable'
    const [status, safeMessage] = hostingDeletionErrors[code]
    const message = known ? safeMessage : 'Could not confirm the deletion result. Refresh the shop list and review hosting before retrying.'
    if (status === 503) res.setHeader('Retry-After', '10')
    return res.status(status).json({ error: message, code })
  }
  if (!r) return res.status(404).json({ error: 'No such shop.' })
  // The removal of the DATA is reported separately from the removal of the shop, because they can
  // and do come apart — and when they do, the next shop to take that slug used to inherit the old
  // one's books. Say so on the screen; the operator is the only person who can move the directory.
  res.json({
    ok: true,
    dataRemoved: r.dataRemoved,
    ...(r.dataRemoved ? {} : {
      warning: `The shop was removed, but its database is still on disk at ${r.path} (${r.error}). Move or delete that directory before the name "${r.slug}" is used again.`,
    }),
  })
}))

// Sign in as a client to help them set up. Swaps the current session for one on the target shop
// (its owner). The admin signs back into their own account normally afterward.
app.post('/api/admin/shops/:id/signin', wrap((req, res) => {
  if (!requireAdmin(req, res)) return
  const t = getTenantById(+req.params.id)
  if (!t) return res.status(404).json({ error: 'No such shop' })
  if (t.status !== 'active') return res.status(400).json({ error: 'Reactivate the shop before signing in as it.' })
  deleteSession(parseCookies(req).psc_session)
  /**
   * Bound to the shop's owner, not left with a null member.
   *
   * A null member_id resolves to the first owner and answers `role owner` — but it is invisible
   * to every `DELETE FROM sessions WHERE member_id = ?` in the product. So the shop's one
   * self-service lever for ending sessions, changing the owner's password, did not end this one.
   * Driven: the owner's own cookie went 401 and this one went on 200-ing PUT /api/settings,
   * GET /api/export/all.json and POST /api/developers/key/rotate. Suspending the shop only gates
   * it; reactivating revives the same row. The only durable end was the 30-day expiry or sqlite3.
   *
   * Binding a real member also puts a name on everything the operator does while impersonating —
   * but the name it puts is the SHOP OWNER'S, because req.member then IS that owner. The shop's
   * timeline read "Replied to Cust (email) by tina@target.test" for a customer email the vendor
   * sent. So the handover is recorded here, in the shop's OWN activity feed, before the cookie
   * changes hands: it is the only place a shop can find out that a vendor has been inside its
   * books, and everything after this line is indistinguishable from the owner's own work.
   */
  const operator = req.member?.email || req.tenant?.owner_email || 'a platform administrator'
  try {
    withTenant(t.slug, () => logActivity('admin', `Support sign-in — ${operator} (PrintShopCRM) signed in to this shop`))
  } catch (e) { console.error('admin signin audit:', e && e.message) }
  setSessionCookie(res, createSession(t.id, firstOwnerId(t.id), 'support'), req)
  res.json({ ok: true, slug: t.slug })
}))

/**
 * Stripe webhook — keeps each shop's subscription status in sync. Raw body (registered above),
 * signature-verified. Handles the events that move a shop between trial, active, past-due, canceled.
 */
const processPlatformSubscriptionEvent = createPlatformSubscriptionEventProcessor({
  getTenantById, getTenantByStripeCustomer, setSubscription, retrieveSubscription: retrievePlatformSubscription, hostingCheckouts,
})
async function stripeWebhook(req, res) {
  try {
    const raw = req.body instanceof Buffer ? req.body.toString('utf8') : JSON.stringify(req.body || {})
    if (!verifyWebhook(raw, req.headers['stripe-signature'], webhookSecret())) return res.status(400).send('bad signature')
    const event = JSON.parse(raw)
    await processPlatformSubscriptionEvent(event)
    res.json({ received: true })
  } catch (e) {
    console.error('hosting webhook: verification failed')
    if (e?.retryable) { res.setHeader('Retry-After','10'); return res.status(503).json({error:'Hosting status could not be verified. Retry this event.'}) }
    res.status(400).send('error')
  }
}

/* ================= DASHBOARD ================= */

/**
 * The six integers the sidebar draws a dot from — and nothing else.
 *
 * `refreshChrome()` runs at the end of EVERY navigate() and on every realtime 'notify', 'board' and
 * 'conversation' event, which means one drag on the job board re-runs it in every tab open on the
 * floor. It used to get those six numbers by fetching /api/settings + /api/dashboard + /api/art +
 * /api/followups + /api/automations + /api/conversations and throwing away the rest: 48.12 MB and
 * 1,632 ms of blocked event loop per sidebar click, measured on a shop with 40k proofs; four floor
 * tablets reacting to one board move blocked the whole box — every other tenant included — for 6.7
 * seconds, and took RSS from 155 MB to 486 MB on a 512 MB machine.
 *
 * As six COUNT(*)s the same numbers cost 36 ms and about a hundred bytes. Each count below is
 * deliberately written to be the exact population the old client-side derivation produced, joins
 * included, so the badge does not change meaning: art_versions INNER JOINs jobs (an estimate-only
 * mockup has no job and was never counted), and unread only counts messages whose contact still
 * exists (the Inbox list is built FROM contacts).
 *
 * `open_invoices` is the one number that gets MORE correct: it came from /api/dashboard's
 * `outstanding_invoices`, which carries LIMIT 8. The sidebar only renders a dot, so nothing visible
 * changes — but the value is now the truth rather than a page size.
 */
app.get('/api/chrome/badges', wrap((_req, res) => {
  const today = todayIso()
  const n = (sql, ...p) => get(sql, ...p).c
  res.json({
    active_jobs: n(`SELECT COUNT(*) AS c FROM jobs WHERE status = 'active'`),
    open_invoices: n(`SELECT COUNT(*) AS c FROM invoices WHERE status NOT IN ('paid','void')`),
    art_pending: n(`SELECT COUNT(*) AS c FROM art_versions a JOIN jobs j ON j.id = a.job_id
      WHERE a.status IN ('sent','rejected') AND a.id=(SELECT newest.id FROM art_versions newest WHERE newest.job_id=a.job_id ORDER BY newest.version DESC,newest.id DESC LIMIT 1)`),
    followups: n(`SELECT COUNT(*) AS c FROM estimates WHERE status = 'sent'`)
      + n(`SELECT COUNT(*) AS c FROM invoices WHERE status NOT IN ('paid','void') AND due_date < ?`, today),
    automations: n(`SELECT COUNT(*) AS c FROM automations WHERE enabled = 1`),
    unread: n(`SELECT COUNT(*) AS c FROM messages m WHERE m.direction = 'in' AND m.read = 0
      AND EXISTS (SELECT 1 FROM contacts c WHERE c.id = m.contact_id)`),
  })
}))

app.get('/api/dashboard', wrap((_req, res) => {
  const today = todayIso()
  const monthStart = today.slice(0, 8) + '01'

  const revenue_mtd = round2(get(
    // date(p.created_at) wrapped the column in a function, which makes any index on it unusable —
    // so Revenue MTD, on the first screen after login, scanned every payment the shop had ever
    // taken. created_at is stored as 'YYYY-MM-DD HH:MM:SS', which orders identically to the date
    // alone, so comparing the text directly gives the same answer and seeks.
    `SELECT COALESCE(SUM(p.amount), 0) AS v FROM payments p WHERE p.created_at >= ?`, utcStartOfLocalDay(monthStart)).v) // local month start as a UTC instant — agrees with Reports
  // MAX(…, 0) per invoice, so this agrees with the A/R aging report, which filters `> 0.005`.
  // Netting a negative balance against every OTHER customer's meant the dashboard and the report
  // could be hundreds of dollars apart with nothing on either screen to explain it — and
  // "Outstanding" means money customers owe the shop, which a credit balance is the opposite of.
  const outstanding = round2(get(
    `SELECT COALESCE(SUM(MAX(amount_due - amount_paid, 0)), 0) AS v FROM invoices WHERE status NOT IN ('paid','void')`).v)
  const overdue = round2(get(
    `SELECT COALESCE(SUM(MAX(amount_due - amount_paid, 0)), 0) AS v FROM invoices WHERE status NOT IN ('paid','void') AND due_date < ?`, today).v)
  // SUM(total) counted sales tax as quoted revenue. What the shop is chasing is what it keeps.
  const open_estimates = round2(get(
    `SELECT COALESCE(SUM(COALESCE(subtotal, total)), 0) AS v FROM estimates WHERE status IN ('draft','sent')`).v)

  const jobsByStage = {}
  for (const r of all(`SELECT stage, COUNT(*) AS c FROM jobs WHERE status = 'active' GROUP BY stage`)) jobsByStage[r.stage] = r.c

  res.json({
    kpis: { revenue_mtd, outstanding, overdue, open_estimates,
      active_jobs: get(`SELECT COUNT(*) AS c FROM jobs WHERE status = 'active'`).c,
      due_this_week: get(`SELECT COUNT(*) AS c FROM jobs WHERE status='active' AND due_date <= ?`, isoDaysFrom(7)).c },
    jobs_by_stage: jobsByStage,
    due_today: all(`SELECT j.*, c.name AS contact_name FROM jobs j LEFT JOIN contacts c ON c.id=j.contact_id
      WHERE j.status='active' AND j.due_date = ? ORDER BY j.rush DESC`, today),
    upcoming: all(`SELECT j.*, c.name AS contact_name FROM jobs j LEFT JOIN contacts c ON c.id=j.contact_id
      WHERE j.status='active' AND j.due_date >= ? ORDER BY j.due_date LIMIT 8`, today),
    // Jobs whose promised date is already unreachable because the proof is still out.
    // Surfaced before the deadline, not after — this is the whole point of gating.
    at_risk: all(`SELECT j.*, c.name AS contact_name,
        (SELECT CASE WHEN a.status='sent' THEN a.sent_at END FROM art_versions a WHERE a.job_id=j.id ORDER BY version DESC,id DESC LIMIT 1) AS proof_sent_at
      FROM jobs j LEFT JOIN contacts c ON c.id=j.contact_id
      WHERE j.status='active' AND j.approval_gated=1 AND j.art_approved_at IS NULL AND j.due_date IS NOT NULL
        AND j.stage IN ('new','art_approval')
      ORDER BY j.due_date LIMIT 200`)
      .map((j) => {
        const s = scheduleFor(j)
        return { ...j, projected_due: s.due, slip: businessDaysBetween(j.due_date, s.due),
          waiting_days: ageInDays(j.proof_sent_at) }
      })
      .filter((j) => j.slip > 0)
      .sort((a, b) => b.slip - a.slip),
    awaiting_art: all(`SELECT j.*, c.name AS contact_name FROM jobs j LEFT JOIN contacts c ON c.id=j.contact_id
      WHERE j.status='active' AND j.stage='art_approval' ORDER BY j.due_date LIMIT 6`),
    outstanding_invoices: all(`SELECT i.*, c.name AS contact_name FROM invoices i LEFT JOIN contacts c ON c.id=i.contact_id
      WHERE i.status NOT IN ('paid','void') ORDER BY i.due_date LIMIT 8`),
    activity: all(`SELECT a.*, c.name AS contact_name FROM activities a LEFT JOIN contacts c ON c.id=a.contact_id
      ORDER BY a.created_at DESC, a.id DESC LIMIT 12`),
    // Roll the other pillars up onto the home screen so it reflects the whole shop.
    pipeline: pipeline.pipelineStats(),
    inbox: {
      unread: get(`SELECT COUNT(*) AS c FROM messages WHERE direction='in' AND read=0`).c,
      threads: all(`SELECT c.id, c.name, m.body, m.created_at FROM messages m JOIN contacts c ON c.id=m.contact_id
        WHERE m.direction='in' AND m.read=0 AND m.id IN (SELECT MAX(id) FROM messages WHERE direction='in' AND read=0 GROUP BY contact_id)
        ORDER BY m.id DESC LIMIT 5`),
    },
    automations_week: get(`SELECT COUNT(*) AS c FROM automation_runs WHERE status='ran' AND created_at > datetime('now','-7 day')`).c,
  })
}))

/* ================= SCREEN PRINT CAPACITY =================
 * Estimate press completion from supported work. Packing, carrier transit and unsupported
 * decoration methods are outside this model; unresolved work prevents a positive date verdict. */

/** The committed board, each job tagged with its honest due date (proof-gated projection). */
const activeJobsForCapacity = () => {
  const tasks = new Map()
  for (const task of all("SELECT t.* FROM production_tasks t JOIN jobs j ON j.id=t.job_id WHERE j.status='active' ORDER BY t.job_id,t.position,t.id")) {
    if (!tasks.has(task.job_id)) tasks.set(task.job_id,[])
    tasks.get(task.job_id).push(task)
  }
  // The estimate rides along so a job that was never separated still schedules against the colour
  // count the shop actually quoted, rather than the flat capacity_default_colors guess.
  return all(`SELECT j.*, c.name AS contact_name, e.items AS est_items,p.job_id AS workflow_id
       FROM jobs j
       LEFT JOIN contacts c ON c.id = j.contact_id
       LEFT JOIN estimates e ON e.id = j.estimate_id
       LEFT JOIN production_jobs p ON p.job_id=j.id
       WHERE j.status = 'active'`)
    .map((j) => ({
      id: j.id, title: j.title, job_number: j.job_number, contact_name: j.contact_name,
      stage: j.stage, rush: !!j.rush, due: scheduleFor(j).due || j.due_date, separation: j.separation,
      colors: colorsFromItems(parse(j.est_items, [])),
      sizes: j.sizes, quantities: j.quantities,
      status:j.status,decoration:j.decoration,est_items:j.est_items,line_sizes:j.line_sizes,
      workflow_enrolled:j.workflow_id != null,workflow_tasks:tasks.get(j.id) || [],
    }))
}

/** Run Next: what is ready to print, in what order, and what each blocked job waits for. Read-only. */
const runNextRows = (jobId = null) => {
  const rows = all(`SELECT j.*, c.name AS contact_name, c.company, e.items AS est_items,
      (SELECT COUNT(*) FROM art_versions a WHERE a.job_id = j.id) AS art_count,
      (SELECT status FROM art_versions a WHERE a.job_id = j.id ORDER BY version DESC, id DESC LIMIT 1) AS art_status,
      i.status AS invoice_status, i.amount_paid, i.payment_review,
      COALESCE(p.ordered,0) AS po_ordered, COALESCE(p.received,0) AS po_received, COALESCE(p.short,0) AS po_short,
      COALESCE((SELECT customer_supplied FROM costing_jobs k WHERE k.job_id = j.id),0) AS customer_supplied
    FROM jobs j LEFT JOIN contacts c ON c.id = j.contact_id LEFT JOIN invoices i ON i.id = j.invoice_id
    LEFT JOIN estimates e ON e.id = j.estimate_id
    LEFT JOIN (SELECT o.job_id, SUM(l.qty_ordered) AS ordered, SUM(l.qty_received) AS received,
        SUM(CASE WHEN o.status = 'closed' THEN 0 ELSE MAX(0, COALESCE(l.qty_ordered,0) - COALESCE(l.qty_received,0)) END) AS short
      FROM purchase_orders o JOIN po_lines l ON l.po_id = o.id WHERE COALESCE(o.status,'') NOT IN ('cancelled') GROUP BY o.job_id) p ON p.job_id = j.id
    WHERE ${jobId == null ? "j.status = 'active'" : 'j.id = ?'}`, ...(jobId == null ? [] : [jobId])).map((j) => {
    const items = parse(j.est_items, [])
    const line = Array.isArray(items) ? items.find((it) => it && sizeTotal(it.sizes || {}) > 0) || {} : {}
    return { ...j, pieces: jobPieces(j), colors: colorsFromItems(items), garment: j.garment || line.garment || line.style || '' }
  })
  // Same rule the work ticket uses: a job that needs a staff release is not ready without one.
  const art = artProduction.readinessForJobs(rows.map((j) => j.id))
  for (const j of rows) { const r = art.get(j.id); j.release_needed = !!r?.required && !r.technical_ready }
  return rows
}
app.get('/api/run-next', wrap((_req, res) => {
  const settings = getSettings()
  const rows = runNextRows()
  res.json(runNext(rows, { today: todayIso(), minutesOf: (j) => (isScreenPrintMethod(j.decoration || '') ? jobMinutes(j, settings) : 0) }))
}))

app.get('/api/capacity', wrap((req, res) => {
  res.json({...capacityReport(activeJobsForCapacity(), getSettings(), { days: 14 }),can_manage:hasRole(req,'manager')})
}))

/** Live "can we promise this date?" check — schedules the board, then drops the prospective job in. */
app.post('/api/capacity/promise', wrap((req, res) => {
  const b = req.body || {}
  if (b.due_date != null && b.due_date!=='' && !realCalendarDate(b.due_date))
    return res.status(400).json({error:'Print-by date must be a real YYYY-MM-DD date.',code:'invalid_date'})
  const numeric=value=>(typeof value==='number'||typeof value==='string'&&value.trim()!=='')&&Number.isFinite(Number(value))
  if (!numeric(b.pieces) || !Number.isSafeInteger(Number(b.pieces)) || Number(b.pieces)<1 || Number(b.pieces)>MAX_PIECES ||
      b.colors!==undefined && (!numeric(b.colors)||!Number.isSafeInteger(Number(b.colors))||Number(b.colors)<1||Number(b.colors)>12))
    return res.status(400).json({error:`Use whole pieces from 1 to ${MAX_PIECES} and 1–12 colors.`,code:'invalid_capacity_input'})
  res.json(capacityPromise(activeJobsForCapacity(), getSettings(), {
    pieces: Math.min(MAX_PIECES, Math.max(0, Number(b.pieces) || 0)),
    colors: Math.max(1, Number(b.colors) || 1),
    dueDate: b.due_date || null,
    ...(Object.hasOwn(b,'decoration') ? {decoration:b.decoration} : {}),
    ...(Object.hasOwn(b,'method') ? {method:b.method} : {}),
  }))
}))

/** Tune the capacity model from the planner itself — see the impact where you set the number.
 *  These are shop settings feeding pricingMatrix and every promised due date, so this carries the
 *  same manager gate as PUT /api/settings rather than being a back door around it. */
app.put('/api/capacity/settings', requireRole('manager'), wrap((req, res) => {
  const b = req.body || {}
  const limits={capacity_stations:[1,20,true],capacity_hours_per_day:[0.5,24,false],utilization_pct:[5,100,false],capacity_default_colors:[1,12,true]},patch={}
  for (const [k,[min,max,integer]] of Object.entries(limits)) {
    if (!Object.hasOwn(b,k)) continue
    const value=b[k],n=Number(value)
    if (!['number','string'].includes(typeof value)||typeof value==='string'&&!value.trim()||!Number.isFinite(n)||n<min||n>max||integer&&!Number.isInteger(n))
      return res.status(400).json({error:`${k.replaceAll('_',' ')} must be ${integer?'a whole number':'a number'} from ${min} to ${max}.`,code:'invalid_capacity_setting'})
    patch[k]=String(n)
  }
  if (Object.hasOwn(b,'press_type')) {
    if (!['manual','auto'].includes(b.press_type)) return res.status(400).json({error:'Choose a manual or automatic press.',code:'invalid_capacity_setting'})
    patch.press_type=b.press_type
  }
  tx(()=>{for(const [k,value] of Object.entries(patch))setSetting(k,value)})
  res.json({...capacityReport(activeJobsForCapacity(), getSettings(), { days: 14 }),can_manage:hasRole(req,'manager')})
}))

/* ================= TODAY — role-aware action center =================
 * Replaces the flat dashboard with a ranked "do this next" queue. Same signals as before, but
 * prioritized by financial/production risk and shaped to the signed-in person's role, so the one
 * thing that matters most is obvious instead of every counter competing at the same weight. */
/** A calendar date the way a person says it: "Nov 7", with the year only when it is not this one. */
const sayDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  if (!m) return String(iso || '')
  const at = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12))
  const opts = { month: 'short', day: 'numeric', timeZone: 'UTC', ...(m[1] === todayIso().slice(0, 4) ? {} : { year: 'numeric' }) }
  try { return new Intl.DateTimeFormat(getSettings().locale || 'en-US', opts).format(at) } catch { return new Intl.DateTimeFormat('en-US', opts).format(at) }
}

app.get('/api/today', wrap((req, res) => {
  const today = todayIso()
  const role = req.role || 'owner'
  const production = role === 'staff' // staff get a floor-first ordering; owners/managers money-first
  const actions = []
  const add = (a) => actions.push(a)

  // Money at risk — overdue invoices, biggest first.
  for (const i of all(`SELECT i.*, c.name AS cn FROM invoices i LEFT JOIN contacts c ON c.id=i.contact_id
      WHERE i.status NOT IN ('paid','void') AND i.amount_due-i.amount_paid > 0.005 AND i.due_date < ? ORDER BY (i.amount_due-i.amount_paid) DESC LIMIT 6`, today)) {
    const bal = round2(i.amount_due - i.amount_paid)
    add({ kind: 'collect', icon: '💸', priority: (production ? 40 : 90) + Math.min(20, bal / 200),
      title: `Collect ${money(bal)} from ${i.cn || 'customer'}`, sub: `${i.invoice_number} · overdue since ${sayDate(i.due_date)}`,
      href: `#/invoices/${i.id}`, amount: bal })
  }
  // Proofs waiting on the customer — these block production and silently eat the schedule.
  // A job that is also going to miss its date is said once, as the late one, with the reason.
  const waitingOn = new Map()
  for (const j of all(`SELECT j.*, c.name AS cn,
        (SELECT a.status FROM art_versions a WHERE a.job_id=j.id ORDER BY version DESC,id DESC LIMIT 1) AS proof_status,
        (SELECT CASE WHEN a.status='sent' THEN a.sent_at END FROM art_versions a WHERE a.job_id=j.id ORDER BY version DESC,id DESC LIMIT 1) AS proof_sent
      FROM jobs j LEFT JOIN contacts c ON c.id=j.contact_id
      WHERE j.status='active' AND j.stage='art_approval' ORDER BY j.due_date LIMIT 6`)) {
    const waited = ageInDays(j.proof_sent)
    // There is nobody to nudge until a proof has gone out. "Chase the customer" on a job with no
    // art on it sent people to ring a customer who had never been shown anything.
    const [title, fix, why] = j.proof_status === 'sent' ? [`Chase proof approval — ${j.cn || j.title}`, 'Nudge', 'the proof is not approved']
      : j.proof_status === 'rejected' ? [`${j.cn || j.title} asked for art changes`, 'Fix the art', 'the customer asked for art changes']
      : j.proof_status === 'draft' ? [`Send the proof to ${j.cn || 'the customer'}`, 'Send it', 'the proof has not been sent']
      : j.proof_status === 'approved' ? [`${j.title} is approved — move it on`, 'Open job', 'it has not moved past art approval']
      : [`${j.title} needs a proof`, 'Add the art', 'there is no proof yet']
    waitingOn.set(j.id, { why, fix })
    add({ kind: 'approval', job: j.id, icon: '🎨', do: fix, priority: 78 + Math.min(15, (waited || 0) * 2),
      title, sub: `${j.job_number}${waited != null ? ` · waiting ${waited < 1 ? 'since today' : `${waited} day${waited === 1 ? '' : 's'}`}` : ''}`, href: `#/jobs/${j.id}` })
  }
  // Deadlines that already slipped (proof-gated projection past the promised date).
  for (const j of all(`SELECT j.* FROM jobs j WHERE j.status='active' AND j.approval_gated=1 AND j.art_approved_at IS NULL
      AND j.due_date IS NOT NULL AND j.stage IN ('new','art_approval')`)) {
    const s = scheduleFor(j)
    if (s.slip > 0) {
      const same = actions.findIndex((a) => a.kind === 'approval' && a.job === j.id)
      if (same >= 0) actions.splice(same, 1)
      add({ kind: 'risk', job: j.id, icon: '⚠️', priority: 82 + Math.min(12, s.slip),
        title: `${j.title} will miss its date`, sub: `${j.job_number} · ready ${sayDate(s.due)} at best, ${s.slip} working day${s.slip === 1 ? '' : 's'} late${waitingOn.has(j.id) ? `, because ${waitingOn.get(j.id).why}` : ''}`, do: waitingOn.get(j.id)?.fix, href: `#/jobs/${j.id}` })
    }
  }
  // Due today / tomorrow on the floor — production's top concern.
  for (const j of all(`SELECT j.*, c.name AS cn FROM jobs j LEFT JOIN contacts c ON c.id=j.contact_id
      WHERE j.status='active' AND j.due_date <= date(?, '+1 day') AND j.stage NOT IN ('complete','shipping') ORDER BY j.due_date LIMIT 8`, today)) {
    add({ kind: 'floor', icon: '🖨️', priority: (production ? 92 : 70) + (j.rush ? 8 : 0),
      title: `${j.title} — ${j.due_date < today ? 'overdue since ' + sayDate(j.due_date) : j.due_date === today ? 'due today' : 'due tomorrow'}`, job: j.id, sub: `${j.job_number} · ${j.stage.replace('_', ' ')}${j.rush ? ' · RUSH' : ''}`, href: `#/jobs/${j.id}` })
  }
  // The customer said yes and nothing has happened since. This is money the shop has already won:
  // an approved quote with no invoice was invisible here, and Home read "You're all caught up".
  let newest = true
  for (const e of all(`SELECT e.*, c.name AS cn FROM estimates e LEFT JOIN contacts c ON c.id=e.contact_id
      WHERE e.status='approved' AND e.total > 0 AND e.imported_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.estimate_id = e.id AND i.status != 'void')
      ORDER BY e.approved_at DESC LIMIT 3`)) {
    add({ kind: 'bill', icon: '🧾', // The newest one goes near the top: a customer waiting to hear back is the easiest money here.
      // The others stay below work that is due, so three old quotes cannot push a late job off.
      priority: (production ? 28 : newest ? 86 : 66) + Math.min(3, e.total / 1000),
      title: `${e.cn || 'A customer'} approved ${money(e.total)} — bill it and start the job`, sub: `${e.estimate_number}${e.approved_at ? ` · approved ${sayDate(localDateOf(e.approved_at))}` : ''}`,
      href: `#/estimates/${e.id}`, amount: e.total })
    newest = false
  }
  // Finished work that has not been paid for and is not overdue yet — the cheapest time to ask.
  for (const j of all(`SELECT j.id, j.job_number, j.title, c.name AS cn, i.id AS iid, i.invoice_number, i.amount_due, i.amount_paid
      FROM jobs j JOIN invoices i ON i.id = j.invoice_id LEFT JOIN contacts c ON c.id = j.contact_id
      WHERE j.stage IN ('complete','shipping') AND i.status NOT IN ('paid','void') AND i.amount_due - i.amount_paid > 0.005
        AND (i.due_date IS NULL OR i.due_date >= ?) AND j.imported_at IS NULL
      ORDER BY j.updated_at DESC LIMIT 3`, today)) {
    const bal = round2(j.amount_due - j.amount_paid)
    add({ kind: 'bill', icon: '💸', priority: (production ? 26 : 62) + Math.min(3, bal / 1000),
      title: `${j.title} is done — ${money(bal)} still to collect`, sub: `${j.job_number} · ${j.invoice_number}${j.cn ? ` · ${j.cn}` : ''}`, href: `#/invoices/${j.iid}`, amount: bal })
  }
  // Unread customer messages.
  const unread = get(`SELECT COUNT(*) AS n FROM messages WHERE direction='in' AND read=0`).n
  if (unread) add({ kind: 'reply', icon: '💬', priority: production ? 55 : 74, title: `${unread} unread customer message${unread === 1 ? '' : 's'}`, sub: 'Reply from the inbox', href: '#/conversations' })
  // Quiet estimates worth chasing (sent, not yet approved, aging).
  for (const e of all(`SELECT e.*, c.name AS cn FROM estimates e LEFT JOIN contacts c ON c.id=e.contact_id
      WHERE e.status='sent' AND e.total > 0 AND e.created_at < datetime('now','-3 day')
      ORDER BY COALESCE(e.subtotal, e.total) DESC LIMIT 4`)) {
    const worth = pipeline.dealValue(e)
    add({ kind: 'followup', icon: '📨', priority: (production ? 30 : 60) + Math.min(15, worth / 300),
      title: `Follow up: ${money(worth)} quote to ${e.cn || 'customer'}`, sub: `${e.estimate_number} · sent, gone quiet`, href: `#/estimates/${e.id}`, amount: worth })
  }

  actions.sort((a, b) => b.priority - a.priority)

  const overdue = round2(get(`SELECT COALESCE(SUM(amount_due-amount_paid),0) AS v FROM invoices WHERE status NOT IN ('paid','void') AND amount_due-amount_paid > 0.005 AND due_date < ?`, today).v)
  res.json({
    role, date: today,
    // Counts stay inside the authenticated tenant context. Do not download whole customer
    // and document collections just to decide whether Today needs an onboarding card.
    counts: {
      contacts: get('SELECT COUNT(*) AS n FROM contacts').n,
      estimates: get('SELECT COUNT(*) AS n FROM estimates').n,
      invoices: get('SELECT COUNT(*) AS n FROM invoices').n,
      open: get("SELECT COUNT(*) AS n FROM invoices WHERE status NOT IN ('paid','void') AND amount_due-amount_paid > 0.005").n,
      jobs: get('SELECT COUNT(*) AS n FROM jobs').n,
    },
    pulse: {
      money_at_risk: overdue,
      jobs_at_risk: actions.filter((a) => a.kind === 'risk').length,
      approvals: get("SELECT COUNT(*) AS n FROM jobs WHERE status='active' AND stage='art_approval'").n,
      due_week: get(`SELECT COUNT(*) AS n FROM jobs WHERE status='active' AND due_date >= ? AND due_date <= date(?, '+7 day') AND stage NOT IN ('complete','shipping')`, today, today).n,
      overdue_jobs: get("SELECT COUNT(*) AS n FROM jobs WHERE status='active' AND due_date < ? AND stage NOT IN ('complete','shipping')", today).n,
    },
    actions: actions.slice(0, 12), total: actions.length,
    clear: actions.length === 0,
  })
}))

// Trend lines under Today: weekly collected / quoted / won, win rate, kept margin. Money → manager.
// The margin line sweeps every job, invoice and estimate the shop has ever had, synchronously, and
// Home asked for it on every load — on a large shop that stalled every other shop on the server
// for half a second each time. One minute of staleness on a twelve-week trend costs nothing.
const insightsCache = new Map()
app.get('/api/insights', requireRole('manager'), wrap((_req, res) => {
  const key = `${curSlug()}|${todayIso()}`, hit = insightsCache.get(key)
  if (hit && Date.now() - hit.at < 60_000) return res.json(hit.data)
  const data = shopInsights()
  if (insightsCache.size > 500) insightsCache.clear()
  insightsCache.set(key, { at: Date.now(), data })
  res.json(data)
}))

/* ================= REORDER RADAR =================
 * The best lead is a customer who already bought. Learns each customer's cadence and surfaces
 * who's due to reorder, ranked by value, with their last order ready to clone. */

app.get('/api/reorders', wrap((_req, res) => res.json(reorderRadar())))

/** Nudge a customer to reorder — respects the shop's follow-up mode (drafts in Manual). */
app.post('/api/reorders/:id/nudge', outboundLimit, wrap((req, res) => {
  const c = get('SELECT * FROM contacts WHERE id = ?', +req.params.id)
  if (!c) return res.status(404).json({ error: 'Customer not found' })
  if (!c.email) return res.status(400).json({ error: 'No email on file for this customer' })
  const s = getSettings()
  const last = get('SELECT title FROM jobs WHERE contact_id = ? ORDER BY created_at DESC LIMIT 1', c.id)
  const deliver = s.mode_followups !== 'manual'
  queueEmail({ contact: c, kind: 'reorder', subject: `Time for a reorder from ${s.shop_name}?`,
    template: s.email_template_reorder, vars: { last_order: last?.title || 'your last order', shop_name: s.shop_name }, deliver })
  logActivity('note', `Reorder nudge ${deliver ? 'sent' : 'drafted'} to ${c.name}`, { contact_id: c.id })
  res.json({ ok: true, delivered: deliver })
}))

app.post('/api/reorders/:id/snooze', wrap((req, res) => {
  // Bounded. `Number(days) || 30` with no ceiling made 3650 a ten-year snooze from any integration,
  // on a setting no screen could clear.
  snoozeReorder(+req.params.id, Math.min(365, Math.max(1, Number(req.body?.days) || 30)))
  res.json({ ok: true })
}))
app.post('/api/reorders/:id/unsnooze', wrap((req, res) => { unsnoozeReorder(+req.params.id); res.json({ ok: true }) }))

/* ================= CONTACTS ================= */

app.get('/api/contacts', wrap((req, res) => {
  // String(), because Express 5's query parser answers a REPEATED key with an ARRAY, and
  // `?q=a&q=b` is something a client, a bookmark or a back-button produces by appending a filter
  // twice. .toLowerCase() on an array threw, and this list — Customers — is one of the three
  // busiest screens in the app. Every /api/v1 twin has done this all along.
  let filter
  try { filter = contactSearchFilter(req.query) } catch (e) { return res.status(400).json({ error: e.message }) }
  let sql = `SELECT c.*,
      (SELECT COUNT(*) FROM jobs j WHERE j.contact_id = c.id) AS job_count,
      (SELECT COALESCE(SUM(i.amount_paid),0) FROM invoices i WHERE i.contact_id = c.id) AS lifetime_value,
      (SELECT COALESCE(SUM(i.amount_due - i.amount_paid),0) FROM invoices i WHERE i.contact_id = c.id AND i.status NOT IN ('paid','void')) AS balance
    FROM contacts c WHERE ${filter.sql}`
  const params = filter.params
  sql += ' ORDER BY c.name'
  const rows = all(sql, ...params).map((r) => ({ ...r, tags: r.tags ? r.tags.split(',').filter(Boolean) : [] }))
  const tags = [...new Set(all('SELECT tags FROM contacts').flatMap((r) => (r.tags || '').split(',')).filter(Boolean))].sort()
  res.json({ contacts: rows, tags })
}))

/**
 * The tax rate that applies to a given buyer. A wholesale / resale-certificate customer is
 * tax-exempt, and EVERY estimate-creating path must honour that — a wrongly-taxed quote is a
 * number the shop has to explain to a customer, and a wrongly-untaxed one is a liability.
 * Extracted so new paths can't quietly forget the lookup (they did: the v56 reorder and API
 * routes both taxed exempt customers until this existed).
 */
// taxRateFor now lives in lib/db.mjs so lib/agent.mjs and lib/assistant.mjs can use the same
// one — both of them were quoting sales tax to tax-exempt buyers because they could not reach it.

/**
 * "Same as last time" — the reorder every shop hears weekly, as one click. Clones the
 * customer's most recent accepted order (imported history included) into a fresh draft at today's
 * date. This is the payoff of importing order history: it works on day one of a trial.
 */
app.post('/api/contacts/:id/reorder', wrap((req, res) => {
  const c = get('SELECT * FROM contacts WHERE id = ?', +req.params.id)
  if (!c) return res.status(404).json({ error: 'Contact not found' })
  const last = latestAcceptedEstimate(c.id)
  if (!last) return res.status(400).json({ error: 'No approved or completed order on file for this customer yet.', code: 'no_accepted_order' })
  const items = freezeUpcharges(parse(last.items, []))
  const rate = taxRateFor(c.id)
  const t = computeTotals(items, rate, getUpcharges())
  if (!representableLines(items) || !representableTotals(t)) return res.status(400).json(NOT_REPRESENTABLE)
  if (!nonNegativeTotals(t)) return res.status(400).json(NEGATIVE_TOTAL)
  const id = Number(run('INSERT INTO estimates (contact_id, estimate_number, status, items, subtotal, tax, total, tax_rate, notes, rush_days, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    c.id, nextEstimateNumber(), 'draft', JSON.stringify(items), t.subtotal, t.tax, t.total, rate,
    `Reorder — same as ${last.estimate_number}`, Math.max(0, Number(last.rush_days) || 0), now()).lastInsertRowid)
  logActivity('estimate', `Reorder drafted from ${last.estimate_number} for ${c.name}`, { contact_id: c.id })
  // Same as the duplicate above: repeat business is most of a shop's volume, and it has to show up
  // in the forecast as open work rather than appearing only once it has already closed.
  syncPipeline(get('SELECT * FROM estimates WHERE id = ?', id), 'created')
  res.status(201).json({ ok: true, estimate_id: id, from: last.estimate_number })
}))

app.get('/api/contacts/:id', wrap((req, res) => {
  const c = get('SELECT * FROM contacts WHERE id = ?', +req.params.id)
  if (!c) return res.status(404).json({ error: 'Contact not found' })
  c.tags = c.tags ? c.tags.split(',').filter(Boolean) : []
  res.json({
    contact: c,
    estimates: all('SELECT * FROM estimates WHERE contact_id = ? ORDER BY id DESC', c.id),
    invoices: all(`SELECT i.*, ${EFFECTIVE_STATUS_SQL} AS status FROM invoices i WHERE i.contact_id = ? ORDER BY i.id DESC`, todayIso(), c.id),
    jobs: all('SELECT * FROM jobs WHERE contact_id = ? ORDER BY id DESC', c.id),
    activities: all('SELECT * FROM activities WHERE contact_id = ? ORDER BY created_at DESC, id DESC LIMIT 40', c.id),
    stats: {
      lifetime: round2(get('SELECT COALESCE(SUM(amount_paid),0) AS v FROM invoices WHERE contact_id = ?', c.id).v),
      balance: round2(get(`SELECT COALESCE(SUM(amount_due-amount_paid),0) AS v FROM invoices WHERE contact_id = ? AND status NOT IN ('paid','void')`, c.id).v),
      orders: get('SELECT COUNT(*) AS c FROM jobs WHERE contact_id = ?', c.id).c,
    },
  })
}))

/**
 * `contacts.email` is a RECIPIENT, and it was stored with no validation at all — `str(b.email)`.
 * It goes on to nodemailer's `to:` and to the relay's `To`, both of which are address-LIST fields,
 * so `a@x.com, b@y.com, c@z.com` in this box is a fan-out. lib/notify.mjs now refuses to put a
 * list on the wire, which covers every one of the nine doors that writes this column; this is the
 * other half, so the person typing is told at the point of typing rather than finding out from an
 * outbox row later. Blank stays legal — a walk-in has no email and never needed one.
 */
const badRecipient = (v) => str(v).trim() && !oneRecipient(str(v))
const badPhone = (v) => str(v).trim() && !oneDestination(str(v))
const contactAddressError = (b) => (
  badRecipient(b.email) ? 'That does not look like a single email address — one address per customer, no commas.'
    : badPhone(b.phone) ? 'That does not look like a single phone number — one number per customer, no commas.'
      : ''
)

app.post('/api/contacts', wrap((req, res) => {
  const b = req.body || {}
  const payment_term = paymentTerm(Object.hasOwn(b, 'payment_term') ? b.payment_term : 'net_15')
  const postal = postalPatch(b)
  const billing = billingDefaults(b)
  const name = str(b.name).trim()
  if (!name) return res.status(400).json({ error: 'Name is required' })
  const bad = contactAddressError(b)
  if (bad) return res.status(400).json({ error: bad, code: 'bad_recipient' })
  const tags = Array.isArray(b.tags) ? b.tags.join(',') : str(b.tags)
  const r = run('INSERT INTO contacts (name, email, phone, company, notes, tags, tax_exempt, tax_exempt_id, billing_address, shipping_address, billing_mode,billing_name,billing_email,payment_term,created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    name, str(b.email), str(b.phone), str(b.company), str(b.notes), tags,
    b.tax_exempt ? 1 : 0, str(b.tax_exempt_id), postal.billing_address, postal.shipping_address,billing.billing_mode,billing.billing_name,billing.billing_email,payment_term,now(), now())
  const id = Number(r.lastInsertRowid)
  logActivity('contact', `Contact created — ${name}`, { contact_id: id })
  fireAuto('contact.created', { contact: get('SELECT * FROM contacts WHERE id = ?', id) })
  res.json(get('SELECT * FROM contacts WHERE id = ?', id))
}))

/**
 * Update a customer. A field the caller did not mention keeps the value it had.
 *
 * This was a full replace: every column was written from the request body, and anything absent
 * became ''. The in-app editor posts the whole form so it never noticed, but the route is
 * documented and reachable, and the ordinary way to change one thing over an API is to send that
 * one thing. `PUT {"name":"Northside High"}` erased the customer's email, phone, company, notes,
 * tags, tax_exempt flag AND their exemption certificate number — so the next quote for a school
 * district that had been exempt billed it $301.88 of sales tax, with nothing on any screen saying
 * why. Silent, and only visible on a document already in the customer's hands.
 *
 * A key that IS present is honoured even when it is empty, so the editor can still clear a field
 * by sending "" — the distinction is between "set this to nothing" and "I did not mention it".
 */
app.put('/api/contacts/:id', wrap((req, res) => {
  const b = req.body || {}
  const id = +req.params.id
  const cur = get('SELECT * FROM contacts WHERE id = ?', id)
  if (!cur) return res.status(404).json({ error: 'Contact not found' })
  const payment_term = paymentTerm(Object.hasOwn(b, 'payment_term') ? b.payment_term : cur.payment_term)
  const postal = postalPatch(b, cur)
  const billing = billingDefaults(b,cur)
  const sent = (k) => Object.prototype.hasOwnProperty.call(b, k)
  const text = (k) => (sent(k) ? str(b[k]) : (cur[k] ?? ''))
  const tags = sent('tags') ? (Array.isArray(b.tags) ? b.tags.join(',') : str(b.tags)) : (cur.tags ?? '')
  const name = (sent('name') ? str(b.name) : String(cur.name ?? '')).trim()
  if (!name) return res.status(400).json({ error: 'A customer needs a name.' })
  // Validate the address the row will END UP with, not just the half that was sent.
  const merged = { ...cur, ...(sent('email') ? { email: str(b.email) } : {}), ...(sent('phone') ? { phone: str(b.phone) } : {}) }
  const bad = contactAddressError(merged)
  if (bad) return res.status(400).json({ error: bad, code: 'bad_recipient' })
  run('UPDATE contacts SET name=?, email=?, phone=?, company=?, notes=?, tags=?, tax_exempt=?, tax_exempt_id=?, billing_address=?, shipping_address=?,billing_mode=?,billing_name=?,billing_email=?,payment_term=?, updated_at=? WHERE id=?',
    name, text('email'), text('phone'), text('company'), text('notes'), tags,
    sent('tax_exempt') ? (b.tax_exempt ? 1 : 0) : (cur.tax_exempt ? 1 : 0),
    text('tax_exempt_id'), postal.billing_address, postal.shipping_address,billing.billing_mode,billing.billing_name,billing.billing_email,payment_term, now(), id)
  logActivity('contact', 'Contact updated', { contact_id: id })
  res.json(get('SELECT * FROM contacts WHERE id = ?', id))
}))

/**
 * Deleting a customer cascades — estimates, invoices, PAYMENTS, jobs, proofs, scans and the whole
 * activity trail go with the row, and manager-role was the only thing standing in the way.
 *
 * A customer who has been invoiced is a bookkeeping record, not a contact card. Reproduced on a
 * live instance: one DELETE took revenue MTD from $3,600 to $0, took INV-1001 and the cheque
 * recorded against it with it, and answered {"ok":true}. DELETE /api/estimates/:id already refuses
 * to destroy an estimate that has been invoiced, and says so in words — without the same rule
 * here, deleting the customer was simply the way around it.
 *
 * So refuse, and say what is in the way, rather than archive: a shop does not want its paid
 * invoices moved somewhere it has to go and find them, and archiving would want a new column and
 * a new filter on every list query for a case a shop meets once a year. A customer with no live
 * invoice and no recorded payment still deletes, which is what this route is actually for — a
 * typo, a duplicate, a spam lead. A VOIDED invoice does not block, because voiding is how a shop
 * retracts one raised in error. A recorded payment always blocks, void or not: that is money that
 * really arrived, and no screen in the product would ever mention it again.
 */
app.delete('/api/contacts/:id', requireRole('manager'), wrap((req, res) => {
  const id = +req.params.id
  const c = get('SELECT id, name FROM contacts WHERE id = ?', id)
  if (!c) return res.status(404).json({ error: 'Customer not found', code: 'not_found' })
  if (get('SELECT 1 FROM shipping_records r LEFT JOIN estimates e ON e.id=r.estimate_id LEFT JOIN jobs j ON j.id=r.job_id WHERE e.contact_id=? OR j.contact_id=? LIMIT 1',id,id))
    return res.status(409).json({code:'shipping_history_retained',error:'This customer has shipment history. Keep the customer so their dispatch and correction records remain available.'})
  const live = get("SELECT COUNT(*) AS n FROM invoices WHERE contact_id = ? AND status != 'void'", id).n
  const paid = round2(get('SELECT COALESCE(SUM(p.amount), 0) AS v FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.contact_id = ?', id).v)
  const history=get(`SELECT i.id FROM invoices i WHERE i.contact_id=? AND (
    EXISTS(SELECT 1 FROM payments p WHERE p.invoice_id=i.id)
    OR EXISTS(SELECT 1 FROM invoice_credits c WHERE c.invoice_id=i.id)
    OR EXISTS(SELECT 1 FROM payment_reversals r WHERE r.invoice_id=i.id)) LIMIT 1`,id)

  // The same guard DELETE /api/jobs/:id has, applied to the customer the jobs hang off.
  //
  // jobs.contact_id cascades, so deleting a customer deleted every one of their jobs — including
  // jobs the job route itself refuses to delete because blanks are still out against them. Void the
  // invoice (which the shop does when it raised one in error) and this route stopped blocking, so a
  // customer with 200 pieces on order deleted cleanly: the job vanished, purchase_orders.job_id went
  // to NULL, and the order was left on no screen in the product. The blanks still turn up at the
  // shop door, and nothing can receive them.
  const openPos = all(`SELECT p.*, j.job_number FROM purchase_orders p JOIN jobs j ON j.id = p.job_id
    WHERE j.contact_id = ?`, id).filter((p) => PO_STILL_OUT.includes(String(p.status)) && poAlreadySent(p))
  if (openPos.length) {
    return res.status(409).json({
      error: `${c.name} has ${openPos.length === 1 ? 'a purchase order that is still out' : `${openPos.length} purchase orders still out`} — `
        + `${openPos.map((p) => `${p.po_number || 'PO'} on ${p.job_number} (${p.ordered} pcs, ${String(p.status).replace('_', ' ')})`).join(', ')}. `
        + `Receive or short-close ${openPos.length === 1 ? 'it' : 'them'} on the job first, then delete the customer. `
        + `Deleting now would take the jobs with the customer and leave the blanks with nothing to receive them against.`,
      code: 'has_open_purchase_orders',
      purchase_orders: openPos.map((p) => ({ id: p.id, po_number: p.po_number, job_number: p.job_number, supplier: p.supplier, status: p.status, ordered: p.ordered, received: p.received })),
    })
  }

  if (live > 0 || paid > 0 || history) {
    const bits = []
    if (live > 0) bits.push(`${live} invoice${live === 1 ? '' : 's'}`)
    if (paid > 0) bits.push(`${money(paid)} in recorded payments`)
    else if(history) bits.push('payment or credit history, even though no net payment remains')
    return res.status(409).json({
      error: `${c.name} has ${bits.join(' and ')} — deleting the customer would delete ${bits.length > 1 ? 'them' : 'that'} too. ${history ? 'Keep this customer for your financial records. Refunds and canceled credits preserve their history.' : 'Void an invoice raised in error and try again.'}`,
      code: 'has_financials',
      invoices: live,
      amount_paid: paid,
    })
  }
  tx(() => {
    // email_log.contact_id has no foreign key, so the row survives the customer pointing at an id
    // that is gone — and every later "Send it" on that message dies in logActivity's INSERT, which
    // does have one. Null it here, in the same transaction, so the Outbox stays usable.
    run('UPDATE email_log SET contact_id = NULL WHERE contact_id = ?', id)
    run('DELETE FROM contacts WHERE id = ?', id)
  })
  logActivity('contact', `Customer deleted — ${c.name}`, {})
  res.json({ ok: true })
}))

/**
 * Import customers from a CSV export of whatever the shop is leaving. Accepts a file upload
 * (field "file") or pasted text (body.text). `preview:true` parses + maps + dedupes WITHOUT
 * writing, so the shop sees exactly what will import first. Dedupe is by email (case-insensitive),
 * against both the existing book and within the file itself.
 */
// requireRole after multer+reTenant so a refused request has nothing on disk to clean up
// (uploadMem is in-memory, so there is no file either way). Its three siblings — pricebook,
// matrices and orders import — have all required manager since they were written; this one did
// not, so a staff session could bulk-write the entire customer book, and fire contact.created
// automations and webhooks for every row, while being unable to delete a single contact.
app.post('/api/import/contacts', uploadMem.single('file'), reTenant, requireRole('manager'), wrap(async (req, res) => {
  const text = req.file ? req.file.buffer.toString('utf8') : String(req.body?.text || '')
  if (!text.trim()) return res.status(400).json({ error: 'Upload a CSV file or paste the rows.' })
  let rows = parseCsv(text)
  if (!rows.length) return res.status(400).json({ error: 'No rows found — is the first line the column headers?' })
  try {
    const info = importMapping(rows, 'contacts', req.body?.mapping)
    if (req.body?.mapping_only === true || req.body?.mapping_only === 'true') return res.json(info)
    // An API caller that sends no mapping still gets a RECOGNISED export read by its preset. The
    // generic synonyms compare exact headings, so YoPrint's snake_case file (customer_name,
    // contact_email …) answered "Couldn't find a name column" unless it came through the mapper.
    rows = applyImportMapping(rows, 'contacts', req.body?.mapping ?? (info.preset !== 'generic' ? info.mapping : undefined))
  } catch (e) { return res.status(400).json({ error: e.message }) }

  const columns = detectColumns(Object.keys(rows[0]))
  if (!columns.name) return res.status(400).json({ error: "Couldn't find a name column. Expected one of: Name, Customer, Company, or First + Last." })

  const existing = new Set(all("SELECT lower(email) AS e FROM contacts WHERE email != ''").map((r) => r.e))
  const seen = new Set()
  const toAdd = []
  let skippedNoName = 0, dupes = 0
  const invalid = []
  for (const [index, row] of rows.entries()) {
    const c = mapContactRow(row)
    if (!c) { skippedNoName++; continue }
    // The same one-recipient rule POST /api/contacts enforces. "a@x.com, b@y.com" stored as one
    // address is a customer no invoice, receipt or reminder can ever be delivered to — and the
    // whole string became the dedupe key. Refused per row, with the reason, rather than guessed.
    const bad = contactAddressError(c)
    if (bad) { invalid.push({ row: index + 2, name: String(c.name || '').slice(0, 80), reason: bad }); continue }
    if (c.email && (existing.has(c.email) || seen.has(c.email))) { dupes++; continue }
    if (c.email) seen.add(c.email)
    toAdd.push(c)
  }

  const preview = req.body?.preview === 'true' || req.body?.preview === true
  if (preview) {
    return res.json({ preview: true, columns, total_rows: rows.length, to_import: toAdd.length, duplicates: dupes, skipped: skippedNoName + invalid.length, skipped_no_name: skippedNoName, rejected: invalid.slice(0, 50), sample: toAdd.slice(0, 8) })
  }

  // Only committed batches count. Storage failures stop the import; constraint failures may
  // skip a row. Email dedupe is checked again inside each transaction because preview can be stale.
  const importDb = getDb()
  const { created, duplicates: newDupes, skipped: rejected, stopped } = await withImportCheckpoints(importDb, checkpoint => writeContactImport(importDb, toAdd, { checkpoint }))
  if (created) {
    // The contacts are durable even if a full disk prevents writing this final timeline row.
    try { logActivity('contact', `Imported ${created} customer${created === 1 ? '' : 's'} from CSV`, {}) }
    catch (error) { console.error('customer import activity:', error.message) }
  }
  if (stopped) {
    return res.status(503).json(interruptedImportReport({
      written: created, total: toAdd.length, noun: 'customer', err: stopped,
      resume: 'Fix that, then upload the SAME file again — anyone whose email address is already in your customer list is skipped. Rows with no email address cannot be matched, so check those for duplicates afterwards.',
    }))
  }
  res.json({ preview: false, created, duplicates: dupes + newDupes, skipped: skippedNoName + rejected + invalid.length, skipped_no_name: skippedNoName, rejected: invalid.slice(0, 50), total_rows: rows.length })
}))

app.post('/api/contacts/:id/note', wrap((req, res) => {
  const id = +req.params.id
  // activities.contact_id has a foreign key, so noting a customer a second tab just deleted (or a
  // mistyped id) threw "FOREIGN KEY constraint failed" → 500. Check the contact exists, and refuse
  // an empty note rather than recording a blank activity row.
  if (!get('SELECT id FROM contacts WHERE id = ?', id)) return res.status(404).json({ error: 'Customer not found' })
  const text = str(req.body?.text).trim()
  if (!text) return res.status(400).json({ error: 'Write something to note.' })
  logActivity('note', text, { contact_id: id })
  res.json({ ok: true })
}))

/* ================= ESTIMATES ================= */

const estimateView = (e) => ({ ...e, items: parse(e.items, []) })
/** A rush tier in working days: a small whole number, or none. */
const rushDaysIn = (v) => Math.max(0, Math.min(30, Math.trunc(Number(v) || 0)))

app.get('/api/estimates', wrap((req, res) => {
  const status = String(req.query.status ?? '') // a repeated ?status= is an array, and node:sqlite refuses to bind one
  // invoice_id: an approved estimate keeps status 'approved' after it is billed, so "ready to bill"
  // (views/do-invoice.js) needs to know which ones already have a live invoice.
  let sql = `SELECT e.*, c.name AS contact_name, c.company,
      (SELECT i.id FROM invoices i WHERE i.estimate_id = e.id AND i.status != 'void' ORDER BY i.id DESC LIMIT 1) AS invoice_id
    FROM estimates e LEFT JOIN contacts c ON c.id=e.contact_id`
  const params = []
  if (status && status !== 'all') { sql += ' WHERE e.status = ?'; params.push(status) }
  sql += ' ORDER BY e.id DESC'
  res.json(all(sql, ...params).map(estimateView))
}))

app.get('/api/estimates/:id', wrap((req, res) => {
  const e = get(`SELECT e.*, c.name AS contact_name, c.payment_term AS customer_payment_term, ci.identity AS source_identity
    FROM estimates e LEFT JOIN contacts c ON c.id=e.contact_id LEFT JOIN estimate_copy_identities ci ON ci.estimate_id=e.id WHERE e.id=?`, +req.params.id)
  if (!e) return res.status(404).json({ error: 'Estimate not found' })
  // A VOIDED invoice is not the estimate's invoice. Without this filter, voiding froze the
  // estimate behind it: the editor gates Edit, Send, Mark Approved, Convert and Delete on
  // `e.invoice`, so all five disappeared at once and the screen was left with Duplicate, PDF and
  // a link to the cancelled invoice. The server would have allowed the fix all along — /convert
  // and DELETE both filter `status != 'void'` — so the whole void feature was defeated by one
  // missing WHERE clause on the read side, on the exact path the feature exists for (an invoice
  // raised against the wrong customer). The voided ones are still returned, so the history is
  // visible rather than hidden.
  res.json({ ...estimateView(e), share_url: shareUrl('estimate', e.id), approval_history: estimateApprovalHistory(e.id),
    invoice: get("SELECT * FROM invoices WHERE estimate_id = ? AND status != 'void' ORDER BY id DESC", e.id),
    voided_invoices: all("SELECT id, invoice_number, voided_at, void_reason FROM invoices WHERE estimate_id = ? AND status = 'void' ORDER BY id", e.id) })
}))

/**
 * Scrub the two item fields that reach the browser as raw markup.
 *
 * POST/PUT /api/estimates stored `items` with JSON.stringify and no validation, and the editor
 * renders three object-derived fields WITHOUT escaping: the size-grid keys, the size-grid values,
 * and item.matrix.{name,row,col} inside a title attribute. Everything the editor knows to be a
 * string it escapes; these are the ones that arrive as object keys and nested fields, so they were
 * missed. Any staff account can write an estimate — neither route has a role check — and the owner
 * opens it, so this was staff -> owner stored XSS, rendered through innerHTML under
 * script-src 'self' 'unsafe-inline'.
 *
 * The /api/v1 twin already validates sizes correctly. This is the same rule, applied where the
 * app's own screens post. Escaping in the editor as well is defence in depth, not the fix — the
 * PDF, the public estimate page and the pay page all render these too.
 */
/**
 * The 400 an estimate gets instead of quietly losing pieces. Same wording as the v1 twin, which has
 * always refused an unknown size rather than deleting it — this is the internal routes catching up.
 */
const unknownSizes = (keys) => ({
  error: `Unknown size${keys.length > 1 ? 's' : ''} ${[...new Set(keys)].map((k) => `"${k}"`).join(', ')} — allowed: ${SIZES.join(', ')}`,
  code: 'unknown_size',
})

/** A refusal sanitizeEstimateItems raises; the error handler answers it as a 400 with this text. */
const lineRefusal = (message, code) => Object.assign(new Error(message), { status: 400, expose: true, code, lineRefusal: true })
/** sanitizeEstimateItems for a route: a refusal is answered 400 with its code; null means answered. */
const sanitizeEstimateItemsOr400 = (items, res, rejected) => {
  try { return sanitizeEstimateItems(items, rejected) }
  catch (e) { if (!e?.lineRefusal) throw e; res.status(400).json({ error: e.message, code: e.code }); return null }
}
// No shop charges more than this EXTRA per piece for a size. Far above any real 6XL upcharge,
// and small enough that a size grid at MAX_PIECES still multiplies out to a storable amount.
const MAX_UPCHARGE = 100_000

/**
 * The per-line upcharge table a caller sent, checked before anything is priced with it.
 *
 * freezeUpcharges keeps whatever table a line arrives with — that is how a document keeps adding
 * up after the shop changes its rates — so the table is client input on every save. It was trusted
 * outright: {M: 1e306} overflowed into a stored $0 total (representableLines only looked at
 * qty × unit_price), and {M: -9.99} on 50 tees at $10 stored $0.54. An upcharge is an extra
 * charge for a size: a real size key, a finite amount, never negative, never absurd.
 */
function sanitizeUpcharges(table) {
  if (table == null) return undefined
  if (typeof table !== 'object' || Array.isArray(table)) throw lineRefusal('Size upcharges must be a table like {"2XL": 2}.', 'invalid_upcharges')
  const out = {}
  for (const [k, v] of Object.entries(table)) {
    const key = String(k).trim().toUpperCase()
    if (!SIZE_KEY.test(key)) throw lineRefusal(`Size upcharge "${String(k).slice(0, 24)}" is not a size.`, 'invalid_upcharges')
    if (Object.hasOwn(out, key)) throw lineRefusal(`Size upcharge "${key}" is listed twice.`, 'invalid_upcharges')
    const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)
    if (!Number.isFinite(n) || n < 0 || n > MAX_UPCHARGE) throw lineRefusal(`Size upcharge for ${key} must be an amount from 0 to ${MAX_UPCHARGE}.`, 'invalid_upcharges')
    out[key] = n
  }
  return out
}

function sanitizeEstimateItems(items, rejected = []) {
  // Freeze the upcharge table these lines are priced with (lib/db.mjs freezeUpcharges), so the
  // document keeps adding up after the shop changes its rates. Every writer of an estimate does
  // this now — the gate holds that — but this is still the door the editor comes through.
  return freezeUpcharges(items.map((it) => {
    if (!it || typeof it !== 'object' || Array.isArray(it)) return {}
    const out = { ...it }
    if (out.size_upcharges != null) out.size_upcharges = sanitizeUpcharges(out.size_upcharges)
    // `taxable: "false"` — a form post, a spreadsheet column — is a no, and it was being taxed:
    // computeTotals exempts only the boolean false. The v1 API has always read the strings; the
    // routes the app's own screens and most integrations use now read them the same way.
    if (out.taxable !== undefined && out.taxable !== null && typeof out.taxable !== 'boolean') {
      if (typeof out.taxable === 'string' && /^(true|false)$/i.test(out.taxable.trim())) out.taxable = out.taxable.trim().toLowerCase() === 'true'
      else throw lineRefusal('Taxable must be true or false.', 'invalid_taxable')
    }
    // A flat line's quantity was uncapped: qty 1e12 at $5 stored a five-trillion-dollar quote the
    // capacity planner then tried to schedule. The size grid has been clamped to MAX_PIECES all
    // along; a flat quantity above it is refused rather than silently changed.
    for (const f of ['qty', 'quantity']) {
      if (out[f] != null && out[f] !== '' && Number(out[f]) > MAX_PIECES) throw lineRefusal(`A line quantity can be at most ${MAX_PIECES} — check the quantities and prices.`, 'invalid_total')
    }
    if (out.sizes != null) {
      const sizes = {}
      if (typeof out.sizes === 'object' && !Array.isArray(out.sizes)) {
        for (const [k, v] of Object.entries(out.sizes)) {
          const key = String(k).trim().toUpperCase()
          // `SIZES.includes(k)` plus `continue` DELETED the pieces instead of refusing them. The
          // comment said the editor only writes keys from SIZES, which was true of the editor and
          // false of every other door into this function — the v1 API, the CSV import, the AI
          // intake path and any integration all land here. A 45-piece order with 4 6XL and 6 LT
          // came back a 35-piece $640 quote with no error, no warning field and a 200, while the
          // JOB it converted to happily carried the sizes its own estimate had thrown away.
          // Collected and refused by the caller now: never bill a count the customer did not order.
          if (!SIZE_KEY.test(key)) { if (Number(v) > 0) rejected.push(String(k).slice(0, 24)); continue }
          const n = Math.trunc(Number(v))
          // Clamped, not just finite. A finite-but-absurd count produced a perfectly storable
          // estimate (the money stayed representable), and the JOB it converted to then made the
          // Capacity page walk business days one at a time forever — 100% CPU on the shared
          // process, every tenant on the box down, on every visit to that page. MAX_PIECES is
          // three orders of magnitude past any real screen-print run.
          //
          // Summed, not assigned: {m: 10, M: 5} is fifteen mediums. Both keys upper-case to "M",
          // and the second used to overwrite the first — a $150 order stored as $50. Truncated,
          // as the editor's size field truncates (estimates.js), so 10.5 is 10 on both sides.
          if (Number.isFinite(n) && n >= 0) sizes[key] = Math.min((sizes[key] || 0) + n, MAX_PIECES)
          else if (Number(v) > 0 || (v != null && v !== '' && !Number.isFinite(n))) rejected.push(String(k).slice(0, 24))
        }
      }
      out.sizes = sizes
    }
    if (out.matrix != null) {
      const m = out.matrix
      if (typeof m === 'object' && !Array.isArray(m)) {
        out.matrix = { id: Number(m.id) || null, name: String(m.name ?? '').slice(0, 60), row: String(m.row ?? '').slice(0, 40), col: String(m.col ?? '').slice(0, 48) }
      } else delete out.matrix
    }
    sanitizeLineSkus(out) // distributor SKUs per size, when the quote resolved them from live stock
    return normalizeLocationItem(out)
  }))
}

/**
 * Money must never be a number the arithmetic could not produce.
 *
 * `qty: 1e308` on a line item multiplied out to Infinity, and round2's overflow fallback passed it
 * straight through. SQLite stored Infinity in estimates.total, converting carried it to
 * invoices.amount_due, and from there SUM(amount_due) poisoned the whole shop: the Outstanding KPI
 * and EVERY total in the A/R aging report went blank — not just that customer's. The estimate then
 * refused to delete ("can't delete a converted estimate"), so the only way out from the UI was to
 * void an invoice that looked real.
 *
 * The v1 API already refuses this, with a comment describing this exact failure. The routes the
 * app's own screens post to never got the same guard.
 */
const representableTotals = (t) => [t.subtotal, t.tax, t.total].every(Number.isFinite)

/**
 * …and the same question asked of the LINE INPUTS, before any rounding touches them.
 *
 * This used to be answered implicitly: round2() leaked Infinity, so an overflowing line carried it
 * into the totals and representableTotals() above caught it there. round2 now floors a non-finite
 * value to 0 (it is the money helper — it must not emit Infinity into a money column), which would
 * have turned a refusal into a silently stored $0 estimate. That is the worse of the two failures,
 * so the overflow is checked where it happens instead of being inferred downstream.
 */
/**
 * Can round2() carry this number without flooring it to zero?
 *
 * `Number.isFinite(qty * price)` was not enough: round2 multiplies by 100 before rounding, so a
 * FINITE product that overflows only in that step came back 0. quantity 1e300 at $10,000,000 was
 * a 201 with `subtotal 0, total 0` — the exact "$0 estimate a customer could approve" this file's
 * own comments say was closed for unit_price, still open on the other operand — and 50 lines that
 * each pass individually could overflow in the SUM, which nothing checked at all.
 */
const representable = (n) => Number.isFinite(n) && Number.isFinite(n * 100)

const representableLines = (items) => {
  let sum = 0
  for (const it of items || []) {
    if (!it || typeof it !== 'object') continue
    const qty = lineQty(it)
    const price = Number(it.unit_price ?? 0)
    if (!Number.isFinite(qty) || !Number.isFinite(price)) return false
    let amount = qty * price
    // …and the size upcharges, which are part of what the line bills (lineAmount). Measured raw,
    // before rounding, because lineAmount's rounding floors an overflow to 0 — {M: 1e306} came
    // back as a perfectly "representable" $0.
    if (it.sizes && typeof it.sizes === 'object' && lineQty(it) > 0) {
      const up = lineUpcharges(it, getUpcharges())
      amount = 0
      for (const [size, n] of Object.entries(it.sizes)) if (Number(n) > 0) amount += Number(n) * (price + upchargeFor(size, up))
    }
    if (!representable(amount)) return false
    sum += amount
  }
  return representable(sum)
}
const NOT_REPRESENTABLE = { error: 'Those line items do not add up to an amount we can store — check the quantities and prices.', code: 'invalid_total' }

/**
 * …and the same question asked of the SIGN.
 *
 * A Discount is a first-class line in the estimate editor, entered as a negative unit_price, and
 * nothing anywhere floored the result. Typing -1200 for -120 on a 100-piece order produced
 * `{ subtotal: -250, tax: -25.19, total: -275.19 }`, stored a 201, and converted to an invoice
 * with amount_due = -275.19, status 'unpaid'. The two receivables readers then disagree about it
 * BY CONSTRUCTION: the dashboard's Outstanding KPI sums `amount_due - amount_paid` with no sign
 * filter, so the negative is SUBTRACTED from every other customer's balance, while the A/R aging
 * report filters `> 0.005` and cannot show it at all. Two screens $275.19 apart with nothing on
 * either to explain the gap.
 *
 * lib/db.mjs compounds it: the moment any payment activity touches the row, `paid >= amount_due`
 * fires with paid = 0 against a negative amount_due, stamps paid_at and emits invoice.paid.
 *
 * A document in this product is a demand for money. A discount may take a total to zero; it may
 * not invert it. Money owed BACK to a customer is a different instrument, and a negative invoice
 * is not it. The v1 API refuses a negative unit_price outright, so it never reaches this.
 */
const nonNegativeTotals = (t) => t.subtotal >= -0.005 && t.total >= -0.005
const NEGATIVE_TOTAL = {
  error: 'The discount is larger than the order, so this comes to a negative total. Reduce the discount, or void the invoice you are crediting instead.',
  code: 'negative_total',
}

app.post('/api/estimates', wrap((req, res) => {
  const b = req.body || {}
  const contactId = resolveContactId(b.contact_id, res, 'quote')
  if (contactId == null) return
  const notesError = textFieldError(b, ['notes'])
  if (notesError) return res.status(400).json(notesError)
  const addresses = postalPatch(b, postalDefaults(get('SELECT * FROM contacts WHERE id=?', contactId)))
  const s = getSettings()
  // A non-array here (a bare object, a string, or a duplicated JSON key collapsing to one value)
  // reached computeTotals and threw a 500 on the app's main create path.
  if (b.items !== undefined && !Array.isArray(b.items)) return res.status(400).json({ error: 'items must be a list of line items', code: 'invalid_items' })
  const badSizes = []
  const items = sanitizeEstimateItemsOr400(b.items || [], res, badSizes)
  if (!items) return
  if (badSizes.length) return res.status(400).json(unknownSizes(badSizes))
  // A wholesale/resale account is tax exempt, so every quote for it is untaxed unless the caller
  // says, in as many words, that this particular order really is taxable. Merely carrying a
  // `tax_rate` is not saying so — the editor's field always carries the shop's default, which is
  // how every quote written from a wholesale customer's own page came out taxed.
  // Derive the rate BEFORE computing totals, or the stored rate and the stored tax dollars disagree.
  const exemptOverride = b.tax_exempt_override === true
  const rate = taxRateFor(contactId, b.tax_rate, { allowExemptOverride: exemptOverride })
  const t = computeTotals(items, rate, getUpcharges())
  if (!representableLines(items) || !representableTotals(t)) return res.status(400).json(NOT_REPRESENTABLE)
  if (!nonNegativeTotals(t)) return res.status(400).json(NEGATIVE_TOTAL)
  const num = nextEstimateNumber()
  // The rush tier the quote CHARGED for. estimates.rush_days is what jobScheduleFromEstimate reads
  // at convert, and this route — the one the estimate editor and every integration write through —
  // did not read it, so a quote priced at +50% for a 3-day turnaround was produced on the 10-day
  // default: $5,175.00 billed against a $3,450.00 standard price, job due ten working days out, no
  // RUSH badge on the board, and ?filter=rush empty. Round 15 taught the automated paths to carry
  // it; this is the one a person types into. Clamped like every other write.
  /* 'draft', not `b.status || 'draft'`, which bound whatever the caller sent. `{"status":
   * "approved"}` minted a quote born customer-approved with approved_at NULL, and then nothing
   * could leave that state: /approve short-circuits on it with {already:true} so estimate.approved
   * and its webhook can never fire, /send treats approved as settled and refuses to reset it, and
   * PUT never writes the status column at all — while /p/estimate/:id told the CUSTOMER "✓
   * Approved — thank you, the shop has been notified" for an approval nobody gave. "invoiced" and
   * any junk string were equally writable. POST /api/v1/estimates has hardcoded 'draft' all along,
   * docs/API.md promises "writes reject bad input rather than coercing it", and the estimate
   * editor has never sent the field — so refusing it costs the product nothing. */
  const terms = estimateTermsIn(b.terms_snapshot, s.estimate_terms)
  const r = run('INSERT INTO estimates (contact_id, estimate_number, status, items, subtotal, tax, total, tax_rate, notes, rush_days, created_at, billing_address, shipping_address, terms_snapshot, terms_snapshot_source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    contactId, num, 'draft', JSON.stringify(items), t.subtotal, t.tax, t.total, rate, str(b.notes), rushDaysIn(b.rush_days), now(), addresses.billing_address, addresses.shipping_address, terms, b.terms_snapshot === undefined ? 'created' : 'edited')
  const id = Number(r.lastInsertRowid)
  // Remember a deliberate "tax this exempt buyer" (see PUT): it is part of how the quote was priced.
  if (exemptOverride) run('UPDATE estimates SET tax_exempt_override = 1 WHERE id = ?', id)
  logActivity('estimate', `Estimate ${num} created — ${money(t.total)}`, { contact_id: contactId })
  syncPipeline(get('SELECT * FROM estimates WHERE id = ?', id), 'created')
  res.json(estimateView(get('SELECT * FROM estimates WHERE id = ?', id)))
}))

app.put('/api/estimates/:id', wrap((req, res) => {
  const id = +req.params.id
  const e = get('SELECT * FROM estimates WHERE id = ?', id)
  if (!e) return res.status(404).json({ error: 'Estimate not found' })
  // Once an estimate has become an invoice + job, its totals are locked — editing the line items
  // here would silently desync the invoice's amount_due from what the customer will be billed.
  // A VOIDED invoice does not lock its estimate. Voiding exists so a wrongly-raised invoice can be
  // taken back; if the quote behind it stayed frozen, the shop still could not put things right.
  const inv = get("SELECT invoice_number FROM invoices WHERE estimate_id = ? AND status != 'void'", id)
  if (inv) return res.status(409).json({ error: `Already invoiced as ${inv.invoice_number} — edit the invoice, not the estimate.` })
  const b = req.body || {}
  // Two people with the same quote open: the second Save carried the line items it had loaded and
  // silently erased the first person's — a $400 rush line gone, a 200, and no warning to either.
  // The editor sends the edit_revision it loaded; a save against an older one is refused. Omitted
  // (API callers, older tabs) keeps the previous last-write-wins behaviour.
  if (b.edit_revision !== undefined && Number(b.edit_revision) !== (e.edit_revision || 0))
    return res.status(409).json({ code: 'estimate_edited_elsewhere', error: 'Someone else saved this quote while you had it open. Reload to see their changes, then make yours again — nothing of theirs was overwritten.' })
  const notesError = textFieldError(b, ['notes'])
  if (notesError) return res.status(400).json(notesError)
  const s = getSettings()
  if (b.items !== undefined && !Array.isArray(b.items)) return res.status(400).json({ error: 'items must be a list of line items', code: 'invalid_items' })
  const badSizes = []
  const items = sanitizeEstimateItemsOr400(b.items ?? parse(e.items, []), res, badSizes)
  if (!items) return
  if (badSizes.length) return res.status(400).json(unknownSizes(badSizes))
  // Fall back to the estimate's OWN stored rate before the shop's current setting — otherwise
  // editing a note on last quarter's resale-exempt quote silently re-taxes it at today's rate.
  // clampRate, or the edit path is a hole straight through the 0-100 guard every other write has:
  // PUT {tax_rate: 100000} wrote $1,918,000 of tax onto a $1,918 estimate, and because the editor
  // pre-fills from the stored value and this expression falls back to it, any LATER edit that
  // simply omitted tax_rate re-applied the bad rate. These columns feed A/R, the dashboard, the
  // customer-facing PDF and the invoice's amount_due at convert.
  // ...and it must go through the same door POST does, or retargeting an estimate onto a
  // tax-exempt buyer keeps the taxable rate: PUT never consulted tax_exempt at all.
  /* The customer has to go through the same door POST does. This is the ONLY route that can
   * RETARGET a quote onto a different buyer, and it was the one binding the value raw:
   * estimates.contact_id REFERENCES contacts(id) with foreign keys ON, so naming a customer who
   * has since been deleted — the ordinary case this screen leaves open for minutes at a time —
   * threw FOREIGN KEY constraint failed and reached the shop as 500 "Something went wrong on our
   * end.", which names no field and offers nothing to do. POST /api/estimates, POST /api/jobs and
   * POST /api/opportunities all run it through resolveContactId and answer 404 customer_not_found
   * with copy that says to reload and pick again. */
  let contactId = e.contact_id
  if (b.contact_id !== undefined && b.contact_id !== null) {
    contactId = resolveContactId(b.contact_id, res, 'quote')
    if (contactId == null) return
  }
  if (contactId !== e.contact_id) {
    if (get('SELECT 1 FROM shipping_records WHERE estimate_id=?',id))
      return res.status(409).json({code:'shipping_customer_retained',error:'This order has shipment history for its customer. Create a separate quote for a different customer.'})
    const linked = get('SELECT job_number FROM jobs WHERE estimate_id=? AND contact_id IS NOT ? ORDER BY id LIMIT 1', id, contactId)
    if (linked) return res.status(409).json({ code: 'quote_job_customer_mismatch', error: `This quote already has ${linked.job_number} for another customer. Keep its customer or create a separate quote for the new customer.` })
  }
  // The shop's deliberate decision to tax an exempt buyer on THIS quote is stored with it. It was
  // read from the request only, so any edit that did not resend it — an API caller fixing a note
  // or a date — silently untaxed the quote, changed its total, and revoked the customer's
  // approval over an edit that had nothing to do with price. Omitted means "unchanged"; a quote
  // moved to a different buyer starts from that buyer's own treatment.
  const exemptOverride = b.tax_exempt_override !== undefined
    ? b.tax_exempt_override === true
    : contactId === e.contact_id && !!e.tax_exempt_override
  const rate = taxRateFor(contactId, b.tax_rate ?? e.tax_rate ?? s.tax_rate,
    { allowExemptOverride: exemptOverride })
  const addresses = postalPatch(b, contactId === e.contact_id ? e : postalDefaults(get('SELECT * FROM contacts WHERE id=?', contactId)))
  const t = computeTotals(items, rate, getUpcharges())
  if (!representableLines(items) || !representableTotals(t)) return res.status(400).json(NOT_REPRESENTABLE)
  if (!nonNegativeTotals(t)) return res.status(400).json(NEGATIVE_TOTAL)
  // `?? e.rush_days`, so an edit that does not mention the rush cannot silently clear one — the
  // same rule every other column on this route already follows.
  // Older and directly linked jobs resolve their production lines from this estimate until
  // they have their own line_sizes. Changing that fallback must revoke the same technical
  // release as editing the job. Ignore prices, notes and size-key ordering in this comparison.
  const linesChanged = JSON.stringify(artProduction.productionGarmentLines(parse(e.items,[]))) !== JSON.stringify(artProduction.productionGarmentLines(items))
  const next = { ...e, ...addresses, ...t, contact_id: contactId, items, tax_rate: rate,
    notes: str(b.notes, e.notes), rush_days: rushDaysIn(b.rush_days ?? e.rush_days),
    terms_snapshot: estimateTermsIn(b.terms_snapshot, e.terms_snapshot) }
  const revised = commercialEstimateChanged(e, next)
  const termsChanged = commercialEstimateChanged(e, { ...e, terms_snapshot: next.terms_snapshot })
  const approvalInvalidated = revised && (!!e.approved_at || ['approved','invoiced'].includes(e.status))
  const artChangedJobs = tx(() => {
    invalidateEstimateApproval(e, next, { actor: req.member?.name })
    run('UPDATE estimates SET contact_id=?, items=?, subtotal=?, tax=?, total=?, tax_rate=?, notes=?, rush_days=?, billing_address=?, shipping_address=?, terms_snapshot=?, terms_snapshot_source=?, tax_exempt_override=?, edit_revision=COALESCE(edit_revision,0)+1 WHERE id=?',
      contactId, JSON.stringify(items), t.subtotal, t.tax, t.total, rate, str(b.notes, e.notes),
      next.rush_days, addresses.billing_address, addresses.shipping_address, next.terms_snapshot,
      termsChanged ? 'edited' : e.terms_snapshot_source, exemptOverride ? 1 : 0, id)
    // Repricing and reopening the linked sale belong to this same revision transaction.
    pipeline.syncFromEstimate(get('SELECT * FROM estimates WHERE id=?',id), revised ? 'revised' : 'updated')
    if (!linesChanged) return []
    const affected = all('SELECT id,line_sizes FROM jobs WHERE estimate_id=?',id).filter(job => {
      const stored = parse(job.line_sizes,[])
      return !Array.isArray(stored) || !stored.length
    })
    for (const job of affected) touchProofWorkflow(job.id,req.member?.name,'Estimate garment or quantities changed; technical review required again')
    return affected.map(job => job.id)
  })
  for (const jobId of artChangedJobs) artProductionChanged(jobId)
  res.json({ ...estimateView(get('SELECT * FROM estimates WHERE id = ?', id)), quote_revised: revised, approval_invalidated: approvalInvalidated })
}))

app.delete('/api/estimates/:id', requireRole('manager'), wrap((req, res) => {
  if (get('SELECT 1 FROM shipping_records WHERE estimate_id=?',+req.params.id))
    return res.status(409).json({ code:'shipping_history_retained', error:'This order has shipment history. Keep the order so its dispatch and correction records remain available.' })
  const inv = get("SELECT invoice_number FROM invoices WHERE estimate_id = ? AND status != 'void'", +req.params.id)
  if (inv) return res.status(409).json({ error: `Already invoiced as ${inv.invoice_number} — can't delete a converted estimate.` })
  /* …and the same refusal for a job that is on the floor against this quote but has not been
   * invoiced yet. That is not a rare shape: /api/autopilot and the Slack quick-quote both open a
   * production job the moment they write the estimate, and both stop at a SENT quote with no
   * invoice — the convert route says so in as many words a few hundred lines below.
   *
   * jobs.estimate_id is ON DELETE SET NULL, so the job SURVIVED the quote holding a null pointer.
   * lib/roi.mjs reads the revenue through estimate_id, so from that moment the job books $0
   * against real scanned labour and drags the shop-wide margin down for good; convert's adoption
   * query (estimate_id = ? AND invoice_id IS NULL) can never find it, so the order can never be
   * invoiced; and no route in the product writes jobs.estimate_id — only the five INSERTs do — so
   * there is no screen and no API that can put it back. The two sibling deletes both guard: a job
   * refuses while a PO is still out, a customer refuses on open POs and on financials.
   *
   * Like the PO guard, this is a step to take rather than a wall to hit — but the step has to be
   * one that actually makes the quote safe to delete, and "complete the job" is not it.
   *
   * The guard used to match `status = 'active'` only, and dragging a card into the board's
   * Complete column writes `status = 'complete'`. So the 409's own advice was the way past it: the
   * delete went through and left a FINISHED order holding estimate_id NULL. That order keeps its
   * pieces and its scanned labour and loses its price; the only routes that raise an invoice
   * (convert, and the CSV import) both need an estimate, so it can never be billed; and shopRoi()
   * filters out rows with revenue 0, so it does not read $0 in Profitability — it vanishes, and
   * takes its real labour cost out of the shop's numbers with it. Nothing writes jobs.estimate_id
   * outside the five INSERTs, so no screen and no API can put it back.
   *
   * Any job, then, not just an active one. The real exit is deleting the job, which is one click
   * on the same board. */
  const job = get('SELECT job_number FROM jobs WHERE estimate_id = ? ORDER BY id LIMIT 1', +req.params.id)
  if (job) {
    return res.status(409).json({
      code: 'has_active_job',
      error: `${job.job_number} was opened against this quote. Deleting it now would leave the job with no price, no way to invoice it and nothing at all in Profitability — and nothing can re-link it. Delete ${job.job_number} from the board first if the order is not happening.`,
    })
  }
  // One transaction with its artwork. The migration's trigger already handles the cascade, but
  // doing both writes atomically means a failure cannot leave mockups pointing at an id that is
  // about to be handed to the next estimate.
  tx(() => {
    run('DELETE FROM art_versions WHERE estimate_id = ?', +req.params.id)
    // …and with its deal. opportunities.estimate_id is ON DELETE SET NULL, not CASCADE, so the
    // deal SURVIVED the quote with a null pointer: still 'quoted', still carrying the deleted
    // quote's value in Open Pipeline and Weighted Forecast, and no longer findable by
    // oppForEstimate — so it could never be re-valued, and a re-created quote for the same
    // customer minted a SECOND deal beside it. Deleting an $8,000 draft left $8,000 of forecast
    // the shop had to go and find on the board by hand.
    // Only the deals this module opened. source is 'manual' from POST /api/opportunities and
    // 'ai-receptionist' from the website agent; a deal a person typed is theirs, not ours to bin.
    run("DELETE FROM opportunities WHERE estimate_id = ? AND source = 'estimate'", +req.params.id)
    run('DELETE FROM estimates WHERE id = ?', +req.params.id)
  })
  res.json({ ok: true })
}))

app.post('/api/estimates/:id/send', outboundLimit, wrap((req, res) => {
  const id = +req.params.id
  const e = get('SELECT * FROM estimates WHERE id = ?', id)
  if (!e) return res.status(404).json({ error: 'Estimate not found' })
  const c = get('SELECT * FROM contacts WHERE id = ?', e.contact_id)
  // No address, no send — and therefore no `sent` status and no "emailed to customer" on the
  // timeline. The four other customer-mail routes have refused this all along; this one flipped
  // the quote to `sent` for a contact it could not reach.
  if (requireDocumentEmail(e,'estimate',res,req.body)) return
  const s = getSettings()
  // Re-sending emails a copy. It must not REVERSE the customer's decision. This UPDATE was
  // unconditional, so "resend the estimate" on an already-approved, already-invoiced, part-paid
  // job rolled its status back to 'sent' — which put the Approve button back on the public page
  // for a customer who had already approved it, and unwound the board stage on the shop's own
  // screen. An estimate that has moved past 'sent' keeps where it got to; only the timestamp and
  // the email are refreshed.
  const settled = ['approved', 'declined', 'invoiced'].includes(e.status)
  if (settled) run('UPDATE estimates SET sent_at=? WHERE id=?', now(), id)
  else run(`UPDATE estimates SET status='sent', sent_at=? WHERE id=?`, now(), id)
  queueEmail({ contact: c, estimate_id:e.id,recipient_revision:e.recipient_revision,kind: 'estimate', subject: `Estimate ${e.estimate_number} from ${s.shop_name}`,
    template: s.email_template_estimate,
    vars: { contact_name: c?.name || '', estimate_number: e.estimate_number, total: money(e.total) }, origin: publicOrigin(req) })
  const sentTo=documentRecipient(e,'estimate').email
  logActivity('estimate', `Estimate ${e.estimate_number} queued to ${sentTo}`, { contact_id: e.contact_id })
  fireAuto('estimate.sent', { estimate: get('SELECT * FROM estimates WHERE id = ?', id), contact: c, total: e.total })
  syncPipeline(get('SELECT * FROM estimates WHERE id = ?', id), 'sent')
  res.json({ ok: true, share_url: shareUrl('estimate', id), emailed_to: sentTo, email_live: notifyStatus(s).shop_email, estimate: estimateView(get('SELECT * FROM estimates WHERE id = ?', id)) })
}))

app.post('/api/estimates/:id/approve', wrap((req, res) => {
  const id = +req.params.id
  const e = get('SELECT * FROM estimates WHERE id = ?', id)
  if (!e) return res.status(404).json({ error: 'Estimate not found' })
  try { assertEstimateRevision(e, req.body) }
  catch (error) { if (error.code === 'estimate_changed') return res.status(409).json({ error: error.message, code: error.code }); throw error }
  // Approve once, same as the customer-facing /p/estimate/:id/approve. A second press of the
  // shop's own Approve button means "yes, it is approved" rather than "do it again", so this
  // answers 200 with `already` instead of refusing — but it must not re-stamp approved_at, write
  // a second APPROVED line on the timeline, or re-fire estimate.approved, which is the automation
  // engine and the webhook dispatcher both.
  if (e.status === 'approved' || e.status === 'invoiced') {
    return res.json({ ok: true, already: true, estimate: estimateView(e) })
  }
  tx(() => {
    run(`UPDATE estimates SET status='approved', approved_at=? WHERE id=?`, now(), id)
    recordEstimateApproval(get('SELECT * FROM estimates WHERE id=?',id), { source: 'staff', actor: req.member?.name })
  })
  logActivity('estimate', `Estimate ${e.estimate_number} approved`, { contact_id: e.contact_id })
  fireAuto('estimate.approved', { estimate: get('SELECT * FROM estimates WHERE id = ?', id), contact: get('SELECT * FROM contacts WHERE id = ?', e.contact_id), total: e.total })
  syncPipeline(get('SELECT * FROM estimates WHERE id = ?', id), 'approved')
  res.json({ ok: true })
}))

/* ================= ORDER BOARD (lite) ================= */

/**
 * The five stages an order actually passes through in a small shop, in order. Deliberately short:
 * this is a whiteboard, not a production system. Staff drag cards; nothing here is computed, so a
 * card never jumps somewhere the person who moved it didn't put it.
 */
const ORDER_STAGES = [
  { key: 'quote', label: 'Estimate', hint: 'Quoted, waiting on the customer' },
  { key: 'paid', label: 'Paid', hint: 'Money in — safe to start' },
  { key: 'mockup', label: 'Mockup Approved', hint: 'Artwork signed off' },
  { key: 'printing', label: 'Printing', hint: 'On the press' },
  { key: 'shipped', label: 'Shipped', hint: 'Out the door' },
]
const ORDER_STAGE_KEYS = ORDER_STAGES.map((s) => s.key)
const stageRank = (k) => Math.max(0, ORDER_STAGE_KEYS.indexOf(k))

/**
 * Nudge an order forward when something real happens (payment lands, mockup approved) — but only
 * ever forward, and never past where staff have already dragged it. Someone who moved a card to
 * Printing must not see it yanked back to Paid because a second deposit arrived.
 */
function advanceOrder(estimateId, toStage) {
  if (!estimateId) return
  const e = get('SELECT id, board_stage FROM estimates WHERE id = ?', estimateId)
  if (!e) return
  if (stageRank(toStage) <= stageRank(e.board_stage || 'quote')) return
  run('UPDATE estimates SET board_stage = ?, stage_moved_at = ? WHERE id = ?', toStage, now(), estimateId)
}

/**
 * Where an order nobody has touched on this board really is.
 *
 * Every card used to sit under Estimate until somebody dragged it here or a payment nudged it, so
 * a shop that runs its day on the Jobs board opened Orders to find finished, paid, shipped work
 * still marked "waiting on the customer". Until a person moves the card, read it from the job and
 * the invoice. Once they have, it stays where they put it.
 */
const JOB_TO_ORDER = { production: 'printing', qc: 'printing', shipping: 'shipped', complete: 'shipped' }
function orderStage(r) {
  const stored = ORDER_STAGE_KEYS.includes(r.board_stage) ? r.board_stage : 'quote'
  if (r.stage_moved_at) return stored
  if (JOB_TO_ORDER[r.job_stage]) return JOB_TO_ORDER[r.job_stage]
  if (r.job_stage === 'prepress' || r.mockup_status === 'approved') return 'mockup'
  return r.invoice_id && r.invoice_status !== 'void' && Number(r.amount_paid) > 0 ? 'paid' : stored
}

/** The board: five columns of order cards. */
app.get('/api/orders', wrap((_req, res) => {
  const rows = all(`
    SELECT e.id, e.estimate_number, e.total, e.board_stage, e.tracking_number, e.carrier, e.stage_moved_at,
           (SELECT COUNT(*) FROM shipping_records sr WHERE sr.estimate_id=e.id AND sr.status!='void') AS shipment_count,
           e.status AS estimate_status, c.name AS contact_name, c.company,
           i.id AS invoice_id, i.invoice_number, i.status AS invoice_status, i.due_date,
           i.amount_due, i.amount_paid,
           (SELECT j.stage FROM jobs j WHERE j.estimate_id = e.id ORDER BY j.id DESC LIMIT 1) AS job_stage,
           (SELECT status FROM art_versions a WHERE a.estimate_id = e.id ORDER BY version DESC LIMIT 1) AS mockup_status
    FROM estimates e
    LEFT JOIN contacts c ON c.id = e.contact_id
    -- Exactly ONE invoice per estimate, and the live one. This was
    -- "LEFT JOIN invoices i ON i.estimate_id = e.id", which is wrong twice:
    --
    --  · a VOIDED invoice still joined, so amount_due - amount_paid came back as a live balance.
    --    The card read "$5,542.40 due", in red and overdue once the date passed, while the invoice
    --    screen, the contact record, A/R aging, the statement and the dashboard all read $0. The
    --    void dialog's own copy promises it stops counting.
    --  · void-and-re-issue leaves two invoice rows on one estimate, and a LEFT JOIN fans out. One
    --    order became TWO cards — $11,084.80 of apparent work and receivable from a $5,542.40
    --    order, on the screen the shop uses to see what it is owed.
    --
    -- "x.status = 'void'" sorts 0 before 1, so a live invoice always wins; a fully-voided order
    -- keeps its newest void so the card can say so instead of quietly reading "paid".
    LEFT JOIN invoices i ON i.id = (
      SELECT x.id FROM invoices x WHERE x.estimate_id = e.id
      ORDER BY (x.status = 'void'), x.id DESC LIMIT 1)
    ORDER BY COALESCE(e.stage_moved_at, e.created_at) DESC`)
  const cards = rows.map((r) => ({
    ...r,
    stage: orderStage(r),
    balance: r.invoice_id && r.invoice_status !== 'void' ? round2(r.amount_due - r.amount_paid) : null,
  }))
  res.json({
    stages: ORDER_STAGES,
    columns: ORDER_STAGES.map((s) => ({ ...s, cards: cards.filter((c) => c.stage === s.key) })),
  })
}))

/** Move a card. The only way a stage changes by hand. */
app.put('/api/orders/:id/stage', wrap((req, res) => {
  const id = +req.params.id
  const stage = String(req.body?.stage || '')
  if (!ORDER_STAGE_KEYS.includes(stage)) return res.status(400).json({ error: 'Unknown stage' })
  const e = get('SELECT * FROM estimates WHERE id = ?', id)
  if (!e) return res.status(404).json({ error: 'Order not found' })
  run('UPDATE estimates SET board_stage = ?, stage_moved_at = ? WHERE id = ?', stage, now(), id)
  const label = ORDER_STAGES.find((s) => s.key === stage).label
  logActivity('stage', `${e.estimate_number} moved to ${label}`, { contact_id: e.contact_id })
  res.json({ ok: true, stage })
}))

const shippingActor = req => ({ id:req.member?.id ?? null, name:req.member?.name || 'Shop operator', manager:hasRole(req,'manager') })
const shippingJobId = value => {
  if (value == null) return null
  if (!Number.isSafeInteger(value) || value < 1) throw Object.assign(new Error('Choose a valid production job.'),{status:400,expose:true})
  return value
}
app.get('/api/orders/:id/shipments', wrap((req,res) => {
  res.json(shippingView({estimate_id:+req.params.id},shippingActor(req)))
}))
app.post('/api/orders/:id/shipments', wrap((req,res) => {
  const ref = { estimate_id:+req.params.id,job_id:shippingJobId(req.body?.job_id) },who=shippingActor(req)
  const mutation = mutateShipment(ref,req.body,who)
  if (mutation.changed && !mutation.replayed) rtBroadcast('production', {job_id:ref.job_id})
  res.json({...shippingView({estimate_id:ref.estimate_id},who),mutation})
}))
for (const action of ['correct','void']) app.post(`/api/shipping/:id/${action}`,requireRole('manager'),wrap((req,res) => {
  const record=get('SELECT * FROM shipping_records WHERE id=?',+req.params.id)
  if (!record) return res.status(404).json({error:'Shipment not found.'})
  const ref={estimate_id:record.estimate_id,job_id:record.job_id},who=shippingActor(req)
  const mutation=mutateShipment(ref,req.body,who,{action,shipment_id:record.id})
  if (mutation.changed && !mutation.replayed) rtBroadcast('production',{job_id:record.job_id})
  res.json({mutation})
}))

// Rate, buy, print, track and void carrier labels on the shop's own label account — lib/shipping-labels.mjs.
registerShippingLabelRoutes(app, { wrap, requireRole, shippingActor, uploads: UPLOADS, queueEmail, outboundLimit, rtBroadcast, logActivity, money })

/** Compatibility adapter for one legacy tracking field; never changes a board stage. */
app.put('/api/orders/:id/tracking', wrap((req, res) => {
  res.json(legacyOrderTracking(+req.params.id,req.body || {},shippingActor(req)))
}))

/**
 * Duplicate an estimate as a fresh draft. Repeat business is most of a print shop's volume, and
 * re-quoting meant retyping every line and every cell of the size grid by hand. Copies items, notes
 * and the tax rate; deliberately does NOT copy status, sent/approved timestamps or the invoice link.
 */
app.post('/api/estimates/:id/duplicate', wrap((req, res) => {
  const b = req.body || {}, sourceId = Number(req.params.id)
  if (!b || typeof b !== 'object' || Array.isArray(b)) return res.status(400).json({ error: 'Duplicate options must be an object.' })
  const headerKey = req.headers['idempotency-key']
  if (headerKey !== undefined && b.request_id !== undefined && headerKey !== b.request_id)
    return res.status(400).json({ error: 'Use the same retry reference in the header and request.', code: 'invalid_idempotency_key' })
  const key = headerKey ?? b.request_id
  // Each member's action and each source quote have their own receipt namespace in this shop.
  // Resolve a receipt before reading the source: later edits must not turn a lost response
  // into a different draft. Failed writes leave neither a draft nor a successful receipt.
  const result = createWithRetry(getDb(), {
    principal: req.member ? `member:${req.member.id}` : 'local',
    operation: `estimate-duplicate:${sourceId}`, key, body: b,
  }, () => {
    const src = get('SELECT * FROM estimates WHERE id = ?', sourceId)
    if (!src) return createResult(404, { error: 'Estimate not found' })
    if (b.source_identity !== undefined && (typeof b.source_identity !== 'string' || !/^[a-f0-9]{32}$/.test(b.source_identity)
      || get('SELECT identity FROM estimate_copy_identities WHERE estimate_id=?',sourceId)?.identity !== b.source_identity))
      return createResult(409, { error: 'This quote was replaced. Reload it and review the current quote before copying.', code: 'estimate_changed' })
    // Legacy integrations can omit this additive guard; the review dialog always sends it.
    if (b.commercial_revision !== undefined && (!Number.isSafeInteger(b.commercial_revision) || b.commercial_revision !== src.commercial_revision))
      return createResult(409, { error: 'This quote changed. Reload it, review the current details, then duplicate again.', code: 'estimate_changed' })
    let contactId = src.contact_id
    const askedFor = b.contact_id
    if (askedFor !== undefined && askedFor !== null && askedFor !== '') {
      contactId = Number(askedFor)
      if (!['number','string'].includes(typeof askedFor) || !Number.isSafeInteger(contactId) || contactId <= 0)
        return createResult(400, { error: 'Pick a customer to quote for.', code: 'customer_required' })
    }
    if (!get('SELECT id FROM contacts WHERE id=?', contactId))
      return createResult(404, { error: 'That customer no longer exists. Reload and pick again.', code: 'customer_not_found' })
    const items = freezeUpcharges(parse(src.items, []))
    // A different buyer gets their own tax treatment. Insert triggers snapshot their current
    // postal and delivery contacts and current shop terms, never the source buyer's addresses.
    // The same buyer keeps a deliberate exempt-buyer override the source quote carried; without it
    // the copy of a taxed quote for a resale account came out untaxed.
    const keepOverride = contactId === src.contact_id && !!src.tax_exempt_override
    const rate = taxRateFor(contactId, contactId === src.contact_id ? src.tax_rate : null, { allowExemptOverride: keepOverride })
    const t = computeTotals(items, rate, getUpcharges())
    if (!representableLines(items) || !representableTotals(t)) return createResult(400, NOT_REPRESENTABLE)
    if (!nonNegativeTotals(t)) return createResult(400, NEGATIVE_TOTAL)
    const num = nextEstimateNumber()
    const id = Number(run(`INSERT INTO estimates (contact_id, estimate_number, status, items, subtotal, tax, total, notes, tax_rate, quote_meta, rush_days, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      contactId, num, 'draft', JSON.stringify(items), t.subtotal, t.tax, t.total,
      src.notes || '', rate, src.quote_meta || '{}', Math.max(0, Number(src.rush_days) || 0), now()).lastInsertRowid)
    if (keepOverride) run('UPDATE estimates SET tax_exempt_override = 1 WHERE id = ?', id)
    logActivity('estimate', `${num} created from ${src.estimate_number}`, { contact_id: contactId })
    // Do not use the best-effort wrapper: an orphan quote must roll back if its deal fails.
    pipeline.syncFromEstimate(get('SELECT * FROM estimates WHERE id = ?', id), 'created')
    const identity = get('SELECT identity FROM estimate_copy_identities WHERE estimate_id=?',id)?.identity
    if (!identity) throw new Error('Estimate creation identity was not recorded')
    // Keep internal verification metadata in the receipt, never in the public response shape.
    return createResult(200, { ok: true, id, estimate_number: num, _created_identity: identity })
  })
  // Both SQLite id and estimate number can be reused. Only the immutable creation identity
  // proves this is the original copy; unlike its share key it survives legitimate edits.
  if (result.replayed && (typeof result.body._created_identity !== 'string' || !get('SELECT estimate_id FROM estimate_copy_identities WHERE estimate_id=? AND identity=?', result.body.id, result.body._created_identity)))
    return res.status(409).json({ error: 'The previously created quote is no longer available. Check Estimates before creating another copy.', code: 'duplicate_draft_missing' })
  if (key !== undefined && result.status >= 200 && result.status < 300)
    res.setHeader('Idempotency-Replayed', result.replayed ? 'true' : 'false')
  const { _created_identity, ...response } = result.body
  res.status(result.status).json(response)
}))

/* ---- mockup / artwork approval on an estimate (the lite edition's proof workflow) ---- */

/**
 * Artwork approval without a production floor. Proofs normally hang off a job, but lite has no job
 * board, so a mockup attaches to the estimate the customer is already reviewing. Reuses art_versions
 * and the same token-gated /p/art/:id page the pro proofs use — including its decide-once guard —
 * so there is exactly one approval surface to keep correct.
 *
 */
// Artwork approval is part of the product, not a tier. Always allowed.
const mockupGate = () => true

/** Art lives in the shop's Google Drive when connected, else on our disk. Prefer the Drive link. */
const artUrl = (a) => a.drive_link || `/uploads/${a.filename}`
/**
 * The same rule, for the pages served to somebody with no session: the customer's proof page and
 * the shop floor's pick ticket.
 *
 * It cannot just call artUrl(), because artUrl's local branch omits the ?t= file token that the
 * public /uploads route requires — the two differ only in that.
 *
 * This existing separately is what the bug was. POST /api/jobs/:id/art uploads to the shop's Drive
 * and then unlinkSync()s the local copy — that deletion IS the feature — so a Drive shop's
 * art_versions row has a filename pointing at nothing. Every STAFF screen went through artUrl()
 * and looked perfect; /p/art and /p/ticket went straight to uploadUrl(filename) and rendered a
 * broken image. The two surfaces an owner never looks at were the only ones that broke: the
 * customer approving a proof they cannot see, and the ticket whose empty state says
 * "⚠ NO APPROVED ART — do not print". The Drive upload calls makeAnyoneReader() with the comment
 * "so the proof page can show it", which is exactly the page that did not.
 */
const proofSrc = (a) => a.drive_link || uploadUrl(a.filename)
const latestProof = a => a.job_id
  ? get('SELECT * FROM art_versions WHERE job_id=? ORDER BY version DESC,id DESC LIMIT 1',a.job_id)
  : a.estimate_id ? get('SELECT * FROM art_versions WHERE estimate_id=? ORDER BY version DESC,id DESC LIMIT 1',a.estimate_id) : null
const proofIsCurrent = a => latestProof(a)?.id===a.id
const requireCurrentProof = (a,res) => {
  if(proofIsCurrent(a))return false
  res.status(409).json({error:'This proof was replaced by a newer version. Open the current proof before sending or deciding.',code:'proof_superseded'})
  return true
}
const touchProofWorkflow = (jobId, actor, detail) => {
  artProduction.recordArtChange(jobId,actor,detail)
}
const mockupRow = (a) => ({
  id: a.id, version: a.version, filename: a.filename, original_name: a.original_name, mime: a.mime,
  status: a.status, notes: a.notes, sent_at: a.sent_at, decided_at: a.decided_at, decided_by: a.decided_by,
  created_at: a.created_at, url: artUrl(a), drive: !!a.drive_file_id, share_url: shareUrl('art', a.id), purpose: a.purpose,
})

app.get('/api/estimates/:id/mockups', wrap((req, res) => {
  if (!mockupGate(req, res)) return
  const rows = all('SELECT * FROM art_versions WHERE estimate_id = ? ORDER BY version DESC', +req.params.id)
  res.json(rows.map(mockupRow))
}))

app.post('/api/estimates/:id/mockups', upload.single('file'), reTenant, wrap((req, res) => {
  if (!mockupGate(req, res)) return
  const eid = +req.params.id
  const e = get('SELECT * FROM estimates WHERE id = ?', eid)
  if (!e) { dropUpload(req); return res.status(404).json({ error: 'Estimate not found' }) }
  if (!req.file) return res.status(400).json({ error: 'Choose a file' })
  const artErr = validArtFile(req.file)
  if (artErr) { try { unlinkSync(req.file.path) } catch { /* best effort */ } return res.status(400).json({ error: artErr }) }
  const version = (get('SELECT COALESCE(MAX(version), 0) AS v FROM art_versions WHERE estimate_id = ?', eid).v) + 1
  const id = Number(run(`INSERT INTO art_versions (estimate_id, version, filename, original_name, mime, size, status, notes, created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`,
    eid, version, req.file.filename, req.file.originalname, req.file.mimetype, req.file.size, 'draft', req.body?.notes || '', now()).lastInsertRowid)
  logActivity('art', `Mockup v${version} added to ${e.estimate_number}`, { contact_id: e.contact_id })
  res.json(mockupRow(get('SELECT * FROM art_versions WHERE id = ?', id)))
}))

/** Send the mockup to the customer for approval. Emails when the shop's email is connected; either
 *  way it returns the link so the shop can send it themselves. */
app.post('/api/mockups/:id/send', outboundLimit, wrap((req, res) => {
  if (!mockupGate(req, res)) return
  const a = get('SELECT * FROM art_versions WHERE id = ?', +req.params.id)
  if (!a || !a.estimate_id) return res.status(404).json({ error: 'Mockup not found' })
  if(requireCurrentProof(a,res))return
  if(a.status==='approved')return res.status(409).json({error:'This proof is already approved. Upload a new version to request a different approval.',code:'already_decided'})
  const e = get('SELECT * FROM estimates WHERE id = ?', a.estimate_id)
  const c = get('SELECT * FROM contacts WHERE id = ?', e?.contact_id)
  const s = getSettings()
  run(`UPDATE art_versions SET status = CASE WHEN status = 'draft' THEN 'sent' ELSE status END, sent_at = COALESCE(sent_at, ?) WHERE id = ?`, now(), a.id)
  const link = `${publicOrigin(req)}${shareUrl('art', a.id)}`
  // queueEmail records to the Outbox and delivers when the shop's email is connected — so a shop
  // with no email yet still gets a durable record plus the link to send by hand.
  if (c?.email) {
    queueEmail({
      contact: c, kind: 'art', subject: `Mockup for approval — ${e.estimate_number}`,
      template: `Hi {{first_name}},\n\nYour mockup for {{estimate_number}} is ready to look over:\n\n{{link}}\n\nCheck the spelling, placement, sizing and colors. Once you approve it, that is exactly what we print.\n\n— {{shop_name}}`,
      vars: { estimate_number: e.estimate_number, link, shop_name: s.shop_name },
    })
  }
  logActivity('art', `Mockup v${a.version} sent for approval on ${e.estimate_number}`, { contact_id: e?.contact_id })
  res.json({ ok: true, link, emailed_to: c?.email || null, email_live: notifyStatus(s).shop_email })
}))

app.delete('/api/mockups/:id', requireRole('manager'), wrap((req, res) => {
  if (!mockupGate(req, res)) return
  const a = get('SELECT * FROM art_versions WHERE id = ?', +req.params.id)
  if (!a || !a.estimate_id) return res.status(404).json({ error: 'Mockup not found' })
  run('DELETE FROM art_versions WHERE id = ?', a.id)
  res.json({ ok: true })
}))

/**
 * What the JOB should say about time, derived from the estimate that priced it.
 *
 * Exported shape, and its own function, because the defect was that nothing derived it at all:
 * convert bound neither `rush` nor `turnaround_days`, so the column defaults landed — 0 and 10 —
 * on a job whose customer had just paid the shop's 3-day tier. On a 300-piece order billed
 * $4,280.00 against a $2,870.00 standard price, the job was promised 2026-09-02, projected
 * 2026-09-11 the instant it was created, and rewritten by applyArtApproval to 2026-09-14 when the
 * proof came back: eight working days past the date the customer bought. Nothing on the floor
 * knew — no RUSH badge on the board card, no banner on the work ticket, no pill in Floor Mode,
 * and `GET /api/board?filter=rush`, the view a manager opens to ask what has to go out first,
 * returned seven empty columns on every shop whose rush work is quoted through any automated path.
 * capacity.mjs's rush tiebreak could never fire either, so on a tied due date the premium job was
 * scheduled second.
 *
 * A date a human typed on the convert dialog IS the turnaround they mean, whether it is a rush or
 * not — that also fixes the ordinary case of a customer who stated an in-hands date.
 */
function jobScheduleFromEstimate(e, body) {
  const rushDays = Math.max(0, Number(e?.rush_days) || 0)
  const picked = String(body?.production_due_date ?? body?.due_date ?? '').trim()
  const hasPicked = /^\d{4}-\d{2}-\d{2}$/.test(picked)
  const today = todayIso()
  // The shop's own standard turnaround (Settings), in working days; 10 when unset or unusable.
  const std = Math.floor(Number(getSettings().default_turnaround_days))
  const days = rushDays || (std >= 1 && std <= 120 ? std : 10)
  const due_date = hasPicked ? picked : addBusinessDays(today, days)
  return {
    due_date,
    turnaround_days: hasPicked ? Math.max(1, businessDaysBetween(today, due_date)) : days,
    rush: rushDays > 0 ? 1 : 0,
  }
}

/** Approved estimate -> invoice + production job, in one move. */
app.post('/api/estimates/:id/convert', wrap((req, res) => {
  const id = +req.params.id
  const e = get('SELECT * FROM estimates WHERE id = ?', id)
  if (!e) return res.status(404).json({ error: 'Estimate not found' })
  try { assertEstimateRevision(e, req.body) }
  catch (error) { if (error.code === 'estimate_changed') return res.status(409).json({ error: error.message, code: error.code }); throw error }
  const existing = get("SELECT * FROM invoices WHERE estimate_id = ? AND status != 'void'", id)
  if (existing) {
    // An online payment taken before 1.39 created the invoice and nothing else, and this guard then
    // refused the only route that opens a job. An invoiced estimate with no job at all is that
    // wedge: open the job against the invoice it already has instead of refusing.
    if (!get('SELECT id FROM jobs WHERE estimate_id=? OR invoice_id=?', id, existing.id)) {
      const jobId = tx(() => {
        run(`UPDATE estimates SET status='approved', approved_at=COALESCE(approved_at,?) WHERE id=?`, now(), id)
        recordEstimateApproval(get('SELECT * FROM estimates WHERE id=?', id), { source: 'staff_conversion', actor: req.member?.name })
        return openJobForPaidEstimate(e, existing.id)
      })
      const job = get('SELECT * FROM jobs WHERE id=?', jobId)
      logActivity('invoice', `Job ${job.job_number} opened for ${existing.invoice_number}, which was paid online without one`, { contact_id: e.contact_id, job_id: jobId })
      syncPipeline(get('SELECT * FROM estimates WHERE id = ?', id), 'approved')
      return res.json({ ok: true, invoice_id: existing.id, job_id: jobId, invoice_number: existing.invoice_number, job_number: job.job_number, job_reused: false, repaired: true })
    }
    return res.status(409).json({ error: `Already invoiced as ${existing.invoice_number}` })
  }
  const titleError = textFieldError(req.body, ['title'])
  if (titleError) return res.status(400).json(titleError)

  // Payment terms and the promised production date are independent. Keep the older due_date
  // API's combined meaning for existing callers; the UI now sends two explicit fields.
  for (const field of ['payment_due_date', 'production_due_date', 'due_date']) {
    if (req.body?.[field] === undefined || req.body[field] === '') continue
    const value = req.body[field]
    if (!realCalendarDate(value))
      return res.status(400).json({ error: `${field === 'production_due_date' ? 'Production' : 'Payment'} due date must be a real date in YYYY-MM-DD format.`, code: 'invalid_date' })
  }
  const picked = String(req.body?.payment_due_date ?? req.body?.due_date ?? '').trim()
  const contactTerm = get('SELECT payment_term FROM contacts WHERE id=?', e.contact_id)?.payment_term || 'net_15'
  const term = paymentTerm(Object.hasOwn(req.body || {}, 'payment_term') ? req.body.payment_term : contactTerm)
  const due = picked || paymentDueDate(term, todayIso())
  const items = parse(e.items, [])
  const title = str(req.body?.title) || items[0]?.description || `Order for ${get('SELECT name FROM contacts WHERE id=?', e.contact_id)?.name || 'customer'}`
  // Carry the actual size grid onto the job — the press and packing table need
  // "40 S / 90 M / 110 L", not a piece count.
  const sizes = rollupSizes(items)
  // …and keep the per-garment grids beside it. The rolled-up total is right for piece counts and
  // capacity, and wrong for anything that buys or picks blanks: merging tees and hoodies into one
  // grid is why the purchase order used to order the first style for the whole quantity.
  const lines = garmentLines(items)
  const qty = items.reduce((s, i) => s + lineQty(i), 0)

  // Invoice + job + estimate-status, atomically. Before this was three unguarded writes: a crash
  // after the invoice insert left a billable invoice with no production job and an estimate stuck
  // at draft, and the 409 guard above then blocked every retry — an unrecoverable wedge.
  // Autopilot and the Slack quick-quote both open a production job the moment they write the
  // estimate, and they deliberately stop at a SENT estimate with no invoice. Convert's only
  // duplicate guard is `SELECT * FROM invoices WHERE estimate_id = ?`, so it never saw them and
  // opened a SECOND job for the same order. Measured: one 120-piece Autopilot order became
  // JOB-1003 and JOB-1004, both 120 pieces, 240 on the board, the press time booked twice in
  // Capacity, two pick tickets, two work tickets, and two purchase orders — PSC-JOB-1003 and
  // PSC-JOB-1004, which are different idempotency keys, so BOTH submit: 240 blanks bought at $768
  // against a job needing $384 of them.
  //
  // Any job for this estimate that carries NO invoice is adopted, whatever its status: the
  // Autopilot/quick-quote shape (active, never invoiced) and the job a void left behind — voiding
  // unhooks the job (invoice_id = NULL) but it may already be printed and complete. Filtering on
  // status='active' made a void + re-convert of a finished order open a duplicate ACTIVE job: the
  // same order back on the board, its press time re-booked in Capacity. An active job is preferred
  // when there are several. Adoption binds the invoice; an active job also has its schedule
  // refreshed — which is what converting decides — while a finished job keeps its status and dates.
  // The size split is never overwritten, because a shop may have corrected it on the job while
  // waiting for the customer, and that is the newer truth.
  // Captured BEFORE the transaction stamps status='approved' below. Converting an estimate that
  // the customer had already approved must not fire estimate.approved a second time — that is the
  // automation engine and the webhook dispatcher both, and /approve guards it the same way.
  const wasApproved = e.status === 'approved' || e.status === 'invoiced'
  const prior = get("SELECT * FROM jobs WHERE estimate_id = ? AND invoice_id IS NULL ORDER BY (status = 'active') DESC, id LIMIT 1", id)
  if (prior && prior.contact_id !== e.contact_id)
    return res.status(409).json({ code: 'quote_job_customer_mismatch', error: `${prior.job_number} belongs to a different customer from this quote. Correct the quote/customer association before creating an invoice; no invoice was created.` })
  if (prior && postalAddress(prior.shipping_address ?? '') !== postalAddress(e.shipping_address ?? ''))
    return res.status(409).json({ code: 'quote_job_shipping_mismatch', error: `${prior.job_number} has a different shipping address from this quote. Review the agreed destination and edit the job shipping address to match, or revise and reapprove the quote, then convert again. No invoice was created.` })
  const { invId, jobId, invNum, jobNum } = tx(() => {
    const invNum = nextInvoiceNumber()
    const invId = Number(run('INSERT INTO invoices (estimate_id, contact_id, invoice_number, status, amount_due, amount_paid, due_date, created_at) VALUES (?,?,?,?,?,?,?,?)',
      id, e.contact_id, invNum, 'unpaid', e.total, 0, due, now()).lastInsertRowid)
    // Status is derived, never assumed: a fully-discounted ($0) order owes nothing, and stored as
    // 'unpaid' it was listed overdue and chased by the dunning automation for money nobody owes.
    syncInvoiceStatus(invId)
    const sched = jobScheduleFromEstimate(e, req.body)
    run(`UPDATE estimates SET status='approved', approved_at=COALESCE(approved_at,?) WHERE id=?`, now(), id)
    recordEstimateApproval(get('SELECT * FROM estimates WHERE id=?',id), { source: wasApproved ? 'legacy_record' : 'staff_conversion', actor: req.member?.name })
    if (prior) {
      if (prior.status === 'active') run('UPDATE jobs SET invoice_id=?, due_date=?, turnaround_days=?, rush=?, updated_at=? WHERE id=?',
        invId, sched.due_date, sched.turnaround_days, sched.rush, now(), prior.id)
      else run('UPDATE jobs SET invoice_id=?, updated_at=? WHERE id=?', invId, now(), prior.id)
      return { invId, jobId: prior.id, invNum, jobNum: prior.job_number }
    }
    const jobNum = nextJobNumber()
    const garmentText = (items.find((i) => i.sizes)?.description || items[0]?.description || '').split('—')[0].trim()
    // The decoration comes from the SAME line the garment does. It used to come from items[0],
    // which on two ordinary quotes is never that line: a quote that opens with a setup or
    // digitizing fee (fee lines carry no decoration), and any line priced off the shop's own
    // matrix, where estimates.js deliberately blanks `decoration` because "a line priced off the
    // shop's own sheet says what it is in the matrix headings". Either way items[0].decoration was
    // empty and the `|| 'Screen Print'` fired — 144 embroidered caps reached the board, the pick
    // ticket, the work ticket and Floor Mode as Screen Print, and the shop screens them.
    //
    // The matrix name is the fallback before the default, because matrix names ARE the decoration
    // vocabulary: 'Screen Print', 'Embroidery', 'DTF Transfer' are STOCK_SERVICES keys.
    const decoLine = items.find((i) => i.sizes && (i.decoration || i.matrix?.name))
      || items.find((i) => i.decoration || i.matrix?.name)
    const decoration = decoLine?.decoration || decoLine?.matrix?.name || 'Screen Print'
    const jobId = Number(run('INSERT INTO jobs (contact_id, estimate_id, invoice_id, job_number, title, status, stage, decoration, garment, sizes, line_sizes, quantities, due_date, turnaround_days, rush, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      e.contact_id, id, invId, jobNum, title, 'active', 'new', decoration, garmentText || null,
      JSON.stringify(sizes), JSON.stringify(lines), sizeSummary(sizes) || `${qty} pcs`,
      sched.due_date, sched.turnaround_days, sched.rush, e.notes || '', now(), now()).lastInsertRowid)
    return { invId, jobId, invNum, jobNum }
  })
  logActivity('invoice', `Estimate ${e.estimate_number} converted — invoice ${invNum}, ${prior ? `linked to the job already on the board, ${jobNum}` : `job ${jobNum}`}`, { contact_id: e.contact_id, job_id: jobId })
  // A team store whose members paid at checkout: their money goes onto this invoice now, one
  // payment row per paid order, so the balance left is what the unpaid members still owe.
  {
    const fx=[]
    try { merchStores.applyPrepayments(invId,fx) }
    catch (err) {
      // Members' money is at the processor but not on this invoice. Say so on the invoice, where
      // collections stop until someone looks, rather than only in a log nobody reads.
      console.error('store prepayments:',err.message)
      run('UPDATE invoices SET payment_review=? WHERE id=?','Team-store payments could not be applied to this invoice automatically. Check the store\'s paid orders against the payments here before collecting.',invId)
    }
    runPaymentEffects(fx)
  }
  /*
   * Convert is the THIRD writer of status='approved' and was the only one that told nobody.
   *
   * The two Approve doors — this file's own /api/estimates/:id/approve and the customer-facing
   * /p/estimate/:id/approve — both fire estimate.approved and both syncPipeline(…, 'approved').
   * Converting straight from a sent quote (Convert to invoice, which is the ordinary path when
   * the customer says yes on the phone) did neither, so a $3,600 order came back invoiced with a
   * job on the board while its opportunity sat at 'sent': the dashboard read open_value 3600 /
   * won_value 0, and win_rate counted the deal in neither half of wonN/(wonN+lostN).
   *
   * And there was no way back. Pressing Approve afterwards hits the approve-once guard above,
   * which answers {already:true} and re-fires nothing — so no route in the product could move
   * that deal to won or deliver the documented webhook. That is the failure this project treats
   * as the serious one.
   *
   * syncPipeline unconditionally: syncFromEstimate is idempotent by contract and "only ever
   * advances", so it cannot walk a Won deal backwards. fireAuto only when this convert is what
   * approved it, for the reason given at wasApproved above.
   */
  if (!wasApproved) fireAuto('estimate.approved', { estimate: get('SELECT * FROM estimates WHERE id = ?', id), contact: get('SELECT * FROM contacts WHERE id = ?', e.contact_id), total: e.total })
  syncPipeline(get('SELECT * FROM estimates WHERE id = ?', id), 'approved')
  res.json({ ok: true, invoice_id: invId, job_id: jobId, invoice_number: invNum, job_number: jobNum, job_reused: !!prior })
}))

app.get('/api/estimates/:id/pdf', wrap((req, res) => {
  const e = get('SELECT * FROM estimates WHERE id = ?', +req.params.id)
  if (!e) return res.status(404).send('Not found')
  const pdf = renderDocument('ESTIMATE', {
    doc: e, contact: savedDocumentContact(e,get('SELECT * FROM contacts WHERE id = ?', e.contact_id),'estimate'),
    settings: getSettings(), items: parse(e.items, []), upcharges: getUpcharges(),
  })
  res.type('application/pdf')
    .setHeader('Content-Disposition', `inline; filename="${e.estimate_number}.pdf"`)
  res.send(pdf)
}))

/* ================= INVOICES ================= */

app.get('/api/invoices', wrap((req, res) => {
  const status = String(req.query.status ?? '') // a repeated ?status= is an array, and node:sqlite refuses to bind one
  // Report and filter on the EFFECTIVE status so this list agrees with the dashboard's
  // money-at-risk figure, which has always been computed live from due_date.
  const today = todayIso()
  let sql = `SELECT i.*, ${EFFECTIVE_STATUS_SQL} AS status, c.name AS contact_name, c.company, e.estimate_number
    FROM invoices i
    LEFT JOIN contacts c ON c.id=i.contact_id LEFT JOIN estimates e ON e.id=i.estimate_id`
  const params = [today]
  if (status && status !== 'all') { sql += ` WHERE ${EFFECTIVE_STATUS_SQL} = ?`; params.push(today, status) }
  sql += ' ORDER BY i.id DESC'
  res.json(all(sql, ...params))
}))

app.get('/api/invoices/:id', wrap((req, res) => {
  // The stored `status` column does not know what day it is — the same defect the v1 detail route
  // carries a comment about, fixed there and not here. The LIST computes the effective status, so
  // an invoice showed as OVERDUE on the Invoices screen and the shop clicked through to a detail
  // page that said UNPAID: $848.22 reported two ways on two screens, one click apart. The mailed
  // statement did it too, printing UNPAID beside its own red 1-30 DAYS aging bucket.
  const i = get(`SELECT i.*, ${EFFECTIVE_STATUS_SQL} AS status, c.name AS contact_name, c.email AS contact_email FROM invoices i LEFT JOIN contacts c ON c.id=i.contact_id WHERE i.id=?`, todayIso(), +req.params.id)
  if (!i) return res.status(404).json({ error: 'Invoice not found' })
  const est = i.estimate_id ? get('SELECT * FROM estimates WHERE id = ?', i.estimate_id) : null
  res.json({
    ...i, ...invoiceCreditSummary(i), reversals:all('SELECT provider,provider_id,kind,status,applied_cents,amount_cents,is_test FROM payment_reversals WHERE invoice_id=? ORDER BY updated_at DESC',i.id), items: est ? parse(est.items, []) : [], payments: all('SELECT * FROM payments WHERE invoice_id = ? ORDER BY id', i.id),
    // The invoice's own totals block prints these line items and then asks for amount_due, which is
    // subtotal + tax — so without the breakdown the screen shows a table that does not add up to the
    // number beside it. The invoice carries no subtotal/tax of its own; they live on the estimate it
    // was converted from, and this is the only route that can reach them.
    subtotal: est ? est.subtotal : null, tax: est ? est.tax : null, tax_rate: est ? est.tax_rate : null,
    pay_link: shareUrl('pay', i.id), payment_provider_label:providerName(getSettings()), stripe_ready: paymentsReady(getSettings()),
    // The detail screen's "From estimate EST-1042 →" link printed an empty number without this.
    estimate_number: est ? est.estimate_number : null,
  })
}))

/** Email the customer a secure link to pay online (deposit or balance) through the shop's Stripe. */
/**
 * Amend an invoice's terms. Only the due date and PO reference — the amount comes from the estimate's
 * line items and must not be editable here, or the invoice and the quote it came from would disagree.
 *
 * Existed nowhere before: the due date was fixed at conversion and there was no way to change it, so
 * a customer who asked for Net 30 after the fact made the invoice permanently wrong (and it would
 * start reporting itself overdue, and firing overdue reminders, on the original date).
 */
app.put('/api/invoices/:id', requireRole('manager'), wrap((req, res) => {
  const id = +req.params.id
  const inv = get('SELECT * FROM invoices WHERE id = ?', id)
  if (!inv) return res.status(404).json({ error: 'Invoice not found' })
  const b = req.body || {}
  const due = String(b.due_date || '').trim()
  const addresses = postalPatch(b, inv)
  // A real calendar day — the shape alone let 2026-13-45 through, which then never reads overdue.
  if (due && !realCalendarDate(due)) return res.status(400).json({ error: 'Due date must be a real date, as YYYY-MM-DD', code: 'invalid_date' })
  tx(() => {
    run('UPDATE invoices SET due_date=?, po_number=?, billing_address=?, shipping_address=? WHERE id=?',
      due || inv.due_date, b.po_number === undefined ? inv.po_number : String(b.po_number || '').slice(0, 60), addresses.billing_address, addresses.shipping_address, id)
    if (addresses.billing_address !== inv.billing_address || addresses.shipping_address !== inv.shipping_address)
      logActivity('invoice', `${inv.invoice_number} postal addresses updated by ${req.member?.name || 'staff'}`, { contact_id: inv.contact_id })
  })
  // Recompute overdue/partial/paid against the new date rather than leaving a stale status behind.
  syncInvoiceStatus(id)
  if (due && due !== inv.due_date) logActivity('invoice', `${inv.invoice_number} due date changed ${inv.due_date} → ${due}`, { contact_id: inv.contact_id })
  res.json(get('SELECT * FROM invoices WHERE id = ?', id))
}))

/**
 * Void an invoice — the way out of an invoice raised against the wrong customer or amount.
 *
 * There was no way out. No DELETE route existed, PUT edits only the due date and PO number, and
 * the estimate behind it refuses to be deleted once converted. So an invoice sent to Lakeside High
 * that was meant for Harbor City Brewfest counted toward money owed forever, chased the wrong
 * customer on every overdue scan, and got pushed to QuickBooks — and the only fix was sqlite3 on
 * the server, which the owner of a shop does not have and should not need.
 *
 * Void rather than delete, deliberately: the invoice number was issued and a customer may have
 * seen it, so the record stays and says what happened. It simply stops being a demand for money.
 */
app.post('/api/invoices/:id/void', requireRole('manager'), wrap((req, res) => {
  const id = +req.params.id
  const inv = get('SELECT * FROM invoices WHERE id = ?', id)
  if (!inv) return res.status(404).json({ error: 'Invoice not found' })
  if (inv.status === 'void') return res.json({ ok: true, already: true, invoice: inv })
  // Money already recorded against it is a bookkeeping fact, and voiding around it would leave a
  // payment attached to nothing. Say which payments and let the human decide.
  if (Number(inv.amount_paid) > 0) {
    return res.status(409).json({
      error: `${inv.invoice_number} has ${money(inv.amount_paid)} in payments recorded against it. Refund processor payments in your merchant account, or correct mistaken manual entries, before voiding. For a partial cancellation, issue an invoice credit.`,
      code: 'invoice_has_payments',
    })
  }
  const reason = String(req.body?.reason || '').slice(0, 200)
  run("UPDATE invoices SET status = 'void', voided_at = ?, void_reason = ? WHERE id = ?", now(), reason, id)
  // The convert that raised this invoice also raised a production job, and the job kept pointing
  // at the cancelled invoice — so the board still showed work billed to nothing. Don't delete it
  // (the shop may already be printing) — just unhook it, so re-converting the estimate does not
  // leave two jobs fighting over one invoice, and say so on the timeline.
  const freed = run('UPDATE jobs SET invoice_id = NULL WHERE invoice_id = ?', id).changes
  logActivity('invoice', `${inv.invoice_number} voided${reason ? ` — ${reason}` : ''}${freed ? ' · its job is no longer billed to it' : ''}`, { contact_id: inv.contact_id })
  // An invoice already in QuickBooks has to be voided there too, or it stays live A/R in the books
  // (syncInvoiceToQboInner handles the void; one never pushed is simply left alone).
  if (inv.qbo_id) enqueueQbo(id)
  res.json({ ok: true, invoice: get('SELECT * FROM invoices WHERE id = ?', id) })
}))

app.post('/api/invoices/:id/request-payment', outboundLimit, wrap((req, res) => {
  const id = +req.params.id
  const inv = get('SELECT * FROM invoices WHERE id = ?', id)
  if (!inv) return res.status(404).json({ error: 'Invoice not found' })
  const c = get('SELECT * FROM contacts WHERE id = ?', inv.contact_id)
  // A voided invoice is a cancelled demand. POST /payments and both public pay routes were taught
  // that in v1.11.0; this one was missed, so the app would build a live pay link for a cancelled
  // document and email a real customer a real demand for money the shop had already withdrawn.
  if (refuseVoided(inv, res) || requireDocumentEmail(inv,'invoice',res,req.body)) return
  const s = getSettings()
  const balance = round2(inv.amount_due - inv.amount_paid)
  const origin = publicOrigin(req)
  const link = origin + shareUrl('pay', id)
  const deliver = s.mode_followups !== 'manual', cards = paymentsReady(s)
  // Only promise online payment when the page behind the link can take one.
  queueEmail({ contact: c, invoice_id:id,recipient_revision:inv.recipient_revision,kind: 'payment', subject: cards ? `Payment link for invoice ${inv.invoice_number}` : `Balance due on invoice ${inv.invoice_number}`,
    template: `Hi {{first_name}},\n\n${cards ? `You can pay invoice ${inv.invoice_number} (balance ${money(balance)}) securely online here:` : `Invoice ${inv.invoice_number} has a balance of ${money(balance)}. You can see it here:`}\n\n${link}\n\n${cards ? '' : 'Reply to this email to arrange payment.\n\n'}Thank you,\n{{shop_name}}`,
    vars: { shop_name: s.shop_name }, deliver })
  logActivity('note', `Payment link ${deliver ? 'sent' : 'drafted'} for ${inv.invoice_number}`, { contact_id: inv.contact_id })
  res.json({ ok: true, delivered: deliver, link, emailed_to:documentRecipient(inv).email,email_live: notifyStatus(s).shop_email,stripe_ready: cards })
}))

app.post('/api/invoices/:id/payments', wrap((req, res) => {
  const id = +req.params.id
  const inv = get('SELECT * FROM invoices WHERE id = ?', id)
  if (!inv) return res.status(404).json({ error: 'Invoice not found' })
  // A voided invoice is a cancelled demand, not a discounted one. syncInvoiceStatus deliberately
  // refuses to move a void invoice, so a payment recorded here inserted a real row, counted toward
  // Revenue MTD and went to QuickBooks — while the invoice itself still read $0.00 paid. Money that
  // exists in three places and nowhere on the document it belongs to is the worst kind of wrong.
  if (inv.status === 'void') {
    return res.status(409).json({
      error: `${inv.invoice_number} was voided — raise a new invoice before recording money against it.`,
      code: 'invoice_void',
    })
  }
  // Reject, never coerce — the same rule the v1 API's quantity fields got, on the one route in
  // the product that puts cash on an invoice. round2() starts `Number(n) || 0`, so `true` came
  // through as a $1.00 payment and `[40]` as $40.00, both with a 200, both inserted into
  // `payments`, counted in Revenue MTD, written to the customer's timeline and queued for
  // QuickBooks. A checkbox serialised into the wrong field, or a form library that posts a
  // single-value array, is enough — and the invoice then reads part-paid against money nobody
  // received. A numeric string is still accepted: that is what an HTML form posts.
  const rawAmount = req.body?.amount
  if (typeof rawAmount !== 'number' && !(typeof rawAmount === 'string' && rawAmount.trim() !== '')) {
    return res.status(400).json({ error: 'Payment amount must be a number', code: 'invalid_amount' })
  }
  // To the currency's minor unit, not always cents: a yen balance is whole yen, and comparing a
  // ¥16,109 payment against a ¥16,108.63 balance is what made a yen invoice unpayable.
  const amount = roundMoney(rawAmount)
  if (!Number.isFinite(Number(rawAmount)) || !(amount > 0)) return res.status(400).json({ error: 'Payment amount must be greater than zero', code: 'invalid_amount' })
  // Guard fat-finger over-payment: a manual entry can't exceed the remaining balance.
  const bal = roundMoney(inv.amount_due - inv.amount_paid)
  if (amount > bal + 0.01) return res.status(400).json({ error: `That's more than the ${money(bal)} balance due.` })
  // Clamp to the balance so the accepted-within-tolerance cent can't push amount_paid past
  // amount_due into a negative balance (matches what recordStripePayment already does).
  const recorded = Math.min(amount, bal)
  const method = req.body?.method || 'other'
  const note = req.body?.note || ''
  /**
   * The same cheque, recorded twice, is money the shop does not have.
   *
   * The only guard here was the over-payment check, which catches a doubled FULL payment because
   * the second one exceeds the remaining balance — and catches nothing else. Two $500 posts
   * against a $1,000 invoice both return 200, and the invoice comes back amount_paid $1,000,
   * status "paid". `invoice.paid` fires, a QuickBooks push queues, the customer is never chased
   * for the $500 they still owe, and Revenue MTD shows income that does not exist.
   *
   * It is not a rare race. The dialog's in-flight guard is per-tab, so two people at two desks
   * with the same cheque, one person on a phone and a laptop, or a re-click after a response that
   * never arrived, all walk straight past it. Recording the same amount, method and note against
   * one invoice inside two minutes is a duplicate until a human says otherwise — so this is a
   * question, not a wall: the answer names the payment it matched and how to say "yes, really".
   */
  if (req.body?.confirm !== true) {
    const since = new Date(Date.now() - 120_000).toISOString().replace('T', ' ').slice(0, 19)
    const dup = get(`SELECT id, amount, created_at FROM payments
      WHERE invoice_id = ? AND amount = ? AND COALESCE(method, '') = ? AND COALESCE(note, '') = ? AND created_at >= ?
      ORDER BY id DESC LIMIT 1`, id, recorded, method, note, since)
    if (dup) {
      return res.status(409).json({
        error: `${money(recorded)} by ${method}${note ? ` — "${note}"` : ''} was already recorded on ${inv.invoice_number} moments ago. Record it again only if it really is a second payment.`,
        code: 'duplicate_payment',
        duplicate_of: dup.id,
        recorded_at: dup.created_at,
      })
    }
  }
  run('INSERT INTO payments (invoice_id, amount, method, note, created_at) VALUES (?,?,?,?,?)',
    id, recorded, method, note, now())
  const updated = syncInvoiceStatus(id)
  logActivity('payment', `Payment ${money(recorded)} on ${inv.invoice_number} (${method})`, { contact_id: inv.contact_id })
  // Money in — walk the order card forward (never backward) and announce a payoff once.
  announceInvoicePaid(id)
  enqueueQbo(id) // money moved — the books should hear about it without anyone clicking
  res.json(updated)
}))

/**
 * Remove a recorded payment.
 *
 * Recording one writes an activity row; removing one wrote nothing. So money left the books
 * silently: Revenue MTD dropped, the invoice went back to unpaid, four lines disappeared from the
 * QuickBooks export — and the customer's timeline still read "Payment $3,600.00 on INV-1001
 * (check)", because that entry describes a payment that no longer exists. Every other money event
 * in the product logs. In a shop with staff this was the one that could not be traced to anyone.
 *
 * The row is written against the contact rather than deleted-along-with anything, so it survives.
 */
app.delete('/api/payments/:id', requireRole('manager'), wrap((req, res) => {
  const p = get('SELECT * FROM payments WHERE id = ?', +req.params.id)
  if (!p) return res.status(404).json({ error: 'Payment not found', code: 'not_found' })
  if(p.stripe_session) return res.status(409).json({error:'Verified processor entries cannot be deleted. Reconcile refunds through Payment connections.',code:'processor_payment'})
  // Already in QuickBooks: deleting it here alone leaves the books holding a payment the app no
  // longer has — and the invoice re-syncs as unpaid against it. Nothing here can delete a QBO
  // payment, so the reversal has to start there; once it has, the caller says so explicitly.
  if (p.qbo_id && req.body?.qbo_reversed !== true) return res.status(409).json({ error: 'This payment was already synced to QuickBooks. Delete or void it in QuickBooks first — removing it only here would leave your books and this invoice disagreeing. Then remove it here, confirming it was reversed in QuickBooks.', code: 'qbo_synced_payment' })
  const inv = get('SELECT invoice_number, contact_id FROM invoices WHERE id = ?', p.invoice_id)
  run('DELETE FROM payments WHERE id = ?', p.id)
  const out = syncInvoiceStatus(p.invoice_id)
  if (p.qbo_id) enqueueQbo(p.invoice_id) // the invoice's balance in QuickBooks moves with it
  logActivity('payment', `Payment ${money(p.amount)} REMOVED from ${inv?.invoice_number || `invoice #${p.invoice_id}`} (${p.method || 'other'})${p.note ? ` — ${String(p.note).slice(0, 100)}` : ''}`,
    { contact_id: inv?.contact_id ?? null })
  res.json(out)
}))

/**
 * A message the shop is told went out must be a message that could go out.
 *
 * queueEmail writes an email_log row with `to_email = contact?.email ?? ''` and only actually
 * sends `if (deliver && to)`. Three routes called it and then answered {ok:true} with a timeline
 * entry asserting delivery — "Invoice INV-1007 emailed to customer", "Payment reminder sent" —
 * for a customer with no email address at all. The shop believed it had chased the money. This is
 * the dunning path; the two siblings on the same screen already refused, which is how the
 * inconsistency was found.
 */
const requireCustomerEmail = (c, res, what) => {
  if (c?.email) return false
  res.status(400).json({
    error: `${c?.name || 'This customer'} has no email address on file, so the ${what} could not be sent. Add one on their record and try again.`,
    code: 'no_email',
  })
  return true
}
const requireDocumentEmail = (doc,type,res,body) => {
  if((body?.recipient_revision!==undefined || doc.recipient_revision>0) && body?.recipient_revision!==doc.recipient_revision) {
    res.status(409).json({error:'Document recipients changed. Reload and review the saved recipient before sending.',code:'recipient_changed'});return true
  }
  const recipient=documentRecipient(doc,type)
  if(!recipient.blocked)return false
  res.status(400).json({error:recipient.blocked+' Open Delivery contacts on this document to update it.',code:'no_email'})
  return true
}
for(const [path,type] of [['estimates','estimate'],['invoices','invoice']]) {
  app.put(`/api/${path}/:id/recipients`,requireRole('manager'),wrap((req,res)=>{
    const doc=updateDocumentRecipients(type,+req.params.id,req.body,req.member?.name || 'staff')
    res.json({...doc,recipient:documentRecipient(doc,type)})
  }))
}
/** A voided invoice is a cancelled demand. Nothing may chase money on it. */
const refuseVoided = (inv, res) => {
  if(inv.payment_review) { res.status(409).json({error:'Payment changes need review before requesting more money.',code:'payment_review'});return true }
  if (inv.status !== 'void') return false
  res.status(409).json({
    error: `${inv.invoice_number} was voided — raise a new invoice before asking the customer to pay it.`,
    code: 'invoice_void',
  })
  return true
}

app.post('/api/invoices/:id/send', outboundLimit, wrap((req, res) => {
  const inv = get('SELECT * FROM invoices WHERE id = ?', +req.params.id)
  if (!inv) return res.status(404).json({ error: 'Invoice not found' })
  const c = get('SELECT * FROM contacts WHERE id = ?', inv.contact_id)
  if (refuseVoided(inv, res) || requireDocumentEmail(inv,'invoice',res,req.body)) return
  const s = getSettings()
  queueEmail({ contact: c, invoice_id:inv.id,recipient_revision:inv.recipient_revision,kind: 'invoice', subject: `Invoice ${inv.invoice_number} from ${s.shop_name}`,
    template: s.email_template_invoice,
    vars: { contact_name: c?.name || '', invoice_number: inv.invoice_number, total: money(inv.amount_due), due_date: inv.due_date }, origin: publicOrigin(req) })
  const sentTo=documentRecipient(inv).email
  logActivity('invoice', `Invoice ${inv.invoice_number} queued to ${sentTo}`, { contact_id: inv.contact_id })
  res.json({ ok: true, emailed_to: sentTo, email_live: notifyStatus(s).shop_email })
}))

app.get('/api/invoices/:id/pdf', wrap((req, res) => {
  const i = get('SELECT * FROM invoices WHERE id = ?', +req.params.id)
  if (!i) return res.status(404).send('Not found')
  const est = i.estimate_id ? get('SELECT * FROM estimates WHERE id = ?', i.estimate_id) : null
  // Carry the real subtotal/tax onto the invoice doc so the PDF shows a proper Subtotal → Tax →
  // Total breakdown that reconciles to amount_due, instead of labeling the tax-inclusive total "Subtotal".
  const pdf = renderDocument('INVOICE', {
    doc: { ...i, ...invoiceCreditSummary(i), notes: i.payment_review ? 'PAYMENT UNDER REVIEW — Do not pay again. '+i.payment_review : i.notes, subtotal: i.credit_base ? JSON.parse(i.credit_base).subtotal : est ? est.subtotal : round2(i.amount_due), tax: i.credit_base ? JSON.parse(i.credit_base).tax : est ? est.tax : 0, total: i.amount_due, tax_rate: est?.tax_rate },
    contact: savedDocumentContact(i,get('SELECT * FROM contacts WHERE id = ?', i.contact_id),'invoice'),
    settings: getSettings(), items: est ? parse(est.items, []) : [{ description: 'Custom apparel order', qty: 1, unit_price: i.amount_due }],
    payments: all('SELECT * FROM payments WHERE invoice_id = ? ORDER BY id', i.id), upcharges: getUpcharges(),
    payUrl: publicOrigin(req) + shareUrl('pay', i.id), // QR-to-pay; lib/pdf.mjs draws it only while a balance is owed
  })
  res.type('application/pdf').setHeader('Content-Disposition', `inline; filename="${i.invoice_number}.pdf"`)
  res.send(pdf)
}))

registerCostingRoutes(app,{requireRole,listMembers})
registerProductionRoutes(app,{requireRole,hasRole,listMembers,broadcast:rtBroadcast,origin:publicOrigin,artUrl})

/* ================= JOBS / BOARD ================= */

// One list, in lib/db.mjs, so the automation engine measures against the same seven keys the
// board draws — it cannot import this file.
export const STAGES = JOB_STAGES
const STAGE_KEYS = JOB_STAGE_KEYS

// Shop TV wallboard. Revenue follows the same manager line as the rest of the app; ?money=0 lets a
// manager hide it on a screen customers can see.
app.get('/api/tv', wrap((req, res) => {
  res.json(tvSnapshot({ includeMoney: hasRole(req, 'manager') && req.query.money !== '0' }))
}))

app.get('/api/board', wrap((req, res) => {
  const statuses = listStatuses(), marks = statusMarks()
  const jobs = all(`SELECT j.*, c.name AS contact_name, c.company,
      (SELECT COUNT(*) FROM art_versions a WHERE a.job_id = j.id) AS art_count,
      (SELECT status FROM art_versions a WHERE a.job_id = j.id ORDER BY version DESC LIMIT 1) AS art_status,
      i.status AS invoice_status
    FROM jobs j LEFT JOIN contacts c ON c.id = j.contact_id LEFT JOIN invoices i ON i.id = j.invoice_id
    WHERE j.status = 'active' ORDER BY j.rush DESC, j.due_date IS NULL, j.due_date, j.sort_order, j.id`)
    .map((j) => ({ ...j, pieces: sizeTotal(parse(j.sizes, {})), shop_status: marks.get(j.id) || null }))

  // Filters are applied server-side so the counts in the column headers stay honest.
  const { assignee, filter } = req.query
  const statusId = Number(req.query.status) || 0
  const today = todayIso()
  let shown = jobs
  if (assignee && assignee !== 'all') shown = shown.filter((j) => (j.assigned_to || '') === assignee)
  if (statusId) shown = shown.filter((j) => j.shop_status?.id === statusId)
  if (filter === 'rush') shown = shown.filter((j) => j.rush)
  if (filter === 'late') shown = shown.filter((j) => j.due_date && j.due_date < today)
  if (filter === 'week') { const weekOut = isoDaysFrom(7); shown = shown.filter((j) => j.due_date && j.due_date <= weekOut) }
  if (filter === 'unpaid') shown = shown.filter((j) => j.invoice_status && j.invoice_status !== 'paid')

  const columns = STAGES.map((s) => {
    const list = shown.filter((j) => j.stage === s.key)
    return { ...s, jobs: list, pieces: list.reduce((t, j) => t + j.pieces, 0) }
  })
  res.json({
    stages: STAGES, columns, statuses,
    assignees: [...new Set(jobs.map((j) => j.assigned_to).filter(Boolean))].sort(),
    counts: { all: jobs.length, rush: jobs.filter((j) => j.rush).length,
      late: jobs.filter((j) => j.due_date && j.due_date < today).length,
      unpaid: jobs.filter((j) => j.invoice_status && j.invoice_status !== 'paid').length },
  })
}))

app.get('/api/jobs/:id', wrap((req, res) => {
  const j = get(`SELECT j.*, c.name AS contact_name, c.email AS contact_email, c.phone AS contact_phone, c.company,
    i.invoice_number, i.status AS invoice_status, i.amount_due, i.amount_paid, e.estimate_number
    FROM jobs j LEFT JOIN contacts c ON c.id=j.contact_id LEFT JOIN invoices i ON i.id=j.invoice_id
    LEFT JOIN estimates e ON e.id=j.estimate_id WHERE j.id=?`, +req.params.id)
  if (!j) return res.status(404).json({ error: 'Job not found' })
  const currentProof=latestProof({job_id:j.id})
  if(j.art_approved_at && currentProof && currentProof.status!=='approved')j.art_approved_at=null
  res.json({
    ...j,
    shop_status: statusMarks(j.id).get(j.id) || null,
    statuses: listStatuses(),
    next_step: nextStep(runNextRows(j.id)[0]),
    schedule: scheduleFor(j),
    ticket_url: shareUrl('ticket', j.id), // tokenized internal work-ticket link for staff printing
    art: all('SELECT * FROM art_versions WHERE job_id = ? ORDER BY version DESC', j.id).map((a) => ({ ...a, url: artUrl(a), drive: !!a.drive_file_id }))
      .map((a) => ({ ...a, share_url: shareUrl('art', a.id) })),
    activities: all('SELECT * FROM activities WHERE job_id = ? ORDER BY created_at DESC, id DESC LIMIT 30', j.id),
  })
}))

// Turn the job form's free-text "24 S / 60 M / 80 L / 36 XL" into a real size grid, and store it
// as `sizes`. A job created on the board never had one, so jobPieces() fell through to a
// quantities field it could not parse and returned 0 — which meant the job booked zero press
// minutes in the schedule, printed a blank size table, ordered no blanks, and reported no ROI.
const gridFromQuantities = (q) => {
  const g = parseSizeRun(String(q || ''))
  return sizeTotal(g) > 0 ? JSON.stringify(g) : null
}

app.post('/api/jobs', wrap((req, res) => {
  const b = req.body || {}
  const contactId = resolveContactId(b.contact_id, res, 'book a job')
  if (contactId == null) return
  const addresses = postalPatch(b, {}, ['shipping_address'])
  if (badDate(b.due_date)) return res.status(400).json(BAD_DATE)
  const textError = textFieldError(b, ['title', 'notes', 'quantities', 'assigned_to', 'decoration', 'garment'])
  if (textError) return res.status(400).json(textError)
  // estimate_id / invoice_id are foreign keys: a dangling id was a bare 500 (FOREIGN KEY constraint
  // failed), and another customer's quote was accepted — so the job, its tickets and its PO carried
  // one customer's name and another's order. Resolve both and hold them to this job's customer.
  const links = {}
  for (const [field, table, label] of [['estimate_id', 'estimates', 'estimate'], ['invoice_id', 'invoices', 'invoice']]) {
    const raw = b[field]
    if (raw == null || raw === '' || raw === 0 || raw === false) { links[field] = null; continue }
    const ref = Number(raw)
    if (!Number.isInteger(ref) || ref <= 0) return res.status(400).json({ error: `${field} must be an id`, code: 'invalid_reference', field })
    const row = get(`SELECT id, contact_id FROM ${table} WHERE id = ?`, ref)
    if (!row) return res.status(404).json({ error: `That ${label} does not exist.`, code: `${label}_not_found`, field })
    if (row.contact_id !== contactId) return res.status(409).json({ error: `That ${label} belongs to a different customer.`, code: 'customer_mismatch', field })
    links[field] = ref
  }
  // Status follows the column, as on every other stage-writer: a job created straight into
  // Complete was stored 'active' and sat on the floor, booking press time, forever.
  const stage = STAGE_KEYS.includes(b.stage) ? b.stage : 'new'
  const num = nextJobNumber()
  const grid = gridFromQuantities(str(b.quantities))
  // `garment` is what costFor() reads to pick the SKU the purchase order spends money on. A job
  // typed onto the board never had a way to carry one — the column existed and no route bound it —
  // so its PO came back sku:null, est_cost 0, and submitting it said "set the exact style first"
  // with no field anywhere in the product to do that in. 17 columns, 17 placeholders, 17 values.
  const id = Number(run('INSERT INTO jobs (contact_id, estimate_id, invoice_id, job_number, title, status, stage, decoration, garment, quantities, sizes, due_date, notes, assigned_to, rush, created_at, updated_at, shipping_address) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    contactId, links.estimate_id, links.invoice_id, num, str(b.title) || 'Untitled job', statusForStage(stage),
    stage, str(b.decoration) || 'Screen Print', str(b.garment).trim() || null, str(b.quantities),
    grid || '{}', String(b.due_date || '').trim() || null, str(b.notes), str(b.assigned_to), b.rush ? 1 : 0, now(), now(), Object.hasOwn(b,'shipping_address') ? addresses.shipping_address : null).lastInsertRowid)
  stampShipDate({ id, ship_date: null }, stage)
  logActivity('job', `Job ${num} created — ${str(b.title) || 'Untitled job'}`, { contact_id: contactId, job_id: id })
  res.json(get('SELECT * FROM jobs WHERE id = ?', id))
}))

app.put('/api/jobs/:id', wrap((req, res) => {
  const id = +req.params.id
  const j = get('SELECT * FROM jobs WHERE id = ?', id)
  if (!j) return res.status(404).json({ error: 'Job not found' })
  const b = req.body || {}
  const addresses = postalPatch(b, j, ['shipping_address'])
  if (badDate(b.due_date)) return res.status(400).json(BAD_DATE)
  // The one door out of a closed ring. A two-garment job that has been invoiced and part-paid had
  // NO way to have its sizes corrected — the customer adds four hoodies and the shop is stuck:
  //   PUT /api/jobs/:id      → 409 below, "edit the split per garment on the estimate"
  //   PUT /api/estimates/:id → 409 "Already invoiced — edit the invoice, not the estimate"
  //   PUT /api/invoices/:id  → 200, and touches nothing but the due date and the PO number
  //   POST .../void          → 409 "Remove those payments first" — i.e. delete a record of real
  //                            cash that is in the bank, to fix a size.
  // Every one of those refusals is correct on its own; together they are a dead end with no shell
  // to escape from. The 409 below already hands the caller the exact per-garment structure it
  // wants; this accepts it back. Validated hard, because these numbers are what the purchase
  // order spends the shop's money on.
  let explicitLines = null
  if (b.line_sizes !== undefined) {
    const refuse = (error) => res.status(400).json({ error, code: 'bad_line_sizes' })
    if (!Array.isArray(b.line_sizes) || !b.line_sizes.length) return refuse('Send line_sizes as a list of garments, each with its own size grid.')
    if (b.line_sizes.length > 50) return refuse('A job cannot carry more than 50 garment lines.')
    const out = []
    for (const [i, l] of b.line_sizes.entries()) {
      if (!l || typeof l !== 'object' || Array.isArray(l) || !l.sizes || typeof l.sizes !== 'object' || Array.isArray(l.sizes)) {
        return refuse(`Garment ${i + 1} has no size grid.`)
      }
      const sizes = {}
      for (const [size, n] of Object.entries(l.sizes)) {
        // Not Number(n): '' and null coerce to 0 and would quietly drop a size the shop typed.
        if (!Number.isInteger(n) || n < 0 || n > 1000000) return refuse(`Garment ${i + 1}: ${JSON.stringify(String(size)).slice(0, 40)} is ${JSON.stringify(n)}, which is not a piece count.`)
        // The same rule the estimate uses. These two halves disagreed: the estimate DELETED any
        // key outside SIZES, while this accepted any string at all truncated to 12 characters — so
        // a job could carry a size its own quote had thrown away, and the only thing standing
        // between a stored `<script>alert` key and the screens that render it was every render
        // site remembering to escape. One definition, and it refuses rather than dropping.
        const key = String(size).trim().toUpperCase()
        if (!SIZE_KEY.test(key)) return res.status(400).json(unknownSizes([String(size).slice(0, 24)]))
        if (n > 0) sizes[key] = n
      }
      if (!sizeTotal(sizes)) continue
      const description = str(l.description ?? l.garment ?? '').trim().slice(0, 300)
      out.push({ description, garment: (str(l.garment ?? '').trim() || description.split('—')[0].trim()).slice(0, 200), sizes })
    }
    if (!out.length) return refuse('Every garment came to zero pieces — a job has to make something.')
    explicitLines = out
  }
  // Re-derive the size grid when the quantities text changes — but never clobber a grid that came
  // from a converted estimate (which is already structured) with an empty parse of an untouched
  // free-text field. Only overwrite when the parse actually yields sizes.
  const nextQuantities = explicitLines ? sizeSummary(rollupSizes(explicitLines)) : (b.quantities ?? j.quantities)
  // …and never re-read a grid the flat box CANNOT express. There are two size vocabularies here:
  // writes are validated with SIZE_KEY, which passes the names caps and bags are really ordered in
  // — 'SM' and 'LXL' on a fitted cap, 'OS' on a tote (lib/pdf.mjs says so, and the gate holds a
  // {SM:60,LXL:60} cap order as a legitimate job) — while parseSizeRun's vocabulary is only SIZES,
  // which contains none of them. So sizeSummary({SM:60,LXL:60,OSFA:24}) is "24 OSFA / 60 SM / 60
  // LXL" and parseSizeRun reads {OSFA:24} back out of it: 144 pieces become 24.
  //
  // The job form posts the prefilled Quantities box untouched on EVERY save, so a shop changing
  // only the due date sent b.quantities and the short grid overwrote jobs.sizes AND line_sizes —
  // what the purchase order buys, what the pick ticket pulls, what the packing slip the customer
  // signs lists, what the work ticket prints and what Capacity books press time for. Toast said
  // "Job saved". Nothing was logged, because the timeline entry below only fires for an explicit
  // line_sizes write. And a pure-SM/LXL job parsed to {} instead, so the shop's correction was
  // silently discarded and its grid could not be edited from any screen at all.
  //
  // Never guess at a size the box cannot round-trip: refuse with the code board.js already opens
  // the per-garment split editor on, which writes the full SIZE_KEY vocabulary losslessly.
  if (!explicitLines && b.quantities !== undefined) {
    const cur = (Array.isArray(jobLines(j)) ? jobLines(j) : []).filter((l) => l && sizeTotal(l.sizes || {}) > 0)
    const keys = [...new Set([...cur.flatMap((l) => Object.keys(l.sizes || {})), ...Object.keys(parse(j.sizes, {}))])]
    const offGrid = keys.filter((k) => !SIZES.includes(k))
    if (offGrid.length) {
      return res.status(409).json({
        error: `${j.job_number} is sized in ${offGrid.join(', ')}, which the combined quantities box cannot re-read — edit the size grid per garment.`,
        code: 'multi_garment_quantities',
        lines: (cur.length ? cur : [{ garment: j.garment || '', sizes: parse(j.sizes, {}) }])
          .map((l) => ({ garment: l.garment || l.description || '', sizes: l.sizes })),
      })
    }
  }
  const reparsed = !explicitLines && b.quantities !== undefined ? gridFromQuantities(b.quantities) : null
  let nextSizes = explicitLines ? JSON.stringify(rollupSizes(explicitLines)) : (reparsed || j.sizes || '{}')
  // jobs.line_sizes is the per-garment grid the PO, the pick ticket, the work ticket and the print
  // package all read. It is written once at conversion, and PUT never touched it — so a shop that
  // bumped a job from 100 pieces to 150 (the ordinary case: the customer added shirts) got a board,
  // a job card and a capacity plan saying 150, while everything that BUYS or PICKS blanks still
  // said 100. The print package contradicted itself on one screen.
  let nextLines = explicitLines ? JSON.stringify(explicitLines) : j.line_sizes
  if (reparsed) {
    // jobLines(), not the raw column. line_sizes is '[]' on every job written before that column
    // existed, and on those the per-garment split lives on the estimate — jobLines() is the
    // function that knows all three sources. Reading the column alone saw "no garments here",
    // took the single-garment branch below, and MERGED a tees-and-hats job into one style: the
    // purchase order then bought 60 more tees in a size that style does not come in, at the tee's
    // price, with every warning the correct PO carried gone, and no undo. On an upgraded install
    // that is every job the shop has — and it made the split editor unreachable, because the
    // editor only opens from the 409 that could never fire.
    const stored = jobLines(j)
    const lines = Array.isArray(stored) ? stored.filter((l) => l && sizeTotal(l.sizes || {}) > 0) : []
    if (lines.length <= 1) {
      const one = lines[0] || { description: j.garment || '', garment: j.garment || '' }
      nextLines = JSON.stringify([{ ...one, sizes: JSON.parse(reparsed) }])
    } else {
      // Two or more garments cannot be re-split out of one flat "24 S / 60 M" string, and guessing
      // would put the wrong count against the wrong style on a real purchase order. Refuse, and
      // say which garments are involved so the shop knows what it is looking at.
      return res.status(409).json({
        error: `${j.job_number} covers ${lines.length} garments — edit the size split per garment on the estimate, not the combined grid.`,
        code: 'multi_garment_quantities',
        lines: lines.map((l) => ({ garment: l.garment || l.description || '', sizes: l.sizes })),
      })
    }
  }
  const nextGarment = b.garment !== undefined ? (str(b.garment).trim() || null) : j.garment
  // …and the style has to reach the line the PURCHASE ORDER reads. jobLines() takes line_sizes
  // first, so on every estimate-converted job this column was written and then ignored: the job
  // form's Garment field is captioned "What the purchase order buys", the shop typed the exact
  // style, and the PO still came back sku:null with "match the exact style first" — advice no
  // screen could follow, because the estimate behind it is 409-locked by its own invoice, the
  // invoice PUT edits only a due date, and the split editor opens only for two or more garments.
  // A quote line says "Tee", not a catalogue style, because it is written for a customer to read.
  // When the job carries exactly ONE garment line, the style just typed IS that line's style;
  // with two or more, the split editor is where each one is named.
  if (!explicitLines && b.garment !== undefined && nextGarment && nextGarment !== j.garment) {
    const cur = jobLines({ ...j, line_sizes: nextLines })
    if (Array.isArray(cur) && cur.length === 1) {
      nextLines = JSON.stringify([{ ...cur[0], description: nextGarment, garment: nextGarment }])
    }
  }
  // The ordinary form sends unchanged quantities when editing a title or date. Re-parsing
  // those may reorder size keys or materialize an equivalent legacy/estimate fallback into
  // line_sizes. Preserve the original storage when production inputs have not changed, so
  // this harmless normalization cannot revoke a staff release or detach inherited lines.
  const normalizedGrid = grid => Object.fromEntries(Object.entries(grid || {})
    .map(([size,count]) => [size,Number(count)]).filter(([,count]) => Number.isFinite(count) && count > 0)
    .sort(([a],[b]) => a.localeCompare(b)))
  const normalizedLines = lines => lines.map(line => Object.fromEntries(Object.entries({ ...line, sizes: normalizedGrid(line.sizes) })
    .sort(([a],[b]) => a.localeCompare(b))))
  if (JSON.stringify(normalizedGrid(parse(nextSizes,{}))) === JSON.stringify(normalizedGrid(parse(j.sizes,{})))) nextSizes = j.sizes
  const effectiveNext = jobLines({ ...j, garment: nextGarment, sizes: nextSizes, line_sizes: nextLines })
  if (JSON.stringify(normalizedLines(effectiveNext)) === JSON.stringify(normalizedLines(jobLines(j)))) nextLines = j.line_sizes
  const artChanged = str(b.decoration,j.decoration) !== j.decoration || nextGarment !== j.garment || nextQuantities !== j.quantities || nextSizes !== j.sizes || nextLines !== j.line_sizes
  // str() on every free-text field, not just `garment`. node:sqlite refuses to bind an object or
  // an array and — worse — reads a bare object as a NAMED-parameter bag, so `{"title":{"a":1}}`
  // came back "Unknown named parameter" and the route answered a bare 500 with no field named and
  // nothing the caller could act on. str() was written for exactly this and was applied to one
  // field out of seven. An omitted field still means "leave it alone"; a malformed one now falls
  // back to what was already stored rather than taking the route down.
  tx(() => {
  run('UPDATE jobs SET title=?, decoration=?, garment=?, quantities=?, sizes=?, line_sizes=?, due_date=?, notes=?, assigned_to=?, rush=?, updated_at=?, shipping_address=? WHERE id=?',
    str(b.title, j.title), str(b.decoration, j.decoration), nextGarment, nextQuantities, nextSizes, nextLines, b.due_date === undefined ? j.due_date : (String(b.due_date ?? '').trim() || null),
    // `??` on every other field, and `b.rush ? 1 : 0` on this one — so any partial update cleared
    // it. PUT /api/jobs/:id {notes:"..."} took a job off RUSH: it dropped down the board's sort,
    // lost its badge on the work ticket and on Today, and stopped being counted by the Rush filter.
    // Nothing said so, and nothing on the job records that it ever was one.
    str(b.notes, j.notes), str(b.assigned_to, j.assigned_to), b.rush === undefined ? (j.rush ? 1 : 0) : (b.rush ? 1 : 0), now(), addresses.shipping_address, id)
  if (addresses.shipping_address !== j.shipping_address)
    logActivity('job', `${j.job_number} shipping address updated by ${req.member?.name || 'staff'}`, { contact_id: j.contact_id, job_id: id })
  if (artChanged) {
    touchProofWorkflow(id,req.member?.name,'Production garment, decoration or quantities changed; technical review required again')
  }
  // A split change moves what the shop BUYS, on a job that may already have blanks on order, so
  // it goes on the timeline rather than happening silently between two screens.
  if (explicitLines && nextLines !== j.line_sizes) {
    logActivity('job', `${j.job_number} size split changed — ${nextQuantities || 'no sizes'}`, { contact_id: j.contact_id, job_id: id })
  }
  })
  if (artChanged) artProductionChanged(id)
  res.json(get('SELECT * FROM jobs WHERE id = ?', id))
}))

app.patch('/api/jobs/:id/stage', wrap((req, res) => {
  const id = +req.params.id
  const j = get('SELECT * FROM jobs WHERE id = ?', id)
  if (!j) return res.status(404).json({ error: 'Job not found' })
  const stage = req.body?.stage
  if (!STAGE_KEYS.includes(stage)) return res.status(400).json({ error: `Unknown stage: ${stage}` })
  // The guard its twin at PATCH /api/opportunities/:id/stage has carried since v1.14.0, with a
  // comment describing this exact bug — and the job board, which is the one people actually drag
  // all day, never got it. An object 500'd (node:sqlite reads a bare object as a named-parameter
  // bag, so the error is "Unknown named parameter"), and "1e400" wrote Infinity into the column
  // the board orders its cards by, after which that job sorts nowhere in particular forever.
  let order = j.sort_order
  if (req.body?.sort_order != null) {
    order = Number(req.body.sort_order)
    if (!Number.isFinite(order)) return res.status(400).json({ error: 'sort_order must be a number', code: 'invalid_sort_order' })
  }
  try { guardWorkflowStage(id,stage) } catch(e) { return res.status(e.status||409).json({error:e.message}) }
  moveJobStage(j, stage, req.member?.name, order)
  res.json(get('SELECT * FROM jobs WHERE id = ?', id))
}))

/** The board's own move, shared by the column drag and by choosing one of the shop's statuses. */
function moveJobStage(j, stage, actor, order = j.sort_order) {
  const id = j.id
  run('UPDATE jobs SET stage=?, sort_order=?, status=?, updated_at=? WHERE id=?', stage, order, stage === 'complete' ? 'complete' : 'active', now(), id)
  stampShipDate(j, stage)
  if (stage !== j.stage) {
    const label = STAGES.find((s) => s.key === stage).label
    // Every transition is recorded so the job's timeline is complete. Tagged `board`, not `scan`:
    // a kanban drag is not evidence a press ran, and only scans feed the ROI labor measurement.
    run("INSERT INTO job_scans (job_id, from_stage, to_stage, actor, source, created_at) VALUES (?,?,?,?,'board',?)", id, j.stage, stage, actor || 'board', now())
    logActivity('stage', `${j.job_number} moved to ${label}`, { contact_id: j.contact_id, job_id: id })
    fireAuto('job.stage', { job: get('SELECT * FROM jobs WHERE id = ?', id), contact: get('SELECT * FROM contacts WHERE id = ?', j.contact_id) })
  }
  orderFollowsJob({ estimate_id: j.estimate_id, stage })
  rtBroadcast('board', { job_id: id, stage, from: j.stage, actor: 'you' })
}
/** Real progress on the floor walks an order card that is already in play forward, never back. */
function orderFollowsJob(job) {
  const to = JOB_TO_ORDER[job.stage]
  if (to && job.estimate_id && get('SELECT stage_moved_at FROM estimates WHERE id = ?', job.estimate_id)?.stage_moved_at) advanceOrder(job.estimate_id, to)
}

/* The shop's own statuses: names and colors inside the seven columns. See lib/job-statuses.mjs. */
app.get('/api/job-statuses', wrap((req, res) => res.json({
  statuses: statusesWithCounts(), stages: STAGES, colors: STATUS_COLORS, suggestions: SUGGESTED_STATUSES, can_manage: hasRole(req, 'manager'),
})))
app.put('/api/job-statuses', requireRole('manager'), wrap((req, res) => {
  try {
    const statuses = saveStatuses(req.body?.statuses)
    rtBroadcast('board', { actor: 'you' })
    res.json({ statuses })
  } catch (e) { if (e.expose) return res.status(e.status).json({ error: e.message, code: e.code }); throw e }
}))
app.put('/api/jobs/:id/status', wrap((req, res) => {
  const j = get('SELECT * FROM jobs WHERE id = ?', +req.params.id)
  if (!j) return res.status(404).json({ error: 'Job not found' })
  const wanted = req.body?.status_id ?? null
  let status = null
  try { if (wanted !== null) status = findStatus(wanted) }
  catch (e) { return res.status(e.status || 400).json({ error: e.message, code: e.code }) }
  if (status && status.stage !== j.stage) {
    try { guardWorkflowStage(j.id, status.stage) } catch (e) { return res.status(e.status || 409).json({ error: e.message }) }
    moveJobStage(j, status.stage, req.member?.name)
  }
  // An automation on the stage move may have carried the job somewhere else already. Marking it
  // now would show a status from a column it has left, so read the job again.
  const fresh = get('SELECT * FROM jobs WHERE id = ?', j.id)
  if (!status || fresh.stage === status.stage) {
    if (markJob(j.id, status?.id ?? null, req.member?.name)) {
      logActivity('stage', status ? `${j.job_number} is now “${status.name}”` : `${j.job_number} status cleared`, { contact_id: j.contact_id, job_id: j.id })
      if (status) fireAuto('job.status', { job: fresh, shop_status: status, contact: get('SELECT * FROM contacts WHERE id = ?', j.contact_id) })
      rtBroadcast('board', { job_id: j.id, stage: fresh.stage, from: j.stage, actor: 'you' })
    }
  }
  const after = get('SELECT * FROM jobs WHERE id = ?', j.id)
  res.json({ ...after, shop_status: statusMarks(j.id).get(j.id) || null })
}))


/* ---- Shop-floor scan loop ----
 * A phone camera reads the Code 128 on the work ticket → the job card appears → one tap
 * advances the stage. Every scan is a timestamped transition in job_scans, which is where
 * ROI's labor ACTUALS come from — operators never type, they scan (the only version of
 * floor data capture that survives contact with a real shop). */

const scanJobPayload = (j) => {
  const idx = STAGES.findIndex((s) => s.key === j.stage)
  const next = idx >= 0 && idx < STAGES.length - 1 ? STAGES[idx + 1] : null
  return {
    id: j.id, job_number: j.job_number, title: j.title, stage: j.stage,
    stage_label: STAGES.find((s) => s.key === j.stage)?.label || j.stage,
    next_stage: next ? { key: next.key, label: next.label } : null,
    workflow: productionWorkflow(j.id),
    stages: STAGES, due_date: j.due_date, rush: !!j.rush, decoration: j.decoration || '',
    contact_name: get('SELECT name FROM contacts WHERE id = ?', j.contact_id)?.name || '',
    pieces: sizeTotal(parse(j.sizes, {})),
    minutes_in_production: laborActualMinutes(j.id).minutes,
    minutes_open: laborActualMinutes(j.id).open,
    scans: all('SELECT to_stage, actor, source, created_at FROM job_scans WHERE job_id = ? ORDER BY id DESC LIMIT 6', j.id),
  }
}

/**
 * Resolve a scanned/typed code to a job. Accepts "JOB-1042", "job 1042", "1042", or a ticket URL.
 *
 * Anchored on the WHOLE string. The old pattern scavenged trailing digits from anything, so an
 * unrelated barcode (a garment SKU, a shipping label) ending in a job's digits opened that job —
 * and one tap then advanced a stage on the wrong order. Express has already percent-decoded the
 * param, so it must not be decoded again (a stray '%' threw URIError and 500'd the lookup).
 */
app.get('/api/scan/:code', wrap((req, res) => {
  const raw = String(req.params.code || '').trim()
  const candidates = []
  const qr = raw.match(/\/#\/production\/jobs\/(\d+)\?shop=([a-zA-Z0-9_-]+)$/)
  if(qr && qr[2]!==(req.tenant?.slug||'local'))return res.status(403).json({error:'This label belongs to another shop.'})
  const ticket = raw.match(/\/p\/ticket\/(\d+)/) || qr
  const digits = raw.match(/^(?:job[-\s_]?)?(\d{1,10})$/i)
  if (digits) candidates.push(`JOB-${digits[1]}`)
  candidates.push(raw.toUpperCase().replace(/\s+/g, ''))
  candidates.push(raw.toUpperCase())
  let j = null
  if (ticket) j = get('SELECT * FROM jobs WHERE id = ?', Number(ticket[1]))
  for (const c of candidates) {
    if (j) break
    j = get('SELECT * FROM jobs WHERE upper(job_number) = ?', c)
  }
  if (!j) return res.status(404).json({ error: `No job matches “${raw}”` })
  res.json(scanJobPayload(j))
}))

/** Advance (or move) a job from a scan. Same side effects as a board move, plus the scan row. */
app.post('/api/scan', wrap((req, res) => {
  const b = req.body || {}
  const j = get('SELECT * FROM jobs WHERE id = ?', Number(b.job_id))
  if (!j) return res.status(404).json({ error: 'Job not found' })
  const stage = String(b.to_stage || '')
  if (!STAGE_KEYS.includes(stage)) return res.status(400).json({ error: `Unknown stage: ${stage}` })
  try { guardWorkflowStage(j.id,stage) } catch(e) { return res.status(e.status||409).json({error:e.message}) }
  if (stage !== j.stage) {
    run('UPDATE jobs SET stage=?, status=?, updated_at=? WHERE id=?', stage, stage === 'complete' ? 'complete' : 'active', now(), j.id)
    stampShipDate(j, stage)
    orderFollowsJob({ estimate_id: j.estimate_id, stage })
    run("INSERT INTO job_scans (job_id, from_stage, to_stage, actor, note, source, created_at) VALUES (?,?,?,?,?,'scan',?)",
      j.id, j.stage, stage, req.member?.name || 'floor', String(b.note || '').slice(0, 300), now())
    const label = STAGES.find((s) => s.key === stage).label
    logActivity('stage', `${j.job_number} scanned to ${label}`, { contact_id: j.contact_id, job_id: j.id })
    fireAuto('job.stage', { job: get('SELECT * FROM jobs WHERE id = ?', j.id), contact: get('SELECT * FROM contacts WHERE id = ?', j.contact_id) })
    rtBroadcast('board', { job_id: j.id, stage, from: j.stage, actor: 'scan' })
  }
  res.json(scanJobPayload(get('SELECT * FROM jobs WHERE id = ?', j.id)))
}))

/**
 * Deleting a job with a purchase order still out at the distributor.
 *
 * A submitted PO is a real, chargeable order: blanks are on a truck. purchase_orders.job_id is
 * ON DELETE SET NULL and purchaseOrdersForJob() is keyed on exactly that column, so deleting the
 * job never lost the order — it lost every way of ever seeing it again. There is no purchase-order
 * list screen anywhere in the product; all three references in public/js are keyed on a job id.
 * The activity row went too (activities.job_id CASCADEs), so the customer's timeline did not
 * mention it either. Reproduced: PSC-JOB-1002, 180 pieces, $1,080, S&S order SS-88213 — after the
 * delete, purchasing could see nothing at all, and 180 shirts arrived against an order no screen
 * in the shop knew about. The confirm dialog said only "and its art versions will be removed".
 *
 * So: refuse while the order is still open, and name it, and say what to do. Once it has been
 * received or closed — which the receiving card on the job page can already do — the delete goes
 * through, so this is a step to take rather than a wall to hit. A draft or failed PO never went
 * anywhere and never blocks: that is the case deleting is the right answer to.
 */
const PO_STILL_OUT = ['submitting', 'submission_uncertain', 'submitted', 'placed_manually', 'partial']
app.delete('/api/jobs/:id', requireRole('manager'), wrap((req, res) => {
  const id = +req.params.id
  const j = get('SELECT * FROM jobs WHERE id = ?', id)
  if (!j) return res.status(404).json({ error: 'Job not found', code: 'not_found' })
  if (get('SELECT 1 FROM shipping_records WHERE job_id=?',id))
    return res.status(409).json({code:'shipping_history_retained',error:'This job has shipment history. Keep the job so its dispatch and correction records remain available.'})
  const pos = purchaseOrdersForJob(id)
  const out = pos.filter((p) => PO_STILL_OUT.includes(String(p.status)) && poAlreadySent(p))
  if (out.length) {
    return res.status(409).json({
      code: 'job_has_purchase_order',
      error: `${j.job_number} has ${out.length === 1 ? 'a purchase order that is still out' : `${out.length} purchase orders still out`} — `
        + `${out.map((p) => `${p.po_number || 'PO'} (${p.ordered} pcs${p.order_id ? `, ${p.supplier || 'supplier'} order ${p.order_id}` : ''}, ${String(p.status).replace('_', ' ')})`).join(', ')}. `
        + `Receive it on this job, or short-close it if the rest is not coming, and then delete. Deleting now would leave the blanks with nothing to receive them against, and no screen that could find the order again.`,
      purchase_orders: out.map((p) => ({ id: p.id, po_number: p.po_number, supplier: p.supplier, status: p.status, order_id: p.order_id, ordered: p.ordered, received: p.received, est_cost: p.est_cost })),
    })
  }
  // Written against the CONTACT, not the job: activities.job_id cascades, so a row carrying one
  // would be deleted by the very statement it exists to record.
  const settled = pos.filter((p) => poAlreadySent(p))
  logActivity('job', `Job ${j.job_number} deleted — ${j.title || 'Untitled'}`
    + (settled.length ? ` (purchase order${settled.length === 1 ? '' : 's'} ${settled.map((p) => p.po_number || `#${p.id}`).join(', ')} had already been received)` : ''),
    { contact_id: j.contact_id })
  run('DELETE FROM jobs WHERE id = ?', id)
  res.json({ ok: true })
}))

/* ================= ART / PREPRESS ================= */

app.get('/api/art', wrap((_req, res) => {
  res.json(all(`SELECT a.*, j.job_number, j.title AS job_title, j.due_date, c.name AS contact_name
    FROM art_versions a JOIN jobs j ON j.id = a.job_id LEFT JOIN contacts c ON c.id = j.contact_id
    WHERE a.id=(SELECT newest.id FROM art_versions newest WHERE newest.job_id=a.job_id ORDER BY newest.version DESC,newest.id DESC LIMIT 1)
    ORDER BY a.created_at DESC, a.id DESC`).map((a) => ({ ...a, url: artUrl(a), share_url: shareUrl('art', a.id, a.share_key) })))
}))

// Art must actually be art: allowed types only, and the magic bytes must match — a text file or
// a corrupt PNG must never become a customer-facing proof with a broken image.
const ART_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'application/pdf'])
// multer writes the upload to disk BEFORE the handler runs, so any early return that does not go
// on to keep the file must delete it — otherwise every rejected upload leaks a file. The 404 paths
// (uploading art against a job or estimate that does not exist) did not, so a loop of uploads to a
// nonexistent id filled the disk. Call this on every non-keeping return from an upload route.
const dropUpload = (req) => { if (req.file?.path) { try { unlinkSync(req.file.path) } catch { /* already gone */ } } }

function validArtFile(file) {
  if (!ART_MIMES.has(file.mimetype)) return `Unsupported file type (${file.mimetype}) — use PNG, JPG, WebP, SVG, or PDF`
  try {
    const fd = readFileSync(file.path)
    const ok =
      (file.mimetype === 'image/png' && fd.length > 8 && fd[0] === 0x89 && fd[1] === 0x50 && fd[2] === 0x4e && fd[3] === 0x47) ||
      (file.mimetype === 'image/jpeg' && fd.length > 3 && fd[0] === 0xff && fd[1] === 0xd8) ||
      (file.mimetype === 'image/webp' && fd.length > 12 && fd.slice(8, 12).toString('ascii') === 'WEBP') ||
      (file.mimetype === 'image/svg+xml' && /<svg[\s>]/i.test(fd.slice(0, 2048).toString('utf8'))) ||
      (file.mimetype === 'application/pdf' && fd.slice(0, 5).toString('ascii') === '%PDF-')
    if (!ok) return 'That file is corrupt or mislabeled — re-export it and try again'
  } catch { return 'Could not read the uploaded file' }
  return null
}

const artActor = req => ({ name: req.member?.name || 'Staff', id: req.member?.id || null })
const productionArtResponse = (jobId, state = artProduction.getArtProduction(jobId)) => {
  const file = asset => ({ ...asset, url: `/api/jobs/${jobId}/art-assets/${asset.id}/download` })
  const proof = state.appearance && get('SELECT * FROM art_versions WHERE job_id=? AND id=?',jobId,state.appearance.id)
  return {
    ...state,
    appearance: state.appearance ? { ...state.appearance, url: proof ? artUrl(proof) : null } : null,
    source_files: state.source_files.map(file), production_files: state.production_files.map(file),
    allowed_upload_types: ART_ASSET_EXTENSIONS, max_file_bytes: ART_ASSET_LIMIT,
    validation: 'Files are stored unchanged. Technical release records a staff review, not automatic machine or stitch validation.',
  }
}
const artProductionChanged = jobId => { rtBroadcast('production',{}); rtBroadcast('board',{job_id:jobId}) }

const catalogTenant = req => String(req.tenant?.id ?? 'single-tenant')
const catalogResponses = new Map()
let activeCatalogResponses = 0
const catalogResponseLimit = (req,res,next) => {
  const tenant = catalogTenant(req), active = catalogResponses.get(tenant) || 0
  if (activeCatalogResponses >= 4 || active >= 2) { res.setHeader('Retry-After','3'); return res.status(429).json({error:'Photo downloads are busy. Try again shortly.',code:'catalog_response_busy'}) }
  activeCatalogResponses++; catalogResponses.set(tenant,active+1)
  let released = false
  const release = () => {
    if (released) return
    released = true; clearTimeout(timer); activeCatalogResponses--
    const remaining = (catalogResponses.get(tenant) || 1)-1
    if (remaining) catalogResponses.set(tenant,remaining); else catalogResponses.delete(tenant)
  }
  // Keep the lease through outgoing socket flush, not only the supplier fetch. Slow clients
  // cannot accumulate an unbounded number of retained 10 MiB response buffers.
  const timer = setTimeout(() => { res.destroy(); release() },30000)
  timer.unref?.(); res.once('finish',release); res.once('close',release)
  next()
}
/**
 * Real garments for mockups, from the shop's S&S and SanMar logins. Names, colors, size charts and
 * photos only: no price ever leaves these routes.
 */
const catalogRun = (scopeOf, loginsOf, what) => wrap(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store')
  try {
    const scope = scopeOf(req), creds = loginsOf(req)
    if (what === 'photo') {
      const { bytes, mime } = await catalog.photo({ scope, token: req.query.t })
      if (req.aborted || res.destroyed) return
      res.setHeader('Cache-Control', 'private, max-age=3600')
      res.setHeader('Content-Type', mime); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
      return res.send(bytes)
    }
    if (what === 'status') return res.json({ ss: !!creds.ss, sanmar: !!creds.sanmar })
    if (!creds.ss && !creds.sanmar) return res.status(422).json({ error: 'Connect S&S Activewear or SanMar to see their garments.', code: 'catalog_not_connected' })
    if (what === 'search') return res.json(await catalog.search({ scope, creds, q: String(req.query.q || '') }))
    res.json(await catalog.style({ scope, creds, supplier: req.params.supplier, id: req.params.id }))
  } catch (error) {
    if (req.aborted || res.destroyed) return
    if (error.catalogSafe) return res.status(error.status).json({ error: error.message, code: error.code })
    throw error
  }
})
const shopLogins = (req) => catalogLogins(getSettings(), process.env, { sharedServer: !!req.tenant })
for (const [path, what] of [['status', 'status'], ['search', 'search'], ['style/:supplier/:id', 'style'], ['photo', 'photo']]) {
  app.get(`/api/garments/${path}`, catalogRun(catalogTenant, shopLogins, what))
  // The free mockup maker on the website. Off unless the server's owner turns it on, and it only ever
  // uses the login set aside for looking at garments, never a shop's.
  app.get(`/api/embed/garments/${path}`, rateLimit({ max: what === 'photo' ? 400 : 60, keyFn: clientIp, message: 'That is a lot of lookups. Try again in a few minutes.' }), catalogRun(() => 'website', () => process.env.CATALOG_PUBLIC === '1' ? catalogLogins({}, process.env, { sharedServer: true }) : { ss: null, sanmar: null }, what))
}
app.get('/api/catalog/ss/products/:sku/media', wrap(async (req,res) => {
  res.setHeader('Cache-Control','private, no-store')
  try { res.json(await catalogMedia.resolveProduct({tenant:catalogTenant(req),sku:req.params.sku,settings:getSettings()})) }
  catch (error) {
    if (error.catalogSafe) return res.status(error.status).json({error:error.message,code:error.code})
    throw error
  }
}))
app.get('/api/catalog/ss/media/:mediaId', catalogResponseLimit, wrap(async (req,res) => {
  let media
  try { media = await catalogMedia.fetchMedia({tenant:catalogTenant(req),media_id:req.params.mediaId}) }
  catch (error) {
    if (req.aborted || res.destroyed) return
    if (error.catalogSafe) return res.status(error.status).json({error:error.message,code:error.code})
    throw error
  }
  if (req.aborted || res.destroyed) return
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('Content-Type',media.mime)
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'")
  res.setHeader('X-PSC-Media-Ticket',media.ticket)
  res.send(media.bytes)
}))

async function inspectMockupFile(file,limit) {
  const bad = message => Object.assign(new Error(message),{status:400,expose:true,code:'invalid_mockup_file'})
  if (!file) throw bad('Choose a product photo and artwork, then save the preview again.')
  const handle = await openFile(file.path,'r')
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size < 1 || stat.size > limit) throw bad(`Choose an image up to ${limit / 1024 / 1024} MiB.`)
    // Read a fixed-size buffer, not an unbounded read of a file that could grow. Pixel payloads
    // remain compressed; the shared parser skips them to inspect container metadata only.
    const bytes = Buffer.alloc(stat.size)
    let position = 0
    while (position < bytes.length) {
      const {bytesRead} = await handle.read(bytes,position,Math.min(65536,bytes.length-position),position)
      if (!bytesRead) throw bad('An upload changed while saving. Keep the draft and retry.')
      position += bytesRead
    }
    if ((await handle.stat()).size !== stat.size) throw bad('An upload changed while saving. Keep the draft and retry.')
    const header = readRasterHeader(bytes)
    if (header.animated) throw bad('Use a still PNG, JPEG or WebP image for this mockup.')
    const extensions = {png:['.png'],jpeg:['.jpg','.jpeg'],webp:['.webp']}
    if (!extensions[header.format]?.includes(extname(file.originalname || '').toLowerCase())) throw bad('The image format does not match its filename. Export a still PNG, JPEG or WebP and retry.')
    return {filename:file.filename,original_name:file.originalname,mime:header.mime,size:stat.size,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),header}
  } finally { await handle.close() }
}

app.post('/api/jobs/:id/mockup-compositions', mockupSaveLimit,
  mockupUpload.fields([{name:'photo',maxCount:1},{name:'artwork',maxCount:1},{name:'proof',maxCount:1}]), reTenant, wrap(async (req,res) => {
  req.mockupWork.processing = true
  const staged = Object.values(req.files || {}).flat()
  let result, failure
  try {
    const jobId = +req.params.id
    if (!get('SELECT id FROM jobs WHERE id=?',jobId)) throw Object.assign(new Error('Job not found.'),{status:404,expose:true,code:'job_not_found'})
    if (req.aborted || res.destroyed) return
    const body = req.body || {}
    // This is a flat form. Never coerce multipart arrays/objects into numeric or string fields.
    if (typeof body.revision !== 'string' || !/^(0|[1-9]\d{0,15})$/.test(body.revision) || !Number.isSafeInteger(Number(body.revision))) {
      throw Object.assign(new Error('Refresh the job version before saving this draft.'),{status:400,expose:true,code:'invalid_mockup_revision'})
    }
    if (typeof body.request_id !== 'string' || (body.media_ticket !== undefined && typeof body.media_ticket !== 'string')) {
      throw Object.assign(new Error('The mockup save fields are invalid. Keep the draft and retry.'),{status:400,expose:true,code:'invalid_mockup_fields'})
    }
    let recipe
    try { if (typeof body.recipe !== 'string' || body.recipe.length > 8192) throw Error(); recipe = JSON.parse(body.recipe) }
    catch { throw Object.assign(new Error('The mockup settings are incomplete. Keep the draft and save again.'),{status:400,expose:true,code:'invalid_mockup_recipe'}) }
    const photo = await inspectMockupFile(req.files?.photo?.[0],MOCKUP_LIMITS.inputBytes)
    const artwork = await inspectMockupFile(req.files?.artwork?.[0],MOCKUP_LIMITS.inputBytes)
    const proof = await inspectMockupFile(req.files?.proof?.[0],MOCKUP_LIMITS.outputBytes)
    if (req.aborted || res.destroyed) return
    const replayOnly = !!get('SELECT 1 FROM mockup_composition_receipts WHERE job_id=? AND request_id=?',jobId,body.request_id)
    // A lost response may be retried after its catalog ticket expires. Verify the signed
    // identity/digest anyway, then require an exact existing receipt; never mint a new save.
    const provenance = body.media_ticket ? catalogMedia.verifyTicket({tenant:catalogTenant(req),ticket:body.media_ticket,sha256:photo.sha256,allowExpired:replayOnly}) : null
    result = saveMockupComposition(jobId,{
      revision:Number(body.revision),
      request_id:body.request_id,recipe,photo,artwork,proof,provenance,replay_only:replayOnly,
    },artActor(req))
    artProductionChanged(jobId)
  } catch (error) {
    failure = error
  } finally {
    // A successful retry has fresh temporary filenames but refers to the original saved files.
    // Keep any committed ownership; failures and exact retries discard only unowned uploads.
    for (const file of staged) {
      try {
        const owned = get('SELECT 1 FROM art_assets WHERE filename=? UNION ALL SELECT 1 FROM art_versions WHERE filename=? LIMIT 1',file.filename,file.filename)
        if (!owned) { try { unlinkSync(file.path) } catch { /* already removed */ } }
      } catch { /* uncertain database state: preserve the uploaded bytes */ }
    }
    req.mockupWork.release()
  }
  if (failure) {
    if (failure.expose && Number.isInteger(failure.status) && failure.status >= 400 && failure.status < 500) return res.status(failure.status).json({error:failure.message,code:failure.code})
    throw failure
  }
  res.json(result)
}))

app.get('/api/jobs/:id/art-production', wrap((req,res) => {
  res.json(productionArtResponse(+req.params.id))
}))

app.post('/api/jobs/:id/art-assets', upload.single('file'), reTenant, wrap(async (req,res) => {
  const jobId = +req.params.id
  if (!get('SELECT id FROM jobs WHERE id=?',jobId)) { dropUpload(req); return res.status(404).json({error:'Job not found'}) }
  if (!req.file) return res.status(400).json({error:'Choose an original artwork or prepared production file.'})
  try {
    const metadata = await inspectArtAsset(req.file)
    const state = artProduction.addArtAsset(jobId, {
      revision: req.body?.revision === '' || req.body?.revision === undefined ? null : Number(req.body.revision),
      role: req.body?.role, filename: req.file.filename, original_name: req.file.originalname, ...metadata,
    }, artActor(req))
    artProductionChanged(jobId)
    res.json(productionArtResponse(jobId,state))
  } catch (error) {
    // Keep a file once any committed row owns it, even if preparing the response later failed.
    try { if (!get('SELECT id FROM art_assets WHERE filename=?',req.file.filename)) dropUpload(req) } catch { /* uncertain database state: preserve original bytes */ }
    throw error
  }
}))

app.get('/api/jobs/:jobId/art-assets/:assetId/download', wrap((req,res) => {
  const asset = get('SELECT * FROM art_assets WHERE job_id=? AND id=?',+req.params.jobId,+req.params.assetId)
  if (!asset || !SAFE_UPLOAD_NAME.test(asset.filename) || asset.filename.includes('..')) return res.status(404).end()
  const path = join(UPLOADS,asset.filename)
  if (!existsSync(path)) return res.status(404).json({error:'The stored file is missing. Restore it from a backup or upload a new version for review.'})
  res.setHeader('Cache-Control','private, no-store')
  // Source, separation and stitch files are authenticated attachments, never public proof URLs.
  // Anchor the validated basename at UPLOADS. An absolute pathname makes Express treat an
  // operator's hidden parent directory (for example ~/.local) as a forbidden dotfile.
  res.download(asset.filename,asset.original_name,{root:UPLOADS,dotfiles:'deny',headers:{'Content-Type':'application/octet-stream','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"}})
}))

app.post('/api/jobs/:id/art-release', requireRole('manager'), wrap(async (req,res) => {
  const jobId = +req.params.id, body = req.body || {}
  const job = get('SELECT art_revision FROM jobs WHERE id=?',jobId)
  if (!job) return res.status(404).json({error:'Job not found'})
  if (!Number.isSafeInteger(body.revision) || job.art_revision !== body.revision) return res.status(409).json({error:'Artwork changed. Refresh the files and review the current version before releasing.'})
  if (body.reviewed_confirmed !== true) return res.status(400).json({error:'Confirm that you reviewed the selected files in your production software.'})
  if (!Array.isArray(body.production_asset_ids) || body.production_asset_ids.length < 1 || body.production_asset_ids.length > 20 || (body.source_asset_ids !== undefined && (!Array.isArray(body.source_asset_ids) || body.source_asset_ids.length > 20))) return res.status(400).json({error:'Choose 1–20 prepared production files and at most 20 originals.'})
  const ids = [...(Array.isArray(body.production_asset_ids) ? body.production_asset_ids : []), ...(Array.isArray(body.source_asset_ids) ? body.source_asset_ids : [])]
  if (ids.length > 40) return res.status(400).json({error:'Review at most 20 original files and 20 production files at a time.'})
  // Stream the selected originals once before review. This hashes bytes; no server image decoding,
  // rendering, separation or machine execution occurs. The module rechecks the revision after I/O.
  for (const id of new Set(ids)) {
    if (!Number.isSafeInteger(id)) return res.status(400).json({error:'Choose files from this job.'})
    const asset = get('SELECT * FROM art_assets WHERE job_id=? AND id=?',jobId,id)
    if (!asset || !SAFE_UPLOAD_NAME.test(asset.filename) || asset.filename.includes('..')) return res.status(400).json({error:'Choose files from this job.'})
    let inspected
    try { inspected = await inspectArtAsset({path:join(UPLOADS,asset.filename),originalname:asset.original_name}) }
    catch { return res.status(409).json({error:'A selected file is missing or changed. Restore it or upload a new version before releasing this job.',code:'art_asset_changed'}) }
    if (inspected.sha256 !== asset.sha256 || inspected.size !== asset.size) return res.status(409).json({error:'A selected file changed outside the CRM. Upload it as a new file and review it again.',code:'art_asset_changed'})
  }
  const state = artProduction.releaseArt(jobId,body,artActor(req))
  artProductionChanged(jobId)
  res.json(productionArtResponse(jobId,state))
}))

app.post('/api/jobs/:id/art-production/require', requireRole('manager'), wrap((req,res) => {
  const state = artProduction.requireArtRelease(+req.params.id,req.body || {},artActor(req))
  artProductionChanged(+req.params.id)
  res.json(productionArtResponse(+req.params.id,state))
}))

app.post('/api/jobs/:id/art-release/revoke', requireRole('manager'), wrap((req,res) => {
  const state = artProduction.revokeArtRelease(+req.params.id,req.body || {},artActor(req))
  artProductionChanged(+req.params.id)
  res.json(productionArtResponse(+req.params.id,state))
}))

app.post('/api/jobs/:id/art', upload.single('file'), reTenant, wrap(async (req, res) => {
  const jobId = +req.params.id
  const j = get('SELECT * FROM jobs WHERE id = ?', jobId)
  if (!j) { dropUpload(req); return res.status(404).json({ error: 'Job not found' }) }
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' })
  const artErr = validArtFile(req.file)
  if (artErr) { try { unlinkSync(req.file.path) } catch {} return res.status(400).json({ error: artErr }) }

  // When the shop has connected Google Drive, store the art in THEIR Drive and drop the local copy —
  // that's the whole point (we don't host unlimited storage). Any Drive failure falls back to local
  // so an upload never fails because of the integration.
  const s0 = getSettings()
  let driveFileId = null, driveLink = null
  if (s0.gdrive_refresh_token) {
    try {
      const buffer = readFileSync(req.file.path)
      const out = await gdrive.withRefresh({
        clientId: s0.gdrive_client_id, clientSecret: s0.gdrive_client_secret, refreshToken: s0.gdrive_refresh_token,
        // setSetting for the expiry, not applySettingsPatch: it is in SETTINGS_NOT_PATCHABLE so
        // that no client can claim it, which also dropped it on the three server paths that
        // establish it. Stored as '' since the column existed.
        onRefresh: (nt) => {
          applySettingsPatch({ gdrive_access_token: nt.accessToken, gdrive_refresh_token: nt.refreshToken })
          setSetting('gdrive_token_expires', String(nt.expiresAt || ''))
        },
        op: async (accessToken) => {
          const at = accessToken || s0.gdrive_access_token
          const root = await gdrive.ensureFolder({ accessToken: at, name: 'PrintShopCRM' })
          if (!root.ok) return root
          const sub = await gdrive.ensureFolder({ accessToken: at, name: `Job ${j.job_number || jobId}`, parentId: root.id })
          if (!sub.ok) return sub
          const up = await gdrive.uploadFile({ accessToken: at, name: req.file.originalname, mimeType: req.file.mimetype, buffer, folderId: sub.id })
          if (!up.ok) return up
          await gdrive.makeAnyoneReader({ accessToken: at, fileId: up.id }) // so the proof page can show it
          return up
        },
      })
      if (out.ok && out.id) { driveFileId = out.id; driveLink = out.webContentLink || out.webViewLink }
      else console.error('gdrive upload:', out.error || 'Drive returned no file id')
    } catch (e) { console.error('gdrive upload threw:', e && e.message) }
  }

  const {id,version}=tx(()=>{
    const version = (get('SELECT COALESCE(MAX(version), 0) AS v FROM art_versions WHERE job_id = ?', jobId).v) + 1
    const id = Number(run('INSERT INTO art_versions (job_id, version, filename, original_name, mime, size, status, notes, drive_file_id, drive_link, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    jobId, version, req.file.filename, req.file.originalname, req.file.mimetype, req.file.size, 'draft', req.body?.notes || '', driveFileId, driveLink, now()).lastInsertRowid)
    run('UPDATE jobs SET art_approved_at=NULL,updated_at=? WHERE id=?',now(),jobId)
    touchProofWorkflow(jobId,req.member?.name,`Proof v${version} uploaded; new approval required`)
    return {id,version}
  })
  // Only NOW is the local copy safe to drop, and only if Drive really holds the file. Deleting it
  // beside the upload — before this INSERT — meant any throw between the two (a dangling job row,
  // a disk hiccup, a locked database) destroyed the only copy of the customer's artwork with no
  // row pointing at anything. On a Drive shop the deletion IS the feature, so it stays; it just
  // happens after the record that replaces it exists.
  if (driveFileId) { try { unlinkSync(req.file.path) } catch { /* best effort */ } }
  logActivity('art', `Art v${version} uploaded${driveFileId ? ' to Google Drive' : ''} — ${req.file.originalname}`, { contact_id: j.contact_id, job_id: jobId })
  const row = get('SELECT * FROM art_versions WHERE id = ?', id)
  rtBroadcast('production',{});rtBroadcast('board',{job_id:jobId})
  res.json({ ...row, url: artUrl(row), drive: !!driveFileId })
}))

app.post('/api/art/:id/send', outboundLimit, wrap((req, res) => {
  const a = get('SELECT * FROM art_versions WHERE id = ?', +req.params.id)
  if (!a) return res.status(404).json({ error: 'Art version not found' })
  if(requireCurrentProof(a,res))return
  if(a.status==='approved')return res.status(409).json({error:'This proof is already approved. Upload a new version to request a different approval.',code:'already_decided'})
  // Everything below assumes a job row. An estimate-attached mockup (lite, and the mockup route
  // on the quote screen in pro) has job_id NULL, so `j.contact_id` threw and this answered a bare
  // 500 — on the button that sends the proof.
  const j = a.job_id ? get('SELECT * FROM jobs WHERE id = ?', a.job_id) : null
  if (!j) return res.status(409).json({ error: 'This proof is attached to an estimate, not a job — send it from the estimate.', code: 'no_job' })
  const c = get('SELECT * FROM contacts WHERE id = ?', j.contact_id)
  // This is the send that also MOVES something, and it was the one send with no address check.
  // For a walk-in with a phone number and no email it stamped the proof `sent`, walked the job
  // new → art_approval, wrote "Proof v1 sent to customer" on the timeline and answered {ok:true},
  // while the Outbox row carried `to_email: ''`. art_approval is an approval-gated stage, so the
  // job then waited forever on a customer nobody had written to — a dead end reached by pressing
  // the button the screen offers. Its four siblings have called this guard all along.
  if (requireCustomerEmail(c, res, 'proof')) return
  const s = getSettings()
  tx(()=>{
    run(`UPDATE art_versions SET status='sent', sent_at=? WHERE id=?`, now(), a.id)
    run('UPDATE jobs SET art_approved_at=NULL,updated_at=? WHERE id=?',now(),j.id)
    touchProofWorkflow(j.id,req.member?.name,`Proof v${a.version} sent for approval`)
  })
  run(`UPDATE jobs SET stage='art_approval', updated_at=? WHERE id=? AND stage IN ('new','prepress') AND NOT EXISTS(SELECT 1 FROM production_tasks WHERE job_id=jobs.id)`, now(), j.id)
  queueEmail({ contact: c, kind: 'art', subject: `Proof v${a.version} for ${j.title} — approval needed`,
    template: s.email_template_art, vars: { contact_name: c?.name || '', version: a.version, job_title: j.title, link: publicOrigin(req) + shareUrl('art', a.id) } })
  logActivity('art', `Proof v${a.version} sent to ${c?.email || 'customer'}`, { contact_id: j.contact_id, job_id: j.id })
  fireAuto('art.sent', { job: get('SELECT * FROM jobs WHERE id = ?', j.id), contact: c, version: a.version })
  res.json({ ok: true, share_url: shareUrl('art', a.id), art: get('SELECT * FROM art_versions WHERE id = ?', a.id) })
}))

/**
 * Take a proof back off a job — including the link the customer was already emailed.
 *
 * DELETE /api/mockups/:id is gated on `a.estimate_id`, and job art is written with job_id set and
 * estimate_id NULL, so it could never match: the one art-delete route in the product structurally
 * excluded the majority of art rows. Nothing else deleted an art_version except the cascade inside
 * DELETE /api/jobs/:id, so the only way to un-send the wrong customer's artwork was to delete the
 * whole job. Meanwhile /p/art/:id kept rendering it and /uploads/<file> kept serving it.
 *
 * Deleting the row is what revokes the link — /p/art/:id 404s once the row is gone — and the local
 * file goes with it, so neither the proof page nor the raw upload survives. Art already pushed to
 * the shop's own Google Drive stays in their Drive; that is their storage, and the response says so
 * rather than pretending we cleaned it up.
 *
 * An APPROVED version is the record of what the customer signed off, so it is not something to
 * click past by accident — but refusing it outright would leave the real emergency (someone else's
 * artwork, approved, on the wrong job) with no way out at all, which is the failure this route
 * exists to prevent. So it deletes, and the approval survives where an audit trail belongs: in the
 * activity log, which names the version, who approved it and when.
 */
app.delete('/api/jobs/:jobId/art/:id', requireRole('manager'), wrap((req, res) => {
  const a = get('SELECT * FROM art_versions WHERE id = ? AND job_id = ?', +req.params.id, +req.params.jobId)
  if (!a) return res.status(404).json({ error: 'Art version not found', code: 'not_found' })
  const j = get('SELECT * FROM jobs WHERE id = ?', a.job_id)
  tx(()=>{
    if(proofIsCurrent(a)){
      run('UPDATE jobs SET art_approved_at=NULL,updated_at=? WHERE id=?',now(),a.job_id)
      touchProofWorkflow(a.job_id,req.member?.name,`Current proof v${a.version} deleted; approval cleared`)
    }
    run('DELETE FROM art_versions WHERE id = ?', a.id)
  })
  if (a.filename) { try { unlinkSync(join(UPLOADS, a.filename)) } catch { /* Drive-stored, or already gone */ } }
  logActivity('art', a.status === 'approved'
    ? `Proof v${a.version} DELETED — it had been approved by ${a.decided_by || 'the customer'}${a.decided_at ? ` on ${String(a.decided_at).slice(0, 10)}` : ''}`
    : `Proof v${a.version} deleted (${a.status})`, { contact_id: j?.contact_id, job_id: a.job_id })
  rtBroadcast('production',{});rtBroadcast('board',{job_id:a.job_id})
  res.json({ ok: true, deleted: a.id, link_revoked: true, drive_copy_left: !!a.drive_file_id })
}))

/** Internal decision endpoint; the customer-facing one is POST /p/art/:id/decide. */
app.post('/api/art/:id/decide', wrap((req, res) => {
  const a = get('SELECT * FROM art_versions WHERE id = ?', +req.params.id)
  if (!a) return res.status(404).json({ error: 'Art version not found' })
  // Decide once. /p/art/:id/decide has carried this guard since it was written, for exactly this
  // reason, and the staff twin never got it. Measured: a proof approved, the job moved on to
  // Production, then the same POST again — the job was dragged back to prepress, the due date
  // re-stamped a full turnaround out, a second "APPROVED" line written on the customer's timeline
  // and art.approved re-fired, which is both the automation engine AND the webhook dispatcher. A
  // shop with the "proof approved -> email the customer" rule mails them again every time.
  if (a.status === 'approved' || a.status === 'rejected') {
    return res.status(409).json({
      error: `Proof v${a.version} was already ${a.status} by ${a.decided_by || 'the customer'}${a.decided_at ? ` on ${String(a.decided_at).slice(0, 10)}` : ''}. Upload a new version to change what the shop prints.`,
      code: 'already_decided',
      art: a,
    })
  }
  if(requireCurrentProof(a,res))return
  if(!['approved','rejected'].includes(req.body?.decision))return res.status(400).json({error:'Choose approved or rejected.',code:'invalid_decision'})
  const approved = req.body?.decision === 'approved'
  decideArt(a, approved, str(req.body?.notes, ''), str(req.body?.by, 'staff'))
  res.json({ ok: true })
}))

function decideArt(a, approved, notes, by) {
  const dispatch=[]
  tx(()=>{
  // An estimate-attached mockup (lite: no job board) records the decision and stops — there is no
  // job to release to prepress and no turnaround clock to move. Everything below this point assumes
  // a job row exists, so returning here is what keeps the shared proof page usable in both editions.
  if (!a.job_id && a.estimate_id) {
    run(`UPDATE art_versions SET status=?, decided_at=?, decided_by=?, notes=? WHERE id=?`,
      approved ? 'approved' : 'rejected', now(), by, notes || a.notes, a.id)
    const e = get('SELECT * FROM estimates WHERE id = ?', a.estimate_id)
    if (approved) advanceOrder(a.estimate_id, 'mockup')
    logActivity('art', approved
      ? `Mockup v${a.version} APPROVED by ${by}${e ? ` on ${e.estimate_number}` : ''}`
      : `Mockup v${a.version} changes requested by ${by}${notes ? ` — "${notes}"` : ''}`,
      { contact_id: e?.contact_id })
    return
  }
  const j = get('SELECT * FROM jobs WHERE id = ?', a.job_id)
  touchProofWorkflow(j.id,by,`Proof v${a.version} ${approved?'approved':'changes requested'}`)
  run(`UPDATE art_versions SET status=?, decided_at=?, decided_by=?, notes=? WHERE id=?`,
    approved ? 'approved' : 'rejected', now(), by, notes || a.notes, a.id)
  if (!approved) {
    run('UPDATE jobs SET art_approved_at=NULL,updated_at=? WHERE id=?',now(),j.id)
    logActivity('art', `Proof v${a.version} changes requested by ${by}${notes ? ` — "${notes}"` : ''}`, { contact_id: j.contact_id, job_id: j.id })
    dispatch.push(['art.rejected', { job: j, contact: get('SELECT * FROM contacts WHERE id = ?', j.contact_id), version: a.version }])
    return
  }

  // status, not just stage. This is the fifth writer of jobs.stage and the only one that left
  // status alone — PATCH /api/jobs/:id/stage, the floor scan, the board drag and the order
  // advancer all derive it. Approving a proof on a job already marked complete (a reorder, a
  // late-arriving customer approval on a job the shop finished and closed) therefore produced
  // stage='prepress' with status='complete': GET /api/board is WHERE j.status = 'active', so the
  // job was on NO board, out of Capacity, off Today and booking zero press time, while its own
  // page said Prepress. Nothing could put it back — every screen that moves a job reads the board.
  run(`UPDATE jobs SET stage=CASE WHEN EXISTS(SELECT 1 FROM production_tasks WHERE job_id=jobs.id) THEN stage ELSE 'prepress' END, status='active', art_approved_at=?, updated_at=? WHERE id=?`, now(), now(), j.id)
  logActivity('art', `Proof v${a.version} APPROVED by ${by} — released to prepress`, { contact_id: j.contact_id, job_id: j.id })
  dispatch.push(['art.approved', { job: get('SELECT * FROM jobs WHERE id = ?', j.id), contact: get('SELECT * FROM contacts WHERE id = ?', j.contact_id), version: a.version }])

  // The clock starts now, not at intake. Move the due date and say so out loud — a proof
  // that sat for four days silently ate four days of the production window.
  const fresh = get('SELECT * FROM jobs WHERE id = ?', j.id)
  if (fresh.approval_gated) {
    const s = scheduleFor(fresh)
    if (s.due && s.due !== fresh.due_date) {
      const slip = businessDaysBetween(fresh.due_date, s.due)
      run('UPDATE jobs SET due_date=?, updated_at=? WHERE id=?', s.due, now(), j.id)
      logActivity('stage', slip > 0
        ? `Due date moved ${fresh.due_date} → ${s.due} (+${slip} working days) — ${fresh.turnaround_days}-day turnaround starts at art approval`
        : `Due date set to ${s.due} — ${fresh.turnaround_days} working days from art approval`,
        { contact_id: j.contact_id, job_id: j.id })
    }
  }
  })
  for(const [trigger,context] of dispatch)fireAuto(trigger,context)
  rtBroadcast('production',{})
}

/* ================= FOLLOW-UPS ================= */

/**
 * The money list. A print shop's biggest leak isn't production, it's quotes that went
 * quiet and invoices nobody chased. This is what a bolted-on CRM is supposed to earn.
 */
app.get('/api/followups', wrap((_req, res) => {
  const today = todayIso()
  const days = ageInDays

  // Quotes sent but never answered — ranked by value, because $6k deserves the call first.
  const stale = all(`SELECT e.*, c.name AS contact_name, c.email, c.phone, c.company
    FROM estimates e LEFT JOIN contacts c ON c.id = e.contact_id
    WHERE e.status = 'sent'
      -- A quote that already has a live invoice is not waiting on an answer: a website gang-sheet
      -- order is invoiced and PAID while its estimate still reads 'sent', and it was listed here,
      -- for a call to a customer who has already paid.
      AND NOT EXISTS (SELECT 1 FROM invoices inv WHERE inv.estimate_id = e.id AND inv.status != 'void')
    ORDER BY e.total DESC`)
    .map((e) => ({ ...e, age: days(e.sent_at), items: undefined }))

  const overdue = all(`SELECT i.*, c.name AS contact_name, c.email, c.phone
    FROM invoices i LEFT JOIN contacts c ON c.id = i.contact_id
    WHERE i.status NOT IN ('paid','void') AND i.due_date < ?
      -- A stored status is not a balance. Nothing is overdue on an invoice that owes nothing.
      AND i.amount_due - i.amount_paid > 0.005
    ORDER BY (i.amount_due - i.amount_paid) DESC`, today)
    .map((i) => ({ ...i, age: days(i.due_date), balance: round2(i.amount_due - i.amount_paid) }))

  // Proofs sitting with the customer — these block production, so they cost days.
  const proofs = all(`SELECT a.*, j.job_number, j.title AS job_title, j.due_date, c.name AS contact_name, c.email
    FROM art_versions a JOIN jobs j ON j.id = a.job_id LEFT JOIN contacts c ON c.id = j.contact_id
    WHERE a.status = 'sent' AND a.id=(SELECT newest.id FROM art_versions newest WHERE newest.job_id=a.job_id ORDER BY newest.version DESC,newest.id DESC LIMIT 1) ORDER BY a.sent_at`)
    .map((a) => ({ ...a, age: days(a.sent_at) }))

  // Repeat customers who have gone quiet — the cheapest revenue in the building.
  const reorder = all(`SELECT c.id, c.name, c.company, c.email, c.phone,
      MAX(j.created_at) AS last_job, COUNT(j.id) AS jobs,
      (SELECT COALESCE(SUM(amount_paid),0) FROM invoices WHERE contact_id = c.id) AS lifetime
    FROM contacts c JOIN jobs j ON j.contact_id = c.id
    GROUP BY c.id HAVING jobs >= 1 AND last_job < ? ORDER BY lifetime DESC LIMIT 8`, isoDaysFrom(-25))
    .map((c) => ({ ...c, age: days(c.last_job) }))

  res.json({
    stale:stale.map(e=>({...e,recipient:documentRecipient(e,'estimate')})), overdue:overdue.map(i=>({...i,recipient:documentRecipient(i)})), proofs, reorder,
    totals: {
      // dealValue, not SUM(total): total is subtotal + sales tax, and the tax is the state's money,
      // not revenue the shop is chasing. The dashboard KPI and the pipeline were corrected for
      // exactly this; these two readers of the same population were not.
      stale: round2(stale.reduce((s, e) => s + pipeline.dealValue(e), 0)),
      overdue: round2(overdue.reduce((s, i) => s + i.balance, 0)),
    },
  })
}))

/** Nudge a quote that went quiet. Logs to the customer timeline like any other touch. */
app.post('/api/estimates/:id/nudge', outboundLimit, wrap((req, res) => {
  const e = get('SELECT * FROM estimates WHERE id = ?', +req.params.id)
  if (!e) return res.status(404).json({ error: 'Estimate not found' })
  const c = get('SELECT * FROM contacts WHERE id = ?', e.contact_id)
  if (requireDocumentEmail(e,'estimate',res,req.body)) return
  const s = getSettings()
  // The shop's own Manual follow-up switch. queueEmail's default is deliver:true, and these two
  // routes were the only customer-mail paths in the file that never passed it — the automation
  // engine, POST /api/reorders/:id/nudge and POST /api/invoices/:id/request-payment all read
  // mode_followups. Settings renders this switch as "Send nudges on quiet quotes / overdue
  // invoices automatically" and the card promises "nothing is ever taken out of your hands"; a
  // shop that set it to Manual still had a live customer email leave the building from a 24px
  // button in a table row.
  const deliver = s.mode_followups !== 'manual'
  queueEmail({ contact: c,estimate_id:e.id,recipient_revision:e.recipient_revision,kind: 'nudge', subject: `Following up — estimate ${e.estimate_number}`,
    template: s.email_template_nudge,
    vars: { estimate_number: e.estimate_number, total: money(e.total) }, origin: publicOrigin(req), deliver })
  const sentTo=documentRecipient(e,'estimate').email
  logActivity('estimate', `Follow-up ${deliver ? 'queued' : 'drafted'} on ${e.estimate_number} (${money(e.total)}) to ${sentTo}`, { contact_id: e.contact_id })
  res.json({ ok: true, delivered: deliver, emailed_to: sentTo, email_live: notifyStatus(s).shop_email })
}))

/** Nudge an overdue invoice. */
app.post('/api/invoices/:id/nudge', outboundLimit, wrap((req, res) => {
  const i = get('SELECT * FROM invoices WHERE id = ?', +req.params.id)
  if (!i) return res.status(404).json({ error: 'Invoice not found' })
  const c = get('SELECT * FROM contacts WHERE id = ?', i.contact_id)
  if (refuseVoided(i, res) || requireDocumentEmail(i,'invoice',res,req.body)) return
  const s = getSettings()
  const deliver = s.mode_followups !== 'manual'   // the same switch, for the same reason as above
  queueEmail({ contact: c, invoice_id:i.id,recipient_revision:i.recipient_revision,kind: 'nudge', subject: `Past due — invoice ${i.invoice_number}`,
    template: s.email_template_overdue,
    vars: { invoice_number: i.invoice_number, total: money(round2(i.amount_due - i.amount_paid)), due_date: i.due_date }, origin: publicOrigin(req), deliver })
  const sentTo=documentRecipient(i).email
  logActivity('invoice', `Payment reminder ${deliver ? 'queued' : 'drafted'} on ${i.invoice_number} to ${sentTo}`, { contact_id: i.contact_id })
  res.json({ ok: true, delivered: deliver, emailed_to: sentTo, email_live: notifyStatus(s).shop_email })
}))

/* ================= AUTOMATIONS ================= */

app.get('/api/automations', wrap((_req, res) => {
  const statuses = listStatuses()
  res.json({
    // params comes back parsed, and a rule that names no stage is flagged rather than left to
    // look identical to a working one on the list. It cannot fire (see needsSetup) — but a rule
    // that quietly does nothing is only better than one that mails everybody if you can SEE it.
    automations: listAutomations().map((a) => {
      const params = parse(a.params, {})
      // A rule waiting for a status the shop has since deleted can never fire. Say so.
      return { ...a, params, needs_setup: needsSetup(a) || (a.trigger === 'job.status' && !statuses.some((s) => s.id === Number(params.status_id))) }
    }),
    // A shop with no statuses of its own has nothing to choose, so the trigger is not offered.
    triggers: TRIGGERS.filter((t) => t.key !== 'job.status' || statuses.length)
      .map((t) => (t.key !== 'job.status' ? t : { ...t, param: { ...t.param, default: String(statuses[0].id), options: statuses.map((s) => String(s.id)), labels: Object.fromEntries(statuses.map((s) => [s.id, s.name])) } })), actions: ACTIONS, conditions: CONDITIONS,
    // The shipped rule set, so the plain-English Automatic follow-ups screen can switch one back on
    // (re-created from its template) after a shop deleted it, without a builder in sight.
    starters: STARTER_AUTOMATIONS,
    // Failures first, then the rest of the window. This is the rule GET /api/qbo/queue already
    // sorts by, and the defect the Outbox's `?needs=1` filter closed: the ONE button that releases
    // a permanently latched failure is drawn per row, so a failure that falls off a newest-first
    // cap is a state no screen in the product can reach.
    // Here: already() counts status='error' as fired, permanently, and its own comment names
    // POST /api/automations/runs/:id/retry as "the real escape". automations.js draws Try again
    // only on an 'error' row. A greylisted night writes 8 of them; the next working day writes 60
    // ordinary 'ran' rows on top; the 8 overdue chases become unre-runnable, and the rule still
    // reads green.
    runs: all(`SELECT * FROM automation_runs ORDER BY (status != 'error'), id DESC LIMIT 60`),
    failed_runs: get(`SELECT COUNT(*) AS c FROM automation_runs WHERE status = 'error'`).c,
    stats: {
      enabled: get(`SELECT COUNT(*) AS c FROM automations WHERE enabled = 1`).c,
      total_runs: get(`SELECT COALESCE(SUM(run_count),0) AS c FROM automations`).c,
      runs_7d: get(`SELECT COUNT(*) AS c FROM automation_runs WHERE status='ran' AND created_at > datetime('now','-7 day')`).c,
      pending: get(`SELECT COUNT(*) AS c FROM automation_pending WHERE status IS NULL`).c,
      parked: get(`SELECT COUNT(*) AS c FROM automation_pending WHERE status IS NOT NULL`).c,
    },
    // The queue itself, not just a count. A drip that is waiting, paused behind a switched-off
    // rule, or parked because its record was deleted was previously visible only as an integer
    // on a KPI card — there was no screen anywhere that could name WHO was in a sequence, and no
    // way to resume or cancel one. A queue a human cannot see is a queue they cannot fix.
    //
    // `status IS NULL` is 1 for a LIVE row and 0 for a parked one, so the `DESC` that used to end
    // this ORDER BY sorted the live drip to the top and pushed the parked rows — the only ones
    // carrying Resume and Cancel — past the LIMIT. `stats.parked` above is an unbounded COUNT(*),
    // so the card said "3 parked" over a table containing none of them. Ascending puts the rows
    // the shop is being asked to act on where this query exists to put them.
    pending: all(`SELECT id, automation_id, automation_name, trigger, next_index, due_at, label,
                         status, attempts, note, created_at,
                         CASE WHEN json_valid(ctx) THEN json_extract(ctx,'$.invoice.id') END AS invoice_id,
                         CASE WHEN json_valid(ctx) THEN json_extract(ctx,'$.estimate.id') END AS estimate_id
                    FROM automation_pending ORDER BY status IS NULL, due_at LIMIT 100`),
  })
}))

/**
 * Resume or cancel one queued sequence. Both are the shop's call and neither existed: an owner
 * could not restart a drip their own off switch had stalled, nor clear one whose customer had
 * asked to be left alone.
 */
app.post('/api/automations/pending/:id/resume', requireRole('manager'), wrap((req, res) => {
  const p = get('SELECT * FROM automation_pending WHERE id = ?', +req.params.id)
  if (!p) return res.status(404).json({ error: 'That queued sequence is no longer there.', code: 'not_found' })
  if(p.status==='recipient_review')return res.status(409).json({error:'Delivery contacts changed. Review the document and create a fresh message, then cancel this old sequence.',code:'recipient_review'})
  const rule = get('SELECT enabled FROM automations WHERE id = ?', p.automation_id)
  if (!rule) return res.status(409).json({ error: 'The rule behind this sequence was deleted, so there is nothing left to run. Cancel it instead.', code: 'rule_deleted' })
  if (!rule.enabled) return res.status(409).json({ error: 'That rule is switched off. Turn it back on and the sequence picks up where it stopped.', code: 'rule_disabled' })
  run("UPDATE automation_pending SET status = NULL, note = NULL, attempts = 0, due_at = datetime('now') WHERE id = ?", p.id)
  logActivity('note', `Automation sequence resumed — ${p.automation_name}${p.label ? ` · ${p.label}` : ''}`, {})
  // attempts = 0 is only safe because next_index is now honest: the sequence records each step as
  // it completes, so resuming buys three more goes at the step that FAILED rather than three more
  // copies of the customer email two steps back.
  res.json({ ok: true, resume_at: Number(p.next_index) || 0 })
}))

/**
 * Let a failed timed run go again. The dedupe latch deliberately does NOT retry on its own — a
 * rule that failed after emailing the customer must not re-email them every five minutes — but
 * that made a transient failure (SMTP down for ten minutes) permanent, silently, for every
 * overdue-invoice chase and stale-quote nudge that landed in the window. Stamping 'retry' keeps
 * the failure in the history and releases the latch, so the next tick picks the entity up again.
 */
app.post('/api/automations/runs/:id/retry', requireRole('manager'), wrap((req, res) => {
  const r = get('SELECT * FROM automation_runs WHERE id = ?', +req.params.id)
  if (!r) return res.status(404).json({ error: 'That run is no longer in the log.', code: 'not_found' })
  /**
   * A PARTIAL skip is retryable too.
   *
   * A run where the customer email skipped ("no email") and the tag applied is logged 'ran',
   * because one step did do something. That record is then latched out of the rule for ever by
   * already(), and this route was the only documented release — and it refused, because the row
   * is not an error. The shop fills in the missing email and nothing happens, on any tick.
   *
   * A wholly-skipped run no longer latches at all (it lands as 'skipped'), so what is left here
   * is the mixed case. next_index means the retry resumes at the step that skipped rather than
   * re-doing the one that succeeded.
   */
  const partiallySkipped = /: skipped\b/.test(String(r.detail || ''))
  if (r.status !== 'error' && !partiallySkipped) {
    return res.status(409).json({ error: 'That run did not fail, so there is nothing to retry.', code: 'not_failed' })
  }
  run("UPDATE automation_runs SET status = 'retry' WHERE id = ?", r.id)
  logActivity('note', `Automation retry queued — ${r.automation_name}${r.entity_label ? ` · ${r.entity_label}` : ''}`, {})
  // Where it will pick up, so the toast can say it. The run stores the step that threw; a retry
  // re-attempts that step and everything after it, and does NOT re-do the ones that succeeded —
  // which for step 1 of a chase is a second copy of the same email to the same customer.
  res.json({ ok: true, resume_at: Number(r.next_index) || 0 })
}))

app.delete('/api/automations/pending/:id', requireRole('manager'), wrap((req, res) => {
  const p = get('SELECT * FROM automation_pending WHERE id = ?', +req.params.id)
  if (!p) return res.status(404).json({ error: 'That queued sequence is no longer there.', code: 'not_found' })
  run('DELETE FROM automation_pending WHERE id = ?', p.id)
  logActivity('note', `Automation sequence cancelled — ${p.automation_name}${p.label ? ` · ${p.label}` : ''}`, {})
  res.json({ ok: true })
}))

// An automation sends real customer email and SMS on the shop's behalf, so authoring one is a
// manager call even though reading the list is not.
/**
 * An automation's `params` are stored with a bare JSON.stringify and rendered into the rules list.
 * `params.days` was interpolated into innerHTML UNESCAPED — while `params.stage`, on the same line
 * of the same template, was escaped. A manager could store `<img src=x onerror=...>` there and it
 * ran in the OWNER's browser, reaching owner-only actions (add another owner, rotate the API key).
 * The view escapes it now; this makes the stored value match its only actual use, since every
 * consumer in lib/automations.mjs already reads it through Number().
 */
const sanitizeAutoParams = (p) => {
  const out = (p && typeof p === 'object' && !Array.isArray(p)) ? { ...p } : {}
  if (out.days != null) {
    const n = Number(out.days)
    if (!Number.isFinite(n)) delete out.days
    else out.days = Math.max(0, Math.trunc(n))
  }
  if (out.stage != null) out.stage = String(out.stage).slice(0, 40)
  return out
}

/**
 * A trigger that selects on a parameter is not finished until it has one.
 *
 * "Job reaches a stage" with no stage was stored happily and then matched EVERY stage change —
 * one job crossing the board mailed the customer once per column, on every job in the shop. The
 * builder made that the default shape: its dropdown showed whatever the browser selected first
 * while `params` went up empty. Refuse the shape here as well as seeding the dropdown, so no
 * client — the UI, a script, an integration — can store a rule that means "everything".
 */
/**
 * An ACTION was never validated at all. POST and PUT checked the name, the trigger and the
 * trigger's parameter, then stored `actions` with a bare JSON.stringify.
 *
 * So `[{ key: 'nonsense' }]` stored a rule that runs nothing and logs itself green (the engine's
 * switch falls through), `[{}]` the same, and — the one a real shop hits — "Move the job to a
 * stage" with `Production` typed into its free-text Stage box wrote a value no board column
 * matches, and the job disappeared off the Job Board while every count still included it.
 *
 * Same posture as missingTriggerParam: refuse the shape at the route, so no client — the builder,
 * a script, an integration — can store a rule that cannot work.
 */
const invalidAction = async (actions) => {
  for (const [i, a] of (actions || []).entries()) {
    const n = i + 1
    if (!a || typeof a !== 'object' || Array.isArray(a)) return `Step ${n} is not an action.`
    const def = ACTIONS.find((x) => x.key === a.key)
    if (!def) return `Step ${n} is not something this app can do.`
    if (a.config != null && (typeof a.config !== 'object' || Array.isArray(a.config))) return `Step ${n}'s settings are not readable.`
    if (a.key === 'job.move' && !JOB_STAGE_KEYS.includes(a.config?.stage)) {
      return `Step ${n}: choose which stage to move the job to.`
    }
    /* job.move was the only action whose config anything looked at, and a webhook URL is exactly
     * as unrunnable when it is wrong. A rule pointed at the n8n box on the shop's own LAN, or
     * pasted without a scheme, saved 200 and rendered enabled and green — needsSetup() only
     * inspects the TRIGGER's param — and then wrote "webhook sent to 192.168.1.50:5678" into the
     * run log on every fire while assertPublicUrl refused the delivery every single time.
     *
     * createWebhook, one API surface away, has always done this at subscribe time, and its comment
     * says why: accepting a URL we will always refuse to call teaches the integrator that their
     * setup works when it never will. */
    if (a.key === 'webhook.post') {
      const u = String(a.config?.url ?? '').trim()
      if (!u) return `Step ${n}: paste the URL this rule should post to.`
      try { await assertPublicUrl(u) } catch (e) { return `Step ${n}: ${e.message}` }
    }
  }
  return null
}

const missingTriggerParam = (trigger, params) => {
  const t = TRIGGERS.find((x) => x.key === trigger)
  if (!t?.param || t.timed) return null   // a timed threshold has a documented default; see needsSetup()
  return String(params?.[t.param.key] ?? '').trim() ? null : t.param
}

app.post('/api/automations', requireRole('manager'), wrap(async (req, res) => {
  const b = req.body || {}
  // typeof first: `b.name?.trim` on a number or object is not a function, which was a 500.
  if (typeof b.name !== 'string' || !b.name.trim()) return res.status(400).json({ error: 'Give the automation a name', code: 'invalid_field', field: 'name' })
  if (!TRIGGERS.some((t) => t.key === b.trigger)) return res.status(400).json({ error: 'Pick a trigger' })
  const missing = missingTriggerParam(b.trigger, b.params)
  if (missing) return res.status(400).json({ error: `Choose which ${String(missing.label).toLowerCase()} this rule fires on.`, code: 'missing_param' })
  if (!Array.isArray(b.actions) || !b.actions.length) return res.status(400).json({ error: 'Add at least one action' })
  const badAction = await invalidAction(b.actions)
  if (badAction) return res.status(400).json({ error: badAction, code: 'invalid_action' })
  const id = Number(run('INSERT INTO automations (name, enabled, trigger, params, conditions, actions, created_at) VALUES (?,?,?,?,?,?,?)',
    b.name.trim(), b.enabled === false ? 0 : 1, b.trigger, JSON.stringify(sanitizeAutoParams(b.params)),
    JSON.stringify(b.conditions || []), JSON.stringify(b.actions), now()).lastInsertRowid)
  res.json(get('SELECT * FROM automations WHERE id = ?', id))
}))

app.put('/api/automations/:id', requireRole('manager'), wrap(async (req, res) => {
  const a = get('SELECT * FROM automations WHERE id = ?', +req.params.id)
  if (!a) return res.status(404).json({ error: 'Automation not found' })
  const b = req.body || {}
  /* An EDIT has to clear the same three bars a create does. It cleared none of them, and
   * missingTriggerParam does not stand in for any: it looks the trigger up in TRIGGERS and
   * returns null for one it cannot find, so an unknown trigger sailed through.
   *
   * Each of the three stores a rule that can never do anything while every screen calls it
   * healthy. fire() matches on `a.trigger !== trigger`, so a typo'd trigger never fires; an
   * empty actions array runs a loop with no body and LOGS THE RUN AS SUCCESSFUL; needsSetup()
   * only inspects the trigger's param, so GET /api/automations reports needs_setup:false and the
   * Automations list renders the rule switched on and green. The shop believes its overdue-invoice
   * chase is running. Nothing runs, and no screen anywhere says so. */
  const name = b.name === undefined ? a.name : String(b.name ?? '').trim()
  if (!name) return res.status(400).json({ error: 'Give the automation a name' })
  const trigger = b.trigger === undefined ? a.trigger : b.trigger
  if (!TRIGGERS.some((t) => t.key === trigger)) return res.status(400).json({ error: 'Pick a trigger' })
  const actions = b.actions === undefined ? parse(a.actions, []) : b.actions
  if (!Array.isArray(actions) || !actions.length) return res.status(400).json({ error: 'Add at least one action' })
  const badAction = await invalidAction(actions)
  if (badAction) return res.status(400).json({ error: badAction, code: 'invalid_action' })
  const missingOnSave = missingTriggerParam(trigger, b.params ?? parse(a.params, {}))
  if (missingOnSave) return res.status(400).json({ error: `Choose which ${String(missingOnSave.label).toLowerCase()} this rule fires on.`, code: 'missing_param' })
  run('UPDATE automations SET name=?, enabled=?, trigger=?, params=?, conditions=?, actions=? WHERE id=?',
    name, b.enabled === undefined ? a.enabled : (b.enabled ? 1 : 0), trigger,
    JSON.stringify(sanitizeAutoParams(b.params ?? parse(a.params, {}))), JSON.stringify(b.conditions ?? parse(a.conditions, [])),
    JSON.stringify(actions), a.id)
  res.json(get('SELECT * FROM automations WHERE id = ?', a.id))
}))

app.delete('/api/automations/:id', requireRole('manager'), wrap((req, res) => {
  run('DELETE FROM automations WHERE id = ?', +req.params.id)
  res.json({ ok: true })
}))

/** Run the timed triggers on demand — the same code the background tick calls. */
// Every neighbouring route on this resource requires manager. This one fires the whole shop's
// automation sweep — real customer email through the shop's SMTP credentials and SMS through its
// Twilio token — and was reachable by any staff account.
app.post('/api/automations/tick', requireRole('manager'), wrap((_req, res) => {
  res.json({ fired: tick(autoDeps) })
}))

/* ================= PIPELINE ================= */

const syncPipeline = (estimate, event) => { try { pipeline.syncFromEstimate(estimate, event) } catch (e) { console.error('pipeline:', e.message) } }

app.get('/api/pipeline', wrap((_req, res) => res.json(pipeline.pipelineBoard())))

/**
 * A money figure a client sent us, or null if it is not one.
 *
 * round2() now floors a non-finite input to 0, which stops Infinity reaching a money column — but
 * silently booking a $0 deal in place of what the caller sent is its own wrong answer. Refuse it
 * instead, so the caller is told rather than left to discover a $0 row later.
 */
/**
 * A deal's value. Used ONLY by the opportunity routes, so the rule can be the strict one.
 *
 * It rejected NaN and Infinity and nothing else, so `-3200` was stored happily: one POST took the
 * open pipeline from $19,983.35 to $16,783.35 and there is no such thing as a deal worth minus
 * three thousand dollars. `1e308` passed the isFinite check and then overflowed inside round2,
 * which answers 0 for anything its own arithmetic cannot represent — so the shop asked for a deal
 * worth 1e308, got a 200, and has a deal worth $0.00 with nothing anywhere saying so.
 *
 * A deal is worth zero or more, and it has to be representable in whole cents.
 */
const moneyIn = (v) => {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) return null
  if (!Number.isSafeInteger(Math.round(n * 100))) return null
  return round2(n)
}

app.post('/api/opportunities', wrap((req, res) => {
  const b = req.body || {}
  const contactId = resolveContactId(b.contact_id, res, 'open a deal')
  if (contactId == null) return
  if (b.value != null && moneyIn(b.value) === null) return res.status(400).json({ error: 'A deal is worth zero or more.', code: 'invalid_value' })
  // The validated number, not a second unchecked round2() of the raw body — this line and the
  // check above were reading the same field through two different rules.
  const value = b.value != null ? moneyIn(b.value) : 0
  const id = Number(run(`INSERT INTO opportunities (contact_id, title, stage, value, source, notes, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?)`,
    contactId, str(b.title, '') || 'New opportunity', pipeline.STAGE_KEYS.includes(b.stage) ? b.stage : 'lead',
    value, str(b.source, '') || 'manual', str(b.notes, ''), now(), now()).lastInsertRowid)
  logActivity('note', `Opportunity added — ${str(b.title, '') || 'New opportunity'} (${money(value)})`, { contact_id: contactId })
  res.json(get('SELECT * FROM opportunities WHERE id = ?', id))
}))

app.put('/api/opportunities/:id', wrap((req, res) => {
  const o = get('SELECT * FROM opportunities WHERE id = ?', +req.params.id)
  if (!o) return res.status(404).json({ error: 'Opportunity not found' })
  const b = req.body || {}
  if (b.value != null && moneyIn(b.value) === null) return res.status(400).json({ error: 'A deal is worth zero or more.', code: 'invalid_value' })
  run('UPDATE opportunities SET title=?, value=?, notes=?, updated_at=? WHERE id=?',
    str(b.title, o.title), b.value != null ? moneyIn(b.value) : o.value, str(b.notes, o.notes), now(), o.id)
  res.json(get('SELECT * FROM opportunities WHERE id = ?', o.id))
}))

app.patch('/api/opportunities/:id/stage', wrap((req, res) => {
  const o = get('SELECT * FROM opportunities WHERE id = ?', +req.params.id)
  if (!o) return res.status(404).json({ error: 'Opportunity not found' })
  const stage = req.body?.stage
  if (!pipeline.STAGE_KEYS.includes(stage)) return res.status(400).json({ error: `Unknown stage: ${stage}` })
  // sort_order went straight to the binding: an object 500'd (node:sqlite cannot bind one) and
  // "1e400" wrote Infinity into the column the board orders cards by.
  if (req.body?.sort_order != null) {
    const so = Number(req.body.sort_order)
    if (!Number.isFinite(so)) return res.status(400).json({ error: 'sort_order must be a number', code: 'invalid_sort_order' })
    run('UPDATE opportunities SET sort_order = ? WHERE id = ?', so, o.id)
  }
  const updated = pipeline.setStage(o.id, stage, { lost_reason: req.body?.lost_reason })
  if (stage !== o.stage) {
    const label = pipeline.STAGES.find((s) => s.key === stage).label
    logActivity('note', `${o.title} moved to ${label}${stage === 'won' ? ' 🎉' : ''}`, { contact_id: o.contact_id })
    // opportunity.won / opportunity.lost is NOT fired here any more. setStage() emits it for every
    // caller, including this one; firing it again here would send two of everything on a drag.
  }
  res.json(updated)
}))

app.delete('/api/opportunities/:id', requireRole('manager'), wrap((req, res) => {
  run('DELETE FROM opportunities WHERE id = ?', +req.params.id)
  res.json({ ok: true })
}))

/* ================= CONVERSATIONS ================= */

app.get('/api/conversations', wrap((_req, res) => {
  const threads = all(`SELECT c.id, c.name, c.company, c.email, c.phone, c.tags,
      (SELECT body FROM messages m WHERE m.contact_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_body,
      (SELECT direction FROM messages m WHERE m.contact_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_dir,
      (SELECT channel FROM messages m WHERE m.contact_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_channel,
      (SELECT created_at FROM messages m WHERE m.contact_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_at,
      (SELECT COUNT(*) FROM messages m WHERE m.contact_id = c.id AND m.direction='in' AND m.read=0) AS unread,
      (SELECT COUNT(*) FROM messages m WHERE m.contact_id = c.id) AS total
    FROM contacts c
    WHERE EXISTS (SELECT 1 FROM messages m WHERE m.contact_id = c.id)
    ORDER BY unread DESC, last_at DESC`)
  res.json({ threads, unread_total: threads.reduce((s, t) => s + t.unread, 0) })
}))

app.get('/api/conversations/:contactId', wrap((req, res) => {
  const c = get('SELECT * FROM contacts WHERE id = ?', +req.params.contactId)
  if (!c) return res.status(404).json({ error: 'Customer not found' })
  const messages = all('SELECT * FROM messages WHERE contact_id = ? ORDER BY id', c.id)
  run('UPDATE messages SET read = 1 WHERE contact_id = ? AND direction = ? AND read = 0', c.id, 'in')
  res.json({ contact: { ...c, tags: c.tags ? c.tags.split(',').filter(Boolean) : [] }, messages })
}))

app.post('/api/conversations/:contactId/reply', outboundLimit, wrap((req, res) => {
  const c = get('SELECT * FROM contacts WHERE id = ?', +req.params.contactId)
  if (!c) return res.status(404).json({ error: 'Customer not found' })
  const body = String(req.body?.body || '').trim()
  if (!body) return res.status(400).json({ error: 'Write a reply first' })
  const channel = req.body?.channel === 'sms' ? 'sms' : 'email'
  // A customer with no address on file was answered with 200 and an activity row reading
  // "Replied to No Email Ned (email)" — a timeline entry saying a thing happened that did not.
  // The same guard was applied to three sibling routes and missed here.
  if (channel === 'email' && requireCustomerEmail(c, res, 'reply')) return
  if (channel === 'sms' && !c.phone) {
    return res.status(400).json({ error: `${c.name || 'This customer'} has no mobile number on file, so the reply could not be sent. Add one on their record and try again.`, code: 'no_phone' })
  }
  const subject = channel === 'sms' ? 'SMS' : (req.body?.subject || 'Re: your order')
  if (channel === 'sms') queueSms({ contact: c, body })
  else queueEmail({ contact: c, subject, template: body, vars: {}, kind: 'reply' })
  // Name the sender. A shop with staff had no way to tell WHO mailed a customer from its account.
  logActivity('note', `Replied to ${c.name} (${channel})${req.member?.email ? ` by ${req.member.email}` : ''}`, { contact_id: c.id })
  res.json({ ok: true })
}))

/**
 * Demo helper: fabricate an inbound message so the two-way thread is visible without a live
 * mailbox. Clearly a preview affordance — real inbound arrives via an email/SMS webhook.
 */
app.post('/api/conversations/:contactId/simulate', wrap((req, res) => {
  // Dev-only: this fabricates an inbound message. Never allow it against a real shop's history.
  if (AUTH_ENABLED) return res.status(403).json({ error: 'Not available in production' })
  const c = get('SELECT * FROM contacts WHERE id = ?', +req.params.contactId)
  if (!c) return res.status(404).json({ error: 'Customer not found' })
  recordMessage({ contact_id: c.id, direction: 'in', channel: req.body?.channel || 'email',
    subject: req.body?.subject || 'Re: your order', body: String(req.body?.body || 'Sounds good, thanks!').slice(0, 1000), kind: 'inbound' })
  fireAuto('conversation.received', { contact: c })
  res.json({ ok: true })
}))

/* ================= ASSISTANT ================= */

/** "Message your problem, it's handled." Natural language → real action or answer. */
app.post('/api/assistant', async (req, res) => {
  try { res.json(await ask(req.body?.message)) }
  catch (e) { console.error('assistant:', e); res.status(500).json({ reply: `Something went wrong: ${e.message}` }) }
})

/* ================= AUTOPILOT ================= */

/**
 * The whole front office in one call: a customer email in, a paid job on the board out.
 *
 * Reads the email → finds or creates the customer → writes the estimate → sends and marks
 * it approved → converts to an invoice + production job → records the deposit. Everything
 * downstream (the mockup) the client adds as a visual flourish. When a real inbound
 * webhook + Stripe are wired, this same chain runs untouched with nobody clicking.
 */
app.post('/api/autopilot', outboundLimit, async (req, res) => {
  try {
    const text = String(req.body?.text || '')
    if (text.trim().length < 8) return res.status(400).json({ error: 'Paste the customer email first' })
    const steps = []
    const mark = (key, label, detail, data) => steps.push({ key, label, detail, ...(data || {}) })

    // 1 — read the email into a structured order
    const order = await parseIntake(text)
    const pieces = sizeTotal(order.sizes) || order.total_pieces || 48
    mark('read', 'Read the email', `${order.garment} · ${pieces} pcs · ${order.decoration}${order.due_hint ? ` · due ${order.due_hint}` : ''}`, { via: order.source, due_hint: order.due_hint || null })

    // 2 — find or create the customer
    // The customer's identity is usually IN the message they sent — an address in the signature, a
    // "From:" line on a forward. Falling back to a row called "New customer" every time buried the
    // real contact book, so read it out of the text when the caller didn't pass one.
    const foundEmail = req.body?.contact_email || findEmail(text, { exclude: [getSettings().shop_email] })
    const nameFromEmail = foundEmail ? foundEmail.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim() : ''
    const wantName = req.body?.contact_name || nameFromEmail
    let contact = foundEmail ? get('SELECT * FROM contacts WHERE lower(email) = lower(?)', foundEmail) : null
    if (!contact && wantName) contact = get('SELECT * FROM contacts WHERE lower(name) = lower(?)', wantName)
    // Price BEFORE creating a new contact. Pricing can legitimately return null (no quantity in the
    // message) or throw (supplier down); doing it first means a failed quote doesn't leave an
    // orphan "autopilot" contact behind with no estimate. Use the matched contact's exemption if we
    // have one; a brand-new autopilot contact is never tax-exempt.
    const s = getSettings()
    const priced = await priceIntakeLive(order, s, { taxRate: contact?.tax_exempt ? 0 : null })
    if (!priced) return res.status(400).json({ error: "That request doesn't say how many pieces — a price can't be guessed from nothing." })

    let isNew = false
    if (!contact) {
      isNew = true
      const id = Number(run('INSERT INTO contacts (name, email, phone, notes, tags, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
        wantName || 'New customer', foundEmail || '', '', order.notes || '', 'autopilot', now(), now()).lastInsertRowid)
      contact = get('SELECT * FROM contacts WHERE id = ?', id)
      logActivity('contact', `Customer created by Autopilot — ${contact.name}`, { contact_id: id })
    }
    mark('customer', isNew ? 'Added the customer' : 'Matched the customer', contact.name, { contact_id: contact.id })

    // 3 — write the estimate
    const items = freezeUpcharges(priced.items)
    const t = priced.totals
    const estNum = nextEstimateNumber()
    const estId = Number(run('INSERT INTO estimates (contact_id, estimate_number, status, items, subtotal, tax, total, tax_rate, notes, rush_days, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      contact.id, estNum, 'draft', JSON.stringify(items), t.subtotal, t.tax, t.total, priced.taxRate, order.notes || '',
      priced.rushDays || 0, now()).lastInsertRowid)
    logActivity('estimate', `Estimate ${estNum} written by Autopilot — ${money(t.total)}`, { contact_id: contact.id })
    syncPipeline(get('SELECT * FROM estimates WHERE id = ?', estId), 'created')
    mark('estimate', 'Wrote the estimate', `${estNum} · ${money(t.total)}`, { estimate_id: estId, total: t.total, blank: priced.quote?.blank || null })
    if (priced.quote?.blank) mark('blank', 'Priced the blank', blankCostLabel(priced.quote.blank), { blank: priced.quote.blank })
    const q = priced.quote

    // 4 — always create the production job (in 'new'), so the mockup has a home and the
    // shop can see the work — but DON'T convert/charge yet. That's the reviewable draft.
    const grid = rollupSizes(items)
    const jobNum = nextJobNumber()
    // A date the customer actually stated beats our default turnaround — reading it out of the
    // email is the entire point of Autopilot, and quietly scheduling "10 working days from today"
    // over their "by the 8th" is how a shop misses a deadline it already agreed to. parseIntake
    // hands back due_hint already normalised to ISO (and never in the past), so it drops straight
    // in. With no stated date we fall back to the standard clock exactly as before.
    const autoDue = addBusinessDays(todayIso(), order.rush ? 3 : 10)
    const dueDate = order.due_hint || autoDue
    // Keep the turnaround figure honest about the date we just committed to, so the schedule and
    // the at-risk warnings are measured against the real deadline rather than a default.
    const turnaroundDays = order.due_hint
      ? Math.max(1, businessDaysBetween(todayIso(), dueDate))
      : (order.rush ? 3 : 10)
    const jobId = Number(run('INSERT INTO jobs (contact_id, estimate_id, job_number, title, status, stage, decoration, garment, sizes, line_sizes, quantities, due_date, turnaround_days, approval_gated, rush, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      contact.id, estId, jobNum, `${pieces} ${order.garment}`, 'active', 'new', order.decoration, order.garment,
      JSON.stringify(grid), JSON.stringify(garmentLines(items)), sizeSummary(grid),
      // 16 placeholders need 16 arguments. This bound only 15, and node:sqlite pads the tail with
      // NULL instead of throwing — so every Autopilot job landed shifted one column left:
      // due_date got the turnaround number (3/10), approval_gated got the notes text, and notes got
      // a timestamp. A due_date of "10" is an INTEGER, which sorts below every ISO date and matches
      // `due_date <= date('now','+7 day')`, so the job was pinned to the top of the board and stuck
      // in "due tomorrow" forever.
      // addBusinessDays parses `String(from).slice(0,10)`, so it needs an ISO date string,
      // not a Date object (String(new Date()) starts "Tue Jul 28…" and yields Invalid Date).
      dueDate,                                          // due_date
      turnaroundDays,                                   // turnaround_days
      0,                                                // approval_gated
      priced.rushDays > 0 ? 1 : 0,                      // rush — the tier the customer was billed
      order.notes || '', now(), now()).lastInsertRowid)

    // Autonomy dial: 'review' (default, conservative) stops here with an editable draft;
    // 'auto' fires the irreversible customer-facing steps (send, approve, charge) too.
    // Full Auto also stands down when the model read the customer's message differently from the
    // deterministic parser. mergeIntake refuses the overwrite either way, but a disagreement on a
    // priced field is the one thing on this path that nobody else is going to look at — and the
    // message being parsed was written by the person who benefits from getting it wrong.
    const held = order.needs_review || []
    const mode = (req.body?.mode === 'auto' && !held.length) ? 'auto' : 'review'
    let committed = null
    if (mode === 'auto') {
      committed = commitAutopilot(estId, contact, { steps, jobId })
    }

    res.json({
      order, steps, isNew, mode, committed: !!committed && !committed.blocked, send_blocked: committed?.blocked ? committed.code : null,
      held_for_review: held, ai_note: order.ai_note || '', email_live: notifyStatus(s).shop_email,
      contact, estimate: get('SELECT * FROM estimates WHERE id = ?', estId),
      invoice: committed?.invoice || null, job: get('SELECT * FROM jobs WHERE id = ?', jobId),
      art_hint: order, // the client uses this to synthesize/extract the artwork + mockup
    })
  } catch (e) { console.error('autopilot:', e); res.status(500).json({ error: e.message }) }
})

/**
 * Phase 2 — the irreversible, customer-facing steps: send, mark approved, invoice, take the
 * deposit, move the job into prepress. Runs automatically in full-auto, or on demand when the
 * human approves a reviewed draft. Idempotent-ish: skips if already invoiced.
 */
function commitAutopilot(estId, contact, { steps, jobId } = {}) {
  const e = get('SELECT * FROM estimates WHERE id = ?', estId)
  if (!e) return null
  const existing = get('SELECT * FROM invoices WHERE estimate_id = ?', estId)
  if (existing) return { invoice: existing }
  const mark = (key, label, detail, data) => steps?.push({ key, label, detail, ...(data || {}) })
  const s = getSettings()

  /* This used to run all the way through however many times it was called, and the "already
   * invoiced" guard above became dead the moment autopilot stopped raising invoices. So a second
   * press of Send — the "did that work?" press — mailed the customer the same estimate again,
   * and a third mailed it a third time. Worse, it wrote `status='sent'` unconditionally: an
   * estimate the customer had already APPROVED went back to 'sent' with approved_at still set,
   * the pipeline card stuck on won, and the shop looking at a quote that says it is waiting on a
   * customer who already said yes. POST /api/estimates/:id/send has carried exactly this guard
   * since c273ef4; this path never got it. */
  const settled = ['approved', 'declined', 'invoiced'].includes(e.status)
  if (settled) {
    mark('sent', `Already ${e.status}`, 'The customer has answered this one — nothing was re-sent.',
      { estimate_id: estId, approve_link: shareUrl('estimate', estId) })
    return { invoice: null, job: get('SELECT * FROM jobs WHERE estimate_id = ?', estId), sent: false, already: true }
  }
  if (e.status === 'sent' && e.sent_at) {
    mark('sent', 'Already sent', `Sent ${e.sent_at} — waiting on the customer’s approval.`,
      { estimate_id: estId, approve_link: shareUrl('estimate', estId) })
    return { invoice: null, job: get('SELECT * FROM jobs WHERE estimate_id = ?', estId), sent: false, already: true }
  }

  // Autopilot SENDS the estimate and stops. It used to, in the very next line, mark the estimate
  // 'approved' with "Customer said yes" and raise a real invoice — before the customer had any
  // chance to reply. That fabricated a consent that never happened: a phantom unpaid invoice in
  // A/R for money nobody agreed to, a "won" deal in the pipeline, and a job pushed to prepress on
  // an order that might never come. The customer's approval is a real event — they click Approve
  // on the estimate page (/p/estimate/:id/approve), which fires estimate.approved and is where the
  // conversion belongs. Autopilot's job ends at a sent estimate and a visible "waiting on them".
  //
  // Same recipient rule as POST /api/estimates/:id/send, checked BEFORE anything is written. This
  // marked the quote 'sent' and moved the deal first, then queueEmail threw for a customer with no
  // address: the estimate stayed 'sent' with nothing mailed, every retry answered "Already sent",
  // and full-auto mode returned a 500 after those partial writes.
  const recipient = documentRecipient(e, 'estimate')
  if (recipient.blocked) {
    mark('sent', 'Not sent', `${recipient.blocked} Add an email address to the customer, then send it.`, { estimate_id: estId, code: 'no_email' })
    return { invoice: null, job: jobId ? get('SELECT * FROM jobs WHERE id = ?', jobId) : get('SELECT * FROM jobs WHERE estimate_id = ?', estId), sent: false, blocked: true, code: 'no_email', error: recipient.blocked }
  }
  // Status and the outbox row together: a quote is 'sent' exactly when its email was queued.
  tx(() => {
    run(`UPDATE estimates SET status='sent', sent_at=COALESCE(sent_at,?) WHERE id=?`, now(), estId)
    queueEmail({ contact,estimate_id:e.id,recipient_revision:e.recipient_revision,kind: 'estimate', subject: `Estimate ${e.estimate_number} from ${s.shop_name}`, template: s.email_template_estimate,
      vars: { estimate_number: e.estimate_number, total: money(e.total) } })
  })
  syncPipeline(get('SELECT * FROM estimates WHERE id = ?', estId), 'sent')
  logActivity('estimate', `Estimate ${e.estimate_number} sent to ${contact.name} by autopilot`, { contact_id: contact.id })
  // The same event the manual Send fires. Without it the shop's own rules never saw an autopilot
  // quote go out — the shipped default "Flag big quotes for a personal call" is dead on exactly
  // the path nobody is watching — and no webhook subscriber heard about it either, because
  // dispatchSubscriptions lives inside fireAuto.
  fireAuto('estimate.sent', { estimate: get('SELECT * FROM estimates WHERE id = ?', estId), contact, total: e.total })
  mark('sent', 'Estimate sent', 'Waiting on the customer’s approval', { estimate_id: estId, approve_link: shareUrl('estimate', estId) })
  const job = jobId ? get('SELECT * FROM jobs WHERE id = ?', jobId) : get('SELECT * FROM jobs WHERE estimate_id = ?', estId)
  return { invoice: null, job: job ? get('SELECT * FROM jobs WHERE id = ?', job.id) : null, sent: true }
}

/** Fire a reviewed draft: the human approved it, now run the customer-facing steps. */
app.post('/api/autopilot/commit', wrap((req, res) => {
  const estId = +req.body?.estimate_id
  const e = get('SELECT * FROM estimates WHERE id = ?', estId)
  if (!e) return res.status(404).json({ error: 'Estimate not found' })
  const contact = get('SELECT * FROM contacts WHERE id = ?', e.contact_id)
  const steps = []
  const r = commitAutopilot(estId, contact, { steps })
  if (r?.blocked) return res.status(400).json({ error: `${r.error} Open Delivery contacts on this document to update it.`, code: r.code, steps, estimate: get('SELECT * FROM estimates WHERE id = ?', estId) })
  res.json({ ok: true, steps, already: !!r?.already, sent: !!r?.sent, invoice: r?.invoice || null, job: r?.job || null,
    email_live: notifyStatus(getSettings()).shop_email, estimate: get('SELECT * FROM estimates WHERE id = ?', estId) })
}))

/* ================= AI ================= */

app.get('/api/ai/status', async (_req, res) => {
  try { res.json(await aiStatus(true)) } catch (e) { res.json({ available: false, reason: e.message }) }
})

/**
 * Paste an email, get a draft order. Works with or without a model — see lib/ai.mjs.
 *
 * It returns the PRICE as well as the parse, because the screen that consumes this used to work
 * it out itself. views/intake.js carried a third pricing engine (`intakeQuote`) alongside
 * priceIntake and the quote screen: it wrote a bare "RUSH." onto the customer-visible line and
 * then charged the standard rate, and it ignored the shop's price book and its live blank cost.
 * On a 300-piece 3-day rush that is $3,101.00 where the canonical price is $5,705.00 — $1,860 of
 * dropped rush and $744 of engine divergence, on the biggest quoting surface in the product.
 * v1.18.0 and v1.19.0 fixed exactly this on the automated paths and in the assistant. One
 * expression, one answer, on every path.
 */
app.post('/api/ai/intake', async (req, res) => {
  try {
    const text = String(req.body?.text || '')
    if (text.trim().length < 8) return res.status(400).json({ error: 'Paste the customer message first' })
    const order = await parseIntake(text)
    // A message that never says how many is still worth reading — the shop fills the grid in on
    // the estimate. Price it at a stated assumption rather than inventing a quantity silently, so
    // the screen can say which number the figure in front of them belongs to.
    const stated = sizeTotal(order.sizes) || Number(order.total_pieces) || 0
    const assumed = stated > 0 ? 0 : 24
    const priced = await priceIntakeLive(assumed ? { ...order, total_pieces: assumed } : order, getSettings())
    res.json({ ...order, assumed_pieces: assumed || null, priced: priced ? { pieces: priced.pieces, items: priced.items, quote: priced.quote } : null })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

/**
 * Price an order the guided "Make an estimate" screen built from plain choices — garment, sizes,
 * decoration, print locations — with the same engine every automated path uses (priceIntakeLive).
 * Nothing is written. The screen shows the figure while the shop is still choosing, then creates
 * the estimate through POST /api/estimates with the lines this returned.
 */
app.post('/api/quick-price', wrap(async (req, res) => {
  const b = req.body?.order
  if (!b || typeof b !== 'object' || Array.isArray(b)) return res.status(400).json({ error: 'Describe the order first', code: 'invalid_order' })
  const text = (v, max = 120) => String(v ?? '').trim().slice(0, max)
  const count = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, 100000) : 0 }
  const sizes = {}
  if (b.sizes && typeof b.sizes === 'object' && !Array.isArray(b.sizes)) {
    for (const k of SIZES) { const n = count(b.sizes[k]); if (n) sizes[k] = n }
  }
  const locations = (Array.isArray(b.locations) ? b.locations : []).slice(0, 8)
    .map((l) => ({ name: text(l?.name, 40) || 'Front', colors: Math.min(12, Math.max(1, count(l?.colors) || 1)) }))
  const order = {
    garment: text(b.garment) || 'Garment', garment_color: text(b.garment_color, 40),
    sizes, total_pieces: count(b.total_pieces), decoration: text(b.decoration, 40) || 'Screen Print',
    locations: locations.length ? locations : [{ name: 'Front', colors: 1 }],
    dark_garment: b.dark_garment === true,
    // Embroidery bills by stitch count and DTF by printed area. Neither was read here, so every
    // embroidery quote was priced at 8,000 stitches and every transfer at 50 sq in, whatever the
    // design. Passed through when the caller knows them; the engine's defaults apply otherwise.
    ...(count(b.stitches) ? { stitches: Math.min(count(b.stitches), 200000) } : {}),
    ...(Number(b.print_area) > 0 ? { print_area: Math.min(Number(b.print_area), 2000) } : {}),
  }
  // A tax-exempt buyer is quoted untaxed here exactly as POST /api/estimates will store it.
  const contactId = Number(req.body?.contact_id)
  const taxRate = Number.isInteger(contactId) && contactId > 0 ? taxRateFor(contactId) : null
  const priced = await priceIntakeLive(order, getSettings(), { timeoutMs: 4000, taxRate })
  if (!priced) return res.json({ priced: null, reason: 'no_quantity' })
  res.json({ priced: { pieces: priced.pieces, items: priced.items, totals: priced.totals, tax_rate: priced.taxRate,
    per_piece: priced.quote.perPiece, blank: priced.quote.blank, service: priced.quote.service } })
}))

app.post('/api/ai/draft', async (req, res) => {
  try {
    const c = req.body?.contact_id ? get('SELECT * FROM contacts WHERE id = ?', +req.body.contact_id) : null
    res.json(await draftReply({ contact: c, context: String(req.body?.context || ''), intent: String(req.body?.intent || 'follow up politely') }))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

/* ================= ROI / JOB COSTING ================= */

app.get('/api/roi', wrap((req, res) => res.json(shopRoi({ completedOnly: req.query.completed === '1' }))))

app.get('/api/roi/:jobId', wrap((req, res) => {
  const j = get('SELECT * FROM jobs WHERE id = ?', +req.params.jobId)
  if (!j) return res.status(404).json({ error: 'Job not found' })
  res.json(jobRoi(j))
}))

/* ================= GARMENTS / SUPPLIERS ================= */

app.get('/api/garments', wrap((_req, res) => res.json({ garments: listGarments(), suppliers: supplierStatus(getSettings()) })))

app.get('/api/suppliers/lookup', async (req, res) => {
  try { res.json(await lookupLive(String(req.query.style || ''), getSettings())) }
  catch (e) { res.status(502).json({ error: e.message }) }
})

app.get('/api/suppliers/status', wrap((_req, res) => res.json(supplierStatus(getSettings()))))
registerStockRoutes(app, { wrap, requireRole }) // live stock per size on a quote line; the shop's own blank catalog

/**
 * Prove a distributor connection the only way that counts — resolve a real style and come back
 * with a real price. A credentials-shaped-right check would green-tick a key that can't quote.
 */
app.post('/api/suppliers/test', requireRole('manager'), wrap(async (req, res) => {
  const s = getSettings()
  const st = supplierStatus(s)
  if (!st.connected) return res.json({ ok: false, reason: 'No distributor credentials saved yet.' })
  const sample = String(req.body?.style || 'Gildan 5000').slice(0, 60)
  try {
    const b = await blankCost(sample, s, { color: req.body?.color || '', timeoutMs: 12000, allowLive: true })
    if (!b.live) return res.json({ ok: false, connected: st, reason: b.error || `Connected, but ${sample} came back with no live price — check the account has API access.`, fell_back_to: b.source })
    res.json({ ok: true, connected: st, label: blankCostLabel(b), blank: b })
  } catch (e) { res.json({ ok: false, connected: st, reason: e.message }) }
}))

/* ================= AI RECEPTIONIST (the configurable chatbot) ================= */

app.get('/api/agent/config', async (_req, res) => {
  try {
    const cfg = getBotConfig()
    const embed_key = tenantStore.getStore()?.tenant?.embed_key || (curSlug() ? getTenantBySlug(curSlug())?.embed_key : '') || 'demo'
    res.json({ config: cfg, ai: await aiStatus(), embed_key, presence: roomSize(curSlug()) })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

app.put('/api/agent/config', requireRole('manager'), wrap((req, res) => {
  const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  // These bind straight into TEXT columns; an object there was a node:sqlite named-parameter 500.
  const bad = textFieldError(b, ['name', 'greeting', 'persona', 'mode', 'knowledge', 'accent'])
  if (bad) return res.status(400).json(bad)
  // The accent is written into the widget's stylesheet on the shop's public website: a colour, nothing else.
  if (b.accent != null && b.accent !== '' && !/^#[0-9a-f]{6}$/i.test(String(b.accent))) return res.status(400).json({ error: 'Choose a six-digit hex color, such as #10d39a.', code: 'accent_invalid' })
  res.json({ config: saveBotConfig(b) })
}))

app.get('/api/agent/sessions', wrap((_req, res) => res.json({
  sessions: listSessions(),
  // Same rule as the three lists above: the count is unbounded so the card can say how many
  // people are actually waiting, rather than reporting the length of a capped window.
  waiting: get("SELECT COUNT(*) AS c FROM chat_sessions WHERE status = 'handoff'").c,
})))

app.get('/api/agent/sessions/:pid', wrap((req, res) => {
  const s = sessionByPublicId(req.params.pid)
  if (!s) return res.status(404).json({ error: 'Session not found' })
  res.json({ session: s, messages: sessionMessages(s.id) })
}))

/** A human takes over a bot chat. Records the reply, and delivers it to the visitor if we have a way. */
app.post('/api/agent/sessions/:pid/reply', outboundLimit, wrap((req, res) => {
  const s = sessionByPublicId(req.params.pid)
  if (!s) return res.status(404).json({ error: 'Session not found' })
  const text = String(req.body?.text || '').trim()
  if (!text) return res.status(400).json({ error: 'Empty reply' })
  agentReply(s, text)
  const contact = s.contact_id ? get('SELECT * FROM contacts WHERE id = ?', s.contact_id) : null
  // If the visitor left an email/phone, actually reach them; otherwise it waits in the live chat.
  if (contact?.email) queueEmail({ contact, subject: `Re: your message to ${getSettings().shop_name}`, template: text, vars: {}, kind: 'chat' })
  else if (contact?.phone) queueSms({ contact, body: text })
  rtBroadcast('chat', { session: s.public_id })
  res.json({ ok: true, messages: sessionMessages(s.id) })
}))

/**
 * "Draft with AI" for the inbox — supercharged assist. Builds a suggested reply grounded in the
 * conversation + the shop's knowledge base, for a human to edit and send. Needs the shop's own AI
 * key; degrades to a clear message when there's none.
 */
app.post('/api/agent/draft', requireRole('staff'), wrap(async (req, res) => {
  const pid = req.body?.session_pid || req.params.pid
  const sess = sessionByPublicId(String(pid || ''))
  if (!sess) return res.status(404).json({ error: 'Session not found' })
  const cfg = getBotConfig()
  const contact = sess.contact_id ? get('SELECT * FROM contacts WHERE id = ?', sess.contact_id) : null
  const transcript = transcriptFor(sess, 10, (m) => (m.role === 'visitor' ? 'Customer' : 'Shop'))
  const context = `You are the front desk of ${cfg.shop_name}, a custom apparel print shop. Draft a short, warm reply to the customer's latest message for a human teammate to review and send. Do not invent prices, dates, or policies. If you don't know, say the team will confirm.\n${cfg.knowledge ? `\nShop facts:\n${String(cfg.knowledge).slice(0, 1500)}\n` : ''}\nConversation so far:\n${transcript || '(no messages yet)'}`
  const out = await draftReply({ contact, context, intent: 'assist' })
  if (!out.text) return res.json({ ok: false, reason: out.ai_note || 'Add your AI key in Settings to draft replies.' })
  res.json({ ok: true, text: out.text })
}))

/** Owner-side live preview of the bot — runs the real engine against a throwaway session. */
/**
 * The owner testing their own bot from Settings. Manager-gated like PUT /api/agent/config next
 * door — the session it mints is stamped 'preview', which captureLead() treats as shop-originated,
 * so who can mint one is part of the guard rather than a convenience.
 */
app.post('/api/agent/preview', requireRole('manager'), async (req, res) => {
  try {
    const b = req.body || {}
    let s = b.session ? sessionByPublicId(b.session) : null
    if (!s) s = startSession({ channel: 'preview' })
    const out = await respond(s, String(b.text || ''), getBotConfig())
    res.json({ session: s.public_id, reply: out.reply, quick: out.quick, state: out.state })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

/* ================= REAL DELIVERY (SMTP + Twilio) ================= */

app.get('/api/notify/status', wrap((_req, res) => res.json(notifyStatus(getSettings()))))

// manager: it opens an outbound connection to a host the shop chose (see smtpPrivateAllowed).
app.post('/api/notify/verify-email', requireRole('manager'), async (_req, res) => {
  try { res.json(await verifyEmail(getSettings())) } catch (e) { res.json({ ok: false, error: e.message }) }
})

/**
 * Prove delivery is wired by sending yourself one message.
 *
 * The destination is restricted to the shop's own contact details (or the signed-in member's own
 * address): with a free-form `to` this was an authenticated open relay — any member could mail or
 * text arbitrary strangers from the shop's SMTP and Twilio accounts, on the shop's dime and its
 * sending reputation. Phones compare on their last 10 digits so E.164 and (714) 555-1234 match.
 */
app.post('/api/notify/test', requireRole('manager'), async (req, res) => {
  try {
    const s = getSettings()
    const to = String(req.body?.to || '').trim()
    const channel = req.body?.channel === 'sms' ? 'sms' : 'email'
    if (!to) return res.status(400).json({ error: 'Where should the test go?' })
    const last10 = (v) => String(v || '').replace(/\D/g, '').slice(-10)
    const matches = channel === 'sms'
      ? (v) => last10(v).length === 10 && last10(v) === last10(to)
      : (v) => !!v && String(v).trim().toLowerCase() === to.toLowerCase()
    const allowed = channel === 'sms' ? [s.shop_phone] : [s.shop_email, req.member?.email, req.tenant?.owner_email]
    if (!allowed.some(matches)) {
      return res.status(403).json({ error: channel === 'sms' ? "A test SMS only goes to the shop's own phone number — set it in Settings first." : "A test email only goes to the shop's own address or your sign-in email." })
    }
    const r = channel === 'sms'
      ? await sendSms({ to, body: `Test from ${s.shop_name} via PrintShopCRM. SMS is wired.`, settings: s })
      : await sendEmail({ to, subject: `Test from ${s.shop_name}`, body: `This is a test email from ${s.shop_name}'s PrintShopCRM. If you got this, delivery is wired.`, settings: s })
    res.json(r)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

/* ================= PRICING MATRIX (profit guard) ================= */

/**
 * Generate the shop's live pricing matrix + margin guard from its own costing settings.
 * Query overrides let the UI recompute instantly as the shop tweaks assumptions without
 * saving them. Every cell carries its real margin and whether it falls below the floor.
 */
app.get('/api/pricing/matrix', wrap((req, res) => {
  const s = getSettings()
  const num = (v, d) => (v == null || v === '' || isNaN(Number(v)) ? d : Number(v))
  const q = req.query

  // Embroidery and DTF don't price on colors, so they get their own charts rather than being forced
  // through the screen-print grid: embroidery bills by stitch count, DTF by the square inch of film
  // plus the labor of pressing it. Both carry quantity price breaks.
  if (q.chart === 'embroidery') {
    const m = embroideryMatrix({
      garmentCost: num(q.garment, 4), markup: num(q.markup, Number(s.default_markup) || 2),
      ratePer1k: num(q.rate_1k, Number(s.emb_rate_per_1k) || 1),
      minCharge: num(q.min_charge, Number(s.emb_min_charge) || 5),
      digitizingFee: num(q.digitizing, Number(s.emb_digitizing_fee) || 25),
    })
    return res.json({ matrix: m, defaults: {
      garment: 4, markup: Number(s.default_markup) || 2, rate_1k: Number(s.emb_rate_per_1k) || 1,
      min_charge: Number(s.emb_min_charge) || 5, digitizing: Number(s.emb_digitizing_fee) || 25 } })
  }
  if (q.chart === 'dtf') {
    const m = dtfMatrix({
      garmentCost: num(q.garment, 4), markup: num(q.markup, Number(s.default_markup) || 2),
      pricePerSqIn: num(q.per_sq_in, Number(s.dtf_price_per_sq_in) || 0.035),
      pressFee: num(q.press_fee, Number(s.dtf_press_fee) || 1.25),
      minCharge: num(q.min_charge, Number(s.dtf_min_per_piece) || 1.5),
    })
    return res.json({ matrix: m, defaults: {
      garment: 4, markup: Number(s.default_markup) || 2, per_sq_in: Number(s.dtf_price_per_sq_in) || 0.035,
      press_fee: Number(s.dtf_press_fee) || 1.25, min_charge: Number(s.dtf_min_per_piece) || 1.5 } })
  }
  const matrix = pricingMatrix({
    garmentCost: num(q.garment, 4),
    markup: num(q.markup, Number(s.default_markup) || 2),
    screenFee: num(q.screen_fee, Number(s.screen_fee) || 25),
    shopRate: num(q.rate, Number(s.shop_hourly_rate) || 75),
    utilization: num(q.util, Number(s.utilization_pct) || 30) / 100,
    spoilage: num(q.spoilage, Number(s.spoilage_pct) || 2),
    press: q.press || s.press_type || 'auto',
    targetMargin: num(q.target, Number(s.target_margin_pct) || 45),
    decoration: q.deco || 'Screen Print',
    decoMult: parse(s.service_pricing, {}), // the shop's own per-service pricing rules
  })
  res.json({
    matrix,
    defaults: {
      garment: 4, markup: Number(s.default_markup) || 2, screen_fee: Number(s.screen_fee) || 25,
      rate: Number(s.shop_hourly_rate) || 75, util: Number(s.utilization_pct) || 30,
      target: Number(s.target_margin_pct) || 45, press: s.press_type || 'auto',
    },
  })
}))

/* ================= PRICE BOOK ================= */

/**
 * The shop's price book: every service it can sell, the stock rates it starts on, and whatever it
 * has changed. A shop can rewrite any number here and invent services the stock book never had —
 * the defaults exist so a brand-new shop can quote in the first minute, not to constrain anyone.
 */
app.get('/api/pricebook', wrap((_req, res) => {
  const s = getSettings()
  const book = resolveBook(s.price_book)
  res.json({
    services: serviceNames(book).map((name) => {
      const svc = book.services[name]
      return {
        name, axis: svc.axis, axisLabel: AXIS_LABEL[svc.axis] || svc.axis,
        base: svc.base, perUnit: svc.perUnit, unitSize: svc.unitSize || null,
        minPerPiece: svc.minPerPiece || 0, pressFee: svc.pressFee || 0,
        setup: svc.setup, custom: !!svc.custom, edited: !!svc.edited,
        stock: STOCK_SERVICES[name] ? { base: STOCK_SERVICES[name].base, perUnit: STOCK_SERVICES[name].perUnit, setupFee: STOCK_SERVICES[name].setup.fee } : null,
        matrix: serviceMatrix({ book, service: name }),
      }
    }),
    bands: book.bands,
    axes: Object.entries(AXIS_LABEL).map(([k, v]) => ({ key: k, label: v })),
  })
}))

/**
 * Save the shop's own prices. Stores ONLY what differs from stock, so a shop that edits one number
 * keeps getting improvements to everything else — and "reset" is just deleting the key.
 */
/**
 * Parse an uploaded price sheet (CSV / pasted grid) into matrix cells for ONE service. The grid is
 * quantities down the first column, axis values (colours / stitch counts / sq-in) across the first
 * row. Returns `{ cells: {"48|3": 4.25, ...}, rows, cols }` for the client to review, then save via
 * PUT /api/pricebook with `{ matrices: { <service>: cells } }`. This is the "upload your own matrix".
 */
/** The editable price matrix for one service (qty rows x unit cols), with custom-cell flags. */
app.get('/api/pricebook/matrix', wrap((req, res) => {
  const book = resolveBook(getSettings().price_book)
  // hasOwn, not a bare lookup: book.services is a plain {}, so `?service=constructor`,
  // `__proto__`, `toString` and `valueOf` were all "found" as services and then threw inside
  // serviceMatrix reading s.setup.fee — a 500 on junk instead of a clean fallback. GET
  // /api/export/:table.csv carries this fix and this reasoning already; these two never got it.
  const asked = String(req.query.service ?? '')
  const service = Object.hasOwn(book.services, asked) ? asked : serviceNames(book)[0]
  const maxColors = req.query.colors ? Number(req.query.colors) : 8
  const m = serviceMatrix({ book, service, maxColors })
  if (!m) return res.status(404).json({ error: 'No such service' })
  res.json({ matrix: m, services: serviceNames(book) })
}))

app.post('/api/pricebook/import', uploadMem.single('file'), reTenant, requireRole('manager'), wrap((req, res) => {
  const text = req.file ? req.file.buffer.toString('utf8') : String(req.body?.text || '')
  if (!text.trim()) return res.status(400).json({ error: 'Upload a CSV or paste your price grid.' })
  const book = resolveBook(getSettings().price_book)
  const service = Object.hasOwn(book.services, String(req.body?.service ?? '')) ? String(req.body.service) : null
  if (!service) return res.status(400).json({ error: 'Pick which service this price sheet is for.' })
  // Split rows/cols on comma or tab; tolerate $ and commas in numbers.
  const money = (v) => { const n = Number(String(v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null }
  const cellsIn = text.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split(/[\t,]/).map((c) => c.trim()))
  if (cellsIn.length < 2) return res.status(400).json({ error: 'Need a header row of colors/units and at least one quantity row.' })
  /**
   * NOT compacted. The header array is read POSITIONALLY against each data row, so removing a
   * heading shifts every price after it one column to the left and drops the last.
   *
   * A real screen-print card has an underbase column ("White Base") between the colour columns —
   * ordinary, not exotic — and a garment-price or spacer column is just as common. That heading
   * strips to '' → Number('')||0 → 0 → removed, and [1,2,0,3,4] became [1,2,3,4]. Measured on a
   * real multipart upload of an eight-row sheet: of the 32 cells stored, 16 held the wrong price
   * and the entire 4-colour column was dropped. The 144-piece 3-colour cell held the $0.45
   * underbase upcharge, so quoteService answered $64.80 on a run the shop's own sheet prices at
   * $590.40 — 89% under — while 5-colour fell silently back to the built-in calculator.
   *
   * The response said `filled: 32` and the screen said "Imported 32 price(s) from your sheet",
   * which is the count of cells WRITTEN and was therefore green.
   *
   * Keeping the zeros in makes the loop below skip that one column — `if (units && price != null)`
   * was already the right test — instead of shifting everything after it.
   */
  const header = cellsIn[0].slice(1).map((h) => Math.round(Number(String(h).replace(/[^0-9.]/g, '')) || 0))
  if (!header.some((n) => n > 0)) return res.status(400).json({ error: 'The first row should list the colors / stitch counts / sizes.' })
  // The headings we could not read, named, so the shop is told what was left out rather than
  // being handed a green count over a sheet that is missing a column.
  const unnamed = cellsIn[0].slice(1).filter((h, i) => !header[i] && String(h || '').trim())
  // A row label is a quantity BAND, and every real price card writes them as ranges. Stripping the
  // non-digits read "288-499" as the number 288,499 and "500-999" as 500,999, so bandMinFor put
  // eight ordinary rows onto the single 500+ band where each overwrote the last and the 1000+ row
  // won: "Imported 24 prices", THREE stored, and every break from 12 to 499 silently back on the
  // built-in calculator and its $3.00 floor. A 300-piece 2-colour order then quoted $900.00
  // against the shop's own sheet's $1,320.00. parseQtyRange is the reader lib/matrices.mjs
  // already uses for exactly this label.
  const bandMinOf = (label) => {
    const r = matrices.parseQtyRange(label)
    return r && Number.isFinite(r.min) && r.min > 0 ? Math.round(r.min) : 0
  }
  // The sheet's rows ARE the shop's price breaks, so any the stock list lacks is added — at the
  // factor that quantity already resolves to, which leaves every computed price exactly as it is
  // today and only stops two different rows sharing one cell key.
  const bands = [...book.bands]
  const cells = {}
  let skipped = 0
  for (const row of cellsIn.slice(1)) {
    const qty = bandMinOf(row[0])
    if (!(qty > 0)) continue
    if (!bands.some((b) => Number(b.min) === qty)) bands.push({ min: qty, factor: bandFor(qty, book.bands) })
    row.slice(1).forEach((raw, i) => {
      const units = header[i]
      const price = money(raw)
      if (units && price != null) cells[`${qty}|${units}`] = price
      else if (!units && price != null) skipped++
    })
  }
  // Report what was STORED, never what was read. That count is the shop's only evidence that its
  // own price sheet is the one the app will quote from — and now also what was NOT stored, which
  // is the half that used to be invisible.
  const filled = Object.keys(cells).length
  if (!filled) return res.status(400).json({ error: 'No prices found. Use plain numbers like 4.25.' })
  res.json({ ok: true, service, cells, filled, skipped, unnamed_columns: unnamed,
    cols: header.filter((n) => n > 0), bands: bands.sort((a, b) => a.min - b.min) })
}))

/** A plain JSON object — not an array, not a string, not null. */
const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)

app.put('/api/pricebook', requireRole('manager'), wrap((req, res) => {
  // `services` was taken on trust and walked with Object.entries. Handed a STRING, that yields one
  // entry per character: PUT {"services":"Screen Print"} minted twelve $0.00 services named "0"
  // through "11", and a 20,000-character value minted twenty thousand of them in a single 45ms
  // request. Every one is a full service object with an eight-row matrix, so GET /api/pricebook
  // went to 13.6 MB, /api/settings from 4 KB to 3.6 MB, and the Pricing and Settings screens with
  // them. Undoing it meant twenty thousand deletions one at a time.
  const incoming = req.body?.services ?? {}
  if (!isPlainObject(incoming)) {
    return res.status(400).json({ error: 'services must be an object keyed by service name', code: 'invalid_services' })
  }
  if (Object.keys(incoming).length > 100) {
    return res.status(400).json({ error: 'A price book can hold at most 100 services.', code: 'too_many_services' })
  }
  const bands = Array.isArray(req.body?.bands) ? req.body.bands : null
  const numOr = (v, d) => (v === null || v === undefined || String(v).trim() === '' ? d : (Number(v) || 0))
  // MERGE, don't replace. The editor saves one service card at a time, so a body carrying only
  // {"Screen Print": {...}} must not wipe the shop's embroidery rate or their invented services.
  const priorRaw = getSettings().price_book
  let out = {}
  try { out = JSON.parse(priorRaw || '{}').services || {} } catch { out = {} }
  for (const [name, v] of Object.entries(incoming)) {
    const clean = String(name).trim().slice(0, 40)
    if (!clean) continue
    // Each service must be an object too. A bare string or number here read every field as
    // undefined and silently saved a $0.00 rate under that name.
    if (!isPlainObject(v)) {
      return res.status(400).json({ error: `services[${JSON.stringify(clean)}] must be an object`, code: 'invalid_services' })
    }
    const stock = STOCK_SERVICES[clean]
    const entry = {
      axis: Object.values(AXIS).includes(v.axis) ? v.axis : (stock?.axis || AXIS.FLAT),
      base: Math.max(0, numOr(v.base, stock?.base ?? 0)),
      perUnit: Math.max(0, numOr(v.perUnit, stock?.perUnit ?? 0)),
      unitSize: Math.max(1, numOr(v.unitSize, stock?.unitSize ?? 1000)),
      minPerPiece: Math.max(0, numOr(v.minPerPiece, stock?.minPerPiece ?? 0)),
      pressFee: Math.max(0, numOr(v.pressFee, stock?.pressFee ?? 0)),
      setup: {
        label: v.setup?.label === null || v.setup?.label === '' ? null : String(v.setup?.label ?? stock?.setup.label ?? 'Setup').slice(0, 40),
        fee: Math.max(0, numOr(v.setup?.fee, stock?.setup.fee ?? 0)),
        per: v.setup?.per === 'color' ? 'color' : 'design',
        note: String(v.setup?.note ?? stock?.setup.note ?? '').slice(0, 120),
      },
    }
    // Only persist a built-in service if it actually differs from stock — keeps the saved book small
    // and lets an untouched service keep tracking any future change to the defaults.
    if (stock) {
      const same = entry.axis === stock.axis && entry.base === stock.base && entry.perUnit === stock.perUnit
        && entry.minPerPiece === (stock.minPerPiece || 0) && entry.pressFee === (stock.pressFee || 0)
        && entry.setup.fee === stock.setup.fee && entry.setup.label === stock.setup.label && entry.setup.per === stock.setup.per
      if (same) { delete out[clean]; continue }
    }
    out[clean] = entry
  }
  const saved = { services: out }
  let priorBands = null, priorMatrices = {}
  try { const pj = JSON.parse(priorRaw || '{}'); priorBands = pj.bands || null; priorMatrices = pj.matrices || {} } catch { priorBands = null; priorMatrices = {} }
  if (priorBands) saved.bands = priorBands
  if (bands && bands.length) {
    saved.bands = bands.map((b) => ({ min: Math.max(1, Number(b.min) || 1), factor: Math.max(0.1, Number(b.factor) || 1) }))
      .sort((a, b) => a.min - b.min)
  }
  // Custom price matrix — a shop's OWN per-cell prices, which win over the formula. Merge per cell:
  // a positive number sets the cell, an empty string / 0 / null clears it (reverts that cell to the
  // calculator). Keys are `${bandMin}|${units}`.
  //
  // `services` above got a 100-entry cap and a DELETE route after it was used to mint 20,000 junk
  // services. Its sibling here got neither, and the same trick worked better: the cell-key regex
  // bounds the SHAPE of a key but not how many there are, so one request minting `1|1` through
  // `1|60000` wrote 60,000 cells / 5,000 orphan matrices and took settings.price_book from 2 bytes
  // to 942 KB — a blob getSettings() loads on EVERY request in the process. And a matrix keyed to a
  // service that does not exist is invisible in GET /api/pricebook, so the owner could not even see
  // what to remove. The caps mirror lib/matrices.mjs LIMITS (60 rows x 40 cols).
  const MAX_MATRICES = 100
  const MAX_CELLS = 60 * 40
  const matrices = { ...priorMatrices }
  const rawMatrices = req.body?.matrices
  if (rawMatrices !== undefined && !isPlainObject(rawMatrices)) {
    return res.status(400).json({ error: 'matrices must be an object keyed by service name', code: 'invalid_matrices' })
  }
  const incMatrices = isPlainObject(rawMatrices) ? rawMatrices : null
  if (incMatrices) {
    if (Object.keys(incMatrices).length > MAX_MATRICES) {
      return res.status(400).json({ error: `A price book can hold at most ${MAX_MATRICES} price matrices.`, code: 'too_many_matrices' })
    }
    for (const [svc, cells] of Object.entries(incMatrices)) {
      const key = String(svc).trim().slice(0, 40)
      if (!key || !isPlainObject(cells)) continue
      if (Object.keys(cells).length > MAX_CELLS) {
        return res.status(400).json({ error: `A price matrix can hold at most ${MAX_CELLS} cells.`, code: 'too_many_cells' })
      }
      const m = { ...(matrices[key] || {}) }
      for (const [cell, price] of Object.entries(cells)) {
        if (!/^\d+\|\d+$/.test(cell)) continue
        const v = Number(price)
        if (price === '' || price === null || !(v > 0)) delete m[cell]
        else m[cell] = Math.round(v * 100) / 100
      }
      if (Object.keys(m).length > MAX_CELLS) {
        return res.status(400).json({ error: `A price matrix can hold at most ${MAX_CELLS} cells.`, code: 'too_many_cells' })
      }
      if (Object.keys(m).length) matrices[key] = m; else delete matrices[key]
    }
    if (Object.keys(matrices).length > MAX_MATRICES) {
      return res.status(400).json({ error: `A price book can hold at most ${MAX_MATRICES} price matrices.`, code: 'too_many_matrices' })
    }
  }
  if (Object.keys(matrices).length) saved.matrices = matrices
  setSetting('price_book', JSON.stringify(saved))
  const cellCount = Object.values(saved.matrices || {}).reduce((a, m) => a + Object.keys(m).length, 0)
  logActivity('note', `Price book updated — ${Object.keys(out).length} custom rate(s), ${cellCount} matrix cell(s)`)
  res.json({ ok: true, saved: Object.keys(out).length, cells: cellCount })
}))

/** Drop a service's overrides (built-in reverts to stock; a custom service is removed entirely). */
/**
 * Remove a service (and its matrix) — by `?name=`, or by the path for callers that already use it.
 *
 * The name is free text on "+ Add service", and "Front/Back" is an ordinary thing to call a
 * two-location print. In the path that becomes %2F, which the path-canonicalisation guard at the
 * top of this file refuses — and it has to: express.static decodes, so an encoded slash is how
 * `/uploads%2fF` would otherwise reach the file the /uploads ownership guard protects. Tightening
 * that guard left the shop holding a service it could neither reset nor delete, which is the exact
 * dead end this project measures itself by. The query string has no such problem: a slash there is
 * just a character. The path form stays for every name that does not contain one.
 */
const deletePricebookService = wrap((req, res) => {
  const name = String(req.query.name ?? req.params.name ?? '')
  if (!name) return res.status(400).json({ error: 'Name the service to remove.', code: 'no_name' })
  let saved = {}
  try { saved = JSON.parse(getSettings().price_book || '{}') } catch { saved = {} }
  if (saved.services) delete saved.services[name]
  // …and its matrix. Deleting only the service left the matrix behind, and a matrix keyed to a
  // service that no longer exists is not listed by GET /api/pricebook — so the bytes stayed in
  // settings.price_book forever with nothing in the UI able to name them, let alone remove them.
  if (saved.matrices) delete saved.matrices[name]
  setSetting('price_book', JSON.stringify(saved))
  res.json({ ok: true })
})
app.delete('/api/pricebook', requireRole('manager'), deletePricebookService)
app.delete('/api/pricebook/:name', requireRole('manager'), deletePricebookService)

/* ================= CUSTOM PRICE MATRICES =================
 * The shop's own price sheets, in any shape. Unlike /api/pricebook — which drives a calculator
 * that knows what a screen and a stitch count are — a matrix here is just a named grid with free
 * text headers, so a shop can hold pricing for work this software has never modelled: mug
 * printing, laser engraving, banner square footage, rush tiers, anything.
 *
 * Reads are open to any signed-in user (quoting needs them); writes are manager+, matching the
 * price book. See lib/matrices.mjs for the shape and why the grid is stored positionally.
 */

/** Every matrix the shop has, as summaries — plus the starter templates it can import. */
app.get('/api/matrices', wrap((_req, res) => {
  const list = matrices.listMatrices()
  res.json({
    matrices: list.map(matrices.summary),
    templates: matrices.templateSummaries(),
    units: Object.values(matrices.UNITS),
    limits: matrices.LIMITS,
  })
}))

/** One matrix, with every cell — what the editor and the quote picker load. */
app.get('/api/matrices/:id', wrap((req, res) => {
  const m = matrices.getMatrix(req.params.id)
  if (!m) return res.status(404).json({ error: 'No such price matrix' })
  res.json({ matrix: m })
}))

/**
 * Create a matrix — from scratch, or seeded from a starter template with `{ template: 'dtf' }`.
 * A template is a starting point: the new matrix is the shop's own copy, editable to the last cell,
 * with no link back to the template it came from.
 */
app.post('/api/matrices', requireRole('manager'), wrap((req, res) => {
  const b = req.body || {}
  try {
    const m = b.template ? matrices.createFromTemplate(b.template, b) : matrices.createMatrix(b)
    res.json({ matrix: m })
  } catch (e) { res.status(400).json({ error: e.message }) }
}))

/** Save a matrix. Send the whole grid; anything omitted keeps its current value. */
app.put('/api/matrices/:id', requireRole('manager'), wrap((req, res) => {
  try {
    const m = matrices.updateMatrix(req.params.id, req.body || {})
    if (!m) return res.status(404).json({ error: 'No such price matrix' })
    res.json({ matrix: m })
  } catch (e) { res.status(400).json({ error: e.message }) }
}))

/** Copy a matrix — the fast way to make a variant (a second brand, a wholesale sheet, 2026 prices). */
app.post('/api/matrices/:id/duplicate', requireRole('manager'), wrap((req, res) => {
  const m = matrices.duplicateMatrix(req.params.id, req.body?.name)
  if (!m) return res.status(404).json({ error: 'No such price matrix' })
  res.json({ matrix: m })
}))

/** Pre-select this matrix on new quotes. Exactly one matrix is the default at a time. */
app.post('/api/matrices/:id/default', requireRole('manager'), wrap((req, res) => {
  const m = matrices.setDefaultMatrix(req.params.id)
  if (!m) return res.status(404).json({ error: 'No such price matrix' })
  res.json({ matrix: m })
}))

app.delete('/api/matrices/:id', requireRole('manager'), wrap((req, res) => {
  if (!matrices.deleteMatrix(req.params.id)) return res.status(404).json({ error: 'No such price matrix' })
  res.json({ ok: true })
}))

/**
 * Price lookup — the call the quote screen makes. `row` and `col` accept either an index or the
 * header text, and omitting `row` while passing `qty` lets a quantity-banded matrix pick its own
 * row ("144 pieces" → the 144–287 band). Returns 200 with `price: null` when the cell is simply
 * empty, which is a real answer ("we don't price that combination"), not an error.
 */
app.get('/api/matrices/:id/price', wrap((req, res) => {
  const m = matrices.getMatrix(req.params.id)
  if (!m) return res.status(404).json({ error: 'No such price matrix' })
  const hit = matrices.lookupPrice(m, { row: req.query.row, col: req.query.col, qty: req.query.qty })
  res.json({
    matrix: { id: m.id, name: m.name, unit: m.unit, rowLabel: m.rowLabel, colLabel: m.colLabel },
    suggestedRow: matrices.rowIndexForQty(m.rows, req.query.qty),
    ...(hit || { price: null }),
  })
}))

/**
 * Read a price sheet (CSV upload or pasted grid) into matrix shape. Headers are kept as TEXT, so
 * "11 oz Mug" and "Both Sides" survive — the thing that made the old numbers-only importer useless
 * for any trade but screen printing. Creates a new matrix unless `replace` names an existing one.
 */
app.post('/api/matrices/import', uploadMem.single('file'), reTenant, requireRole('manager'), wrap((req, res) => {
  const text = req.file ? req.file.buffer.toString('utf8') : String(req.body?.text || '')
  if (!text.trim()) return res.status(400).json({ error: 'Upload a CSV or paste your price grid.' })
  let sheet
  try { sheet = matrices.parseSheet(text) } catch (e) { return res.status(400).json({ error: e.message }) }
  const replacing = Object.hasOwn(req.body || {}, 'replace')
  const replaceId = replacing ? Number(req.body.replace) : 0
  if (replacing && (!/^[0-9]+$/.test(String(req.body.replace)) || !Number.isSafeInteger(replaceId) || replaceId < 1))
    return res.status(400).json({ error: 'Choose a valid matrix to replace.' })
  const payload = {
    rows: sheet.rows, cols: sheet.cols, cells: sheet.cells,
    ...(sheet.cornerLabel ? { rowLabel: sheet.cornerLabel } : {}),
  }
  try {
    const m = tx(() => replaceId
      ? matrices.updateMatrix(replaceId, payload)
      : matrices.createMatrix({ ...payload, name: req.body?.name || 'Imported price sheet' }))
    if (!m) return res.status(404).json({ error: 'No such price matrix' })
    res.json({ matrix: m, filled: sheet.filled })
  } catch (e) { res.status(400).json({ error: e.message }) }
}))

/* ================= PRODUCTS / CATALOG ================= */

app.get('/api/products', wrap((_req, res) => {
  const garments = listGarments()
  const byBrand = {}
  for (const g of garments) (byBrand[g.brand] ||= []).push(g)
  // `removable`: only blanks the shop added — a built-in row comes back at the next start.
  res.json({ garments, byBrand, count: garments.length, suppliers: supplierStatus(getSettings()), removable: Object.fromEntries(garments.filter((g) => !isStockCatalogSku(g.sku)).map((g) => [g.id, true])) })
}))

/**
 * A job's garments and their own size grids, one entry per sized quote line.
 *
 * Three sources, in order of trust:
 *   1. jobs.line_sizes — written at conversion/quote/autopilot/import since the column existed.
 *   2. the estimate's items — every job written BEFORE that column has an empty line_sizes, and
 *      the per-garment data is still sitting on the estimate. This is what the packing slip has
 *      always read, which is why the packing slip was the one document that got it right.
 *   3. the flat rolled-up grid — a board-created job with no estimate behind it. Single garment
 *      by construction, so one entry is the whole truth.
 * No backfill migration is needed: (2) covers the entire history.
 */
const jobLines = (j) => {
  const stored = parse(j.line_sizes, [])
  if (Array.isArray(stored) && stored.length) return stored
  if (j.estimate_id) {
    const gl = garmentLines(parse(get('SELECT items FROM estimates WHERE id = ?', j.estimate_id)?.items, []))
    if (gl.length) return gl
  }
  // `garment` ONLY — never j.title. This description is handed to costFor(), which picks the SKU
  // the purchase order spends money on, and a job title is free text the shop types. "Reorder — 50
  // for the 3001 event" would have ordered 50 Bella+Canvas 3001, and "Repeat of 2000 shirts" a
  // Gildan 2000, both with matched:true and no warning. A board-created job with no garment on it
  // must keep coming back sku:null with the honest "set the exact style before submitting" warning:
  // a visible dead end is recoverable, a confidently wrong order is not.
  return [{ description: j.garment || '', garment: j.garment || '', sizes: parse(j.sizes, {}) }]
}

/** Build the supplier PO for a job's blanks (ready to submit when a supplier is connected). */
app.get('/api/jobs/:id/po', wrap((req, res) => {
  const j = get('SELECT * FROM jobs WHERE id = ?', +req.params.id)
  if (!j) return res.status(404).json({ error: 'Job not found' })
  const po = purchaseOrderReview(j, jobLines(j), getSettings())
  if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="PO-${j.job_number}.json"`)
  res.json(po)
}))

/**
 * Submit a garment PO to the connected distributor. Real spend, so it's manager-gated and
 * consolidated (one line per style/color/size) to avoid split shipments. `?dry=1` previews.
 */
app.post('/api/jobs/:id/po/submit', requireRole('manager'), wrap(async (req, res) => {
  const j = get('SELECT * FROM jobs WHERE id = ?', +req.params.id)
  if (!j) return res.status(404).json({ error: 'Job not found' })
  const s = getSettings()
  // Every garment on the job, each costed against its own style. jobLines() already falls back to
  // the estimate's items and then to the flat grid, which is what the old single-garment fallback
  // here was reaching for — one style at a time.
  const po = purchaseOrderReview(j, jobLines(j), s)
  po.po_number = `PSC-${j.job_number}`
  if (req.body?.dry_run) return res.json({ ok: true, dry_run: true, po })
  if (!po.lines.length) return res.status(400).json({ error: 'This job has no sized quantities to order.', po })

  // Idempotency. The PO number is deterministic (PSC-<job>), and submitting places a REAL,
  // chargeable order at the distributor. Without this, a double-click, a nervous re-click after a
  // slow response, or a retry after a timeout each created another purchase_orders row and fired
  // another order — four clicks, four shipments of the same blanks, billed to the shop. If this
  // job's PO is already submitted, return it and do not send again.
  const prior = get('SELECT * FROM purchase_orders WHERE job_id = ? AND po_number = ? ORDER BY id DESC LIMIT 1', j.id, po.po_number)
  // "Has it already gone out?" — not "is the status exactly 'submitted'?". See poAlreadySent().
  // The row is then claimed synchronously before anything is awaited: node:sqlite is synchronous
  // and there is no await between the read and the claim, so a concurrent request cannot slip past.
  if (prior && poAlreadySent(prior)) {
    const stored=getPurchaseOrder(prior.id)
    const confirmed=['confirmed_manual','confirmed_supplier'].includes(stored.placement_state)
    return res.json({ok:confirmed,already:true,pending:!confirmed,code:confirmed?'po_already_recorded':'po_placement_unverified',
      note:confirmed?'This order already has a recorded supplier confirmation. Nothing new was submitted.':'This PO has no recorded supplier confirmation. Check the supplier order history, then record the existing order here. Nothing new was submitted.',
      supplier:stored.manual_confirmation?.supplier||stored.supplier,order_id:stored.order_id,po,purchase_order:stored})
  }

  // Persist FIRST — the local PO record is what receiving works against, and the shop needs it even
  // when they place the order by hand in the distributor's portal (no live connection, or no SKU
  // matched yet). Auto-submission to the distributor is a best-effort layer on top. Reuse the
  // existing row on a retry rather than stacking duplicate draft/failed POs for the one job.
  const stored = prior || createPurchaseOrder(j, po, { status: 'draft' })
  // The current builder knows catalog style codes, not exact supplier size/color identifiers.
  // Persist a useful manual handoff without claiming placement or attempting an unsafe order.
  if (po.submission_ready !== true) {
    if (!prior || ['draft','manual_required'].includes(prior.status))
      run("UPDATE purchase_orders SET status='manual_required',updated_at=? WHERE id=?",now(),stored.id)
    return res.json({ok:false,pending:true,code:'po_manual_required',note:po.submission_note,
      supplier:po.supplier,po,purchase_order:getPurchaseOrder(stored.id)})
  }
  // Claim it before the await — see the note on ALREADY_SENT above.
  run("UPDATE purchase_orders SET status = 'submitting', updated_at = ? WHERE id = ?", now(), stored.id)
  let result = { ok: false, supplier: po.supplier, pending: true }
  try {
    result = await submitPurchaseOrder(po, s, { dryRun: false, poNumber: po.po_number })
  } catch (e) { result = { ok: false, supplier: po.supplier, code: e.code || 'po_not_submitted', error: e.code==='po_submission_uncertain' ? e.message : 'The order was not submitted. Review its size and color identifiers.', pending: true } }
  // Only a supplier receipt confirms API submission. A missing or lost response is unknown;
  // manual placement is recorded separately by an explicit manager acknowledgement.
  const claimed = result.ok && !result.order_id
  if (claimed) result = { ...result, ok: false, code:'po_submission_uncertain',error: 'The supplier did not confirm an order number. Check the supplier order history before placing anything again.' }
  const status = result.ok ? 'submitted' : result.code==='po_submission_uncertain' ? 'submission_uncertain' : (result.pending && !result.error ? 'manual_required' : 'failed')
  run('UPDATE purchase_orders SET status = ?, order_id = ?, submitted_at = ?, updated_at = ? WHERE id = ?',
    status, result.order_id || null, result.ok ? now() : null, now(), stored.id)
  logActivity('note', `Blanks PO ${po.po_number}: ${status}${result.supplier ? ` for ${result.supplier}` : ''}${result.order_id ? ` (order ${result.order_id})` : ''} — ${po.total_units} pcs`, { job_id: j.id, contact_id: j.contact_id })
  res.json({ ...result, po, purchase_order: getPurchaseOrder(stored.id) })
}))

app.post('/api/jobs/:id/po/manual', requireRole('manager'), wrap((req,res)=>{
  const j=get('SELECT * FROM jobs WHERE id=?',+req.params.id)
  if(!j)return res.status(404).json({error:'Job not found',code:'not_found'})
  const po=purchaseOrderReview(j,jobLines(j),getSettings())
  try {
    const result=confirmManualPurchaseOrder(j,po,req.body,req.member?.name||'Manager')
    if(!result.already)logActivity('note',`Manual PO ${result.purchase_order.po_number} confirmed with ${result.purchase_order.manual_confirmation.supplier} — reference ${result.purchase_order.manual_confirmation.reference}`,{job_id:j.id,contact_id:j.contact_id})
    res.json(result)
  } catch(error) {
    if(error.expose && error.status<500)return res.status(error.status).json({error:error.message,code:error.code})
    throw error
  }
}))

/** Blanks still to buy, across every job that has not reached the press. */
app.get('/api/purchasing/to-order', wrap((req, res) => res.json({
  ...blanksToOrder({ jobLines, settings: getSettings() }), can_manage: hasRole(req, 'manager'),
})))
/** One supplier order covering several jobs. Records it; nothing is ever ordered from here. */
app.post('/api/purchasing/to-order', requireRole('manager'), wrap((req, res) => {
  let done
  try {
    done = recordOrderForJobs({ body: req.body, jobLines, settings: getSettings(), actor: req.member?.name || 'Manager',
      findJob: (id) => get('SELECT * FROM jobs WHERE id = ?', id) })
  } catch (e) { if (e.expose && e.status < 500) return res.status(e.status).json({ error: e.message, code: e.code }); throw e }
  for (const { job, already, purchase_order: po } of done) if (!already) {
    logActivity('note', `Blanks ordered: ${po.po_number} confirmed with ${po.manual_confirmation.supplier} — reference ${po.manual_confirmation.reference}`, { job_id: job.id, contact_id: job.contact_id })
  }
  rtBroadcast('production', {})
  res.json({ ok: true, jobs: done.length, recorded: done.filter((d) => !d.already).length })
}))

/** All purchase orders recorded for a job, each with per-cell receiving state. */
app.get('/api/jobs/:id/purchase-orders', wrap((req, res) => {
  const j = get('SELECT * FROM jobs WHERE id = ?', +req.params.id)
  if (!j) return res.status(404).json({ error: 'Job not found' })
  res.json({ purchase_orders: purchaseOrdersForJob(j.id) })
}))

/** One PO with its lines + shortages. */
app.get('/api/purchase-orders/:id', wrap((req, res) => {
  const po = getPurchaseOrder(+req.params.id)
  if (!po) return res.status(404).json({ error: 'Purchase order not found' })
  res.json(po)
}))

// Recent receipt signatures, so the same delivery booked twice is a question rather than a silent
// erasure of the shortage. Pruned on the same cadence as the rate limiter's buckets.
const recentReceipts = new Map()
setInterval(() => { const t = Date.now(); for (const [k, v] of recentReceipts) if (t - v > 300_000) recentReceipts.delete(k) }, 120_000).unref?.()

/**
 * Receive goods against a PO, per size cell. Body: { receipts: [{ line_id, qty }] }. This is the
 * "100 ordered, 97 arrived — 2 S and 1 M short" case that no competitor models per cell.
 */
app.post('/api/purchase-orders/:id/receive', requireRole('manager'), wrap((req, res) => {
  const before = getPurchaseOrder(+req.params.id)
  if (!before) return res.status(404).json({ error: 'Purchase order not found' })
  const receipts = Array.isArray(req.body?.receipts) ? req.body.receipts : []
  /**
   * The same delivery, booked twice, is a shortage the shop can no longer see.
   *
   * receivePurchaseOrder is additive — `qty_received + add` — and the `Math.min(qty_ordered, …)`
   * cap HIDES the overflow by landing exactly on "complete". Measured: 12 ordered, 6 arrived, two
   * identical posts of {receipts:[{line_id, qty:6}]} → qty_received 6 → 12, short 6 → 0, both 200,
   * status 'received'. A double-click turns a six-short delivery into "All blanks received", the
   * shortage disappears from the pick ticket, the packing slip and ROI — the list this route's own
   * docstring names — and poAlreadySent() then blocks re-submitting to chase the missing goods.
   *
   * POST /api/invoices/:id/payments answers exactly this question, and its comment applies here
   * word for word: the dialog's in-flight guard is per-tab, so two people at two desks, one person
   * on a phone and a laptop, or a re-click after a response that never arrived all walk past it.
   * Same shape and the same escape — a question that names what it matched, and `confirm: true`
   * to mean it. In-memory is enough for the same reason the rate limiter's Map is: one process.
   */
  const sig = JSON.stringify(receipts.map((r) => [Number(r?.line_id) || 0, Number(r?.qty) || 0]).sort((a, b) => a[0] - b[0]))
  // The shop, then the PO. Purchase-order ids are per-tenant ROWIDS — every shop's first PO is id
  // 1 — so a key built from the id alone is the same key for every shop on the box, and shop B
  // booking its own delivery was told it was a duplicate of shop A's. Tenant isolation is absolute:
  // one shop's activity must not be visible in another's behaviour, let alone block it.
  const dupeKey = `${curSlug()}:${before.id}:${sig}`
  if (receipts.length && req.body?.confirm !== true) {
    const at = recentReceipts.get(dupeKey)
    if (at && Date.now() - at < 120_000) {
      return res.status(409).json({
        code: 'duplicate_receipt',
        error: `That exact receipt was already recorded on ${before.po_number || `PO #${before.id}`} less than two minutes ago. If a second delivery really did arrive, confirm to record it again — otherwise the shortage stays as it is.`,
      })
    }
  }
  const updated = receivePurchaseOrder(before.id, receipts, { by: req.member?.name })
  if (receipts.length) recentReceipts.set(dupeKey, Date.now())
  const shortLines = updated.lines.filter((l) => l.short > 0)
  logActivity('note', `Received on ${updated.po_number}: ${updated.received}/${updated.ordered} pcs${updated.short > 0 ? ` — ${updated.short} short (${shortLines.map((l) => `${l.short} ${l.size}`).join(', ')})` : ''}`, { job_id: updated.job_id })
  res.json(updated)
}))

/**
 * Short-close a purchase order: the rest is not coming.
 *
 * DELETE /api/jobs/:id has told shops to do exactly this since it was written, and nothing
 * anywhere could. 'closed' is READ by poAlreadySent() and written by nobody, and
 * receivePurchaseOrder() can only reach 'received' on a FULL receipt — so a PO the distributor
 * part-filled (a discontinued colour, the routine case) sat at 'partial', which is in
 * PO_STILL_OUT, and the job could never leave the board. It kept counting toward the board's
 * piece totals and Capacity's committed pieces, and the one escape the product offered was to
 * record blanks as received that never arrived: a number that then feeds the shortage report, the
 * pick ticket, the packing list and the job's blank cost in ROI. A permanently wedged board or a
 * corrupted inventory record, under a refusal naming an action that did not exist.
 *
 * Deliberately not a delete. The money was spent and the shortage is a fact the shop may still
 * need to chase with the distributor, so the order stays, says what happened, and stops being an
 * open commitment.
 */
app.post('/api/purchase-orders/:id/close', requireRole('manager'), wrap((req, res) => {
  const po = getPurchaseOrder(+req.params.id)
  if (!po) return res.status(404).json({ error: 'Purchase order not found', code: 'not_found' })
  if (po.status === 'closed') return res.json({ ok: true, already: true, purchase_order: po })
  if (po.fully_received) return res.status(409).json({ error: `${po.po_number || `PO #${po.id}`} arrived in full — there is nothing outstanding to close.`, code: 'po_fully_received' })
  const reason = String(req.body?.reason || '').slice(0, 200)
  run("UPDATE purchase_orders SET status = 'closed' WHERE id = ?", po.id)
  logActivity('note', `${po.po_number || `PO #${po.id}`} short-closed — ${po.received}/${po.ordered} received, ${po.short} never arrived${reason ? ` — ${reason}` : ''}`, { job_id: po.job_id })
  res.json({ ok: true, purchase_order: getPurchaseOrder(po.id) })
}))

/**
 * Reopen a short-closed purchase order: the balance turned up after all, or Short-close was hit
 * by mistake.
 *
 * 'closed' was the one purchase-order state with no way out. renderReceiving draws buttons on
 * every other state — "Receive blanks" and "Short-close" while it is open, "Correct receipt" once
 * it is fully received — and for 'closed' it printed a line of text and nothing else. Short-close
 * sits nine pixels from Receive on the same card, so the mis-click is the routine one, and the
 * real case is just as routine: a distributor who said the balance was cancelled ships it a week
 * later. The server would have taken that delivery all along — /receive has no status guard and
 * receivePurchaseOrder walks the status back on its own — but the shop had no control that
 * reaches it. The only exit was sqlite3.
 *
 * The status it returns to is the one receivePurchaseOrder computes for the same situation, for
 * the same reason: it must never fall back to 'draft', because 'draft' is not in poAlreadySent()
 * and /po/submit would then wave a second real, chargeable order through.
 */
app.post('/api/purchase-orders/:id/reopen', requireRole('manager'), wrap((req, res) => {
  const po = getPurchaseOrder(+req.params.id)
  if (!po) return res.status(404).json({ error: 'Purchase order not found', code: 'not_found' })
  if (po.status !== 'closed') return res.json({ ok: true, already: true, purchase_order: po })
  const status = po.fully_received ? 'received'
    : po.received > 0 ? 'partial'
    : po.submitted_at ? 'submitted' : 'placed_manually'
  run('UPDATE purchase_orders SET status = ?, updated_at = ? WHERE id = ?', status, now(), po.id)
  logActivity('note', `${po.po_number || `PO #${po.id}`} reopened — ${po.short} still outstanding`, { job_id: po.job_id })
  res.json({ ok: true, purchase_order: getPurchaseOrder(po.id) })
}))

/* ================= RIP / PRINT PACKAGE ================= */

/**
 * Staff production manifest. Appearance approval and a technical release are separate records;
 * a garment-photo proof must never be presented as input ready for a RIP or embroidery machine.
 */
app.get('/api/jobs/:id/print-package', wrap((req, res) => {
  const j = get('SELECT * FROM jobs WHERE id = ?', +req.params.id)
  if (!j) return res.status(404).json({ error: 'Job not found' })
  const current=latestProof({job_id:j.id})
  const approved=j.art_approved_at && current?.status==='approved' ? current : null
  const review = artProduction.getArtProduction(j.id)
  const appearance = approved ? { file: artUrl(approved), version: approved.version, purpose: approved.purpose || 'legacy_proof' } : null
  const sep = parse(j.separation, null)
  if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="print-package-${j.job_number}.json"`)
  res.json({
    job: j.job_number, title: j.title, garment: j.garment,
    // `sizes` is the rolled-up total; `lines` carries each garment with its own grid, so a RIP
    // package for a two-style order no longer describes it as one merged run.
    sizes: parse(j.sizes, {}), lines: jobLines(j), quantities: j.quantities,
    approved_art: appearance, // compatibility alias: this is an appearance proof, not machine input
    appearance_proof: appearance, appearance_approved: !!approved,
    technical_ready: review.technical_ready, release_required: review.required,
    production_files: review.technical_ready ? review.release.production_manifest.map(a => ({ id:a.id, name:a.original_name, sha256:a.sha256, size:a.size, mime:a.mime, file:`/api/jobs/${j.id}/art-assets/${a.id}/download` })) : [],
    release: review.technical_ready ? { id:review.release.id, reviewed_by:review.release.reviewed_by, reviewed_at:review.release.reviewed_at, specs:review.release.specs, notes:review.release.notes } : null,
    blocking_reasons: review.blocking_reasons,
    separation: sep ? { mode: sep.mode, screens: sep.screens, inks: sep.inks, dark: sep.dark } : null,
    ready: review.technical_ready,
    note: !approved ? 'No current approved artwork proof. Obtain customer approval, then review the separate production files.'
      : review.technical_ready ? 'Staff released the selected production files. This manifest records that review; it does not generate or validate machine output.'
        : 'Customer appearance approval is recorded. A current technical production release is still needed; the proof is not a prepared machine file.',
  })
}))

/** Packing slip PDF for a job — what's in the box, no prices. */
/**
 * A/R aging — balance-carrying invoices bucketed by days past due, grouped per customer.
 * The report InkSoft/Deco users say they can't get; here it's an endpoint plus a view.
 */
app.get('/api/reports/ar-aging', wrap((_req, res) => {
  const today = todayIso()
  // `status != 'void'` is load-bearing: without it this report chased invoices the shop had already
  // cancelled, and disagreed with the dashboard about the same money.
  const open = all(`SELECT i.*, c.name AS contact_name, c.company, c.email FROM invoices i
    LEFT JOIN contacts c ON c.id = i.contact_id
    WHERE i.status != 'void' AND (i.amount_due - i.amount_paid) > 0.005 ORDER BY i.due_date IS NULL, i.due_date`)
  // A credit or reversal can leave no positive balance while the invoice still needs review.
  // Keep that work visible without subtracting its credit balance from another customer's A/R.
  const reviewedSettled = all(`SELECT i.*, c.name AS contact_name, c.company FROM invoices i
    LEFT JOIN contacts c ON c.id = i.contact_id
    WHERE i.status != 'void' AND (i.amount_due - i.amount_paid) <= 0.005 AND COALESCE(i.payment_review, '') != '' ORDER BY i.id`)
  const creditTotals = new Map(all(`SELECT invoice_id, SUM(subtotal_cents + tax_cents) AS cents
    FROM invoice_credits WHERE COALESCE(cancelled_at, '') = '' GROUP BY invoice_id`).map(c => [c.invoice_id, c.cents]))
  const invoiceDetails = open.map(i => receivableInvoice(i, creditTotals))
  const review = collectionReview([...invoiceDetails, ...reviewedSettled.map(i => receivableInvoice(i, creditTotals))])
  const daysPast = (i) => {
    const ref = i.due_date || String(i.created_at || '').slice(0, 10)
    return ref ? Math.floor((new Date(`${today}T00:00:00Z`) - new Date(`${ref}T00:00:00Z`)) / 864e5) : 0
  }
  const bucketOf = (d) => (d <= 0 ? 'current' : d <= 30 ? 'd30' : d <= 60 ? 'd60' : d <= 90 ? 'd90' : 'd90p')
  const totals = { current: 0, d30: 0, d60: 0, d90: 0, d90p: 0 }
  const byContact = new Map()
  for (const [index, i] of open.entries()) {
    const detail = invoiceDetails[index], balRaw = detail.balance
    const b = bucketOf(daysPast(i))
    totals[b] = round2(totals[b] + balRaw)
    const key = i.contact_id || 0
    if (!byContact.has(key)) byContact.set(key, { contact_id: i.contact_id, name: i.contact_name || 'Unknown', company: i.company || '', email: i.email || '', current: 0, d30: 0, d60: 0, d90: 0, d90p: 0, total: 0, invoices: [] })
    const row = byContact.get(key)
    row[b] = round2(row[b] + balRaw)
    row.total = round2(row.total + balRaw)
    row.invoices.push({ ...detail, days_past: daysPast(i) })
  }
  const rows = [...byContact.values()].sort((a, b) => b.total - a.total)
  res.json({ as_of: today, totals: { ...totals, due: round2(totals.current + totals.d30 + totals.d60 + totals.d90 + totals.d90p) }, customers: rows, collection_review: review })
}))

/**
 * Customer statement PDF — every open item plus recent settled ones, with an aging strip.
 *
 * OPEN INVOICES ARE NEVER TRUNCATED. A cap here understates what the customer owes on the document
 * you mail them, and makes the statement disagree with the A/R report. Only the settled "recent
 * activity" rows are limited, and they can't change the balance.
 */
app.get('/api/contacts/:id/statement.pdf', wrap((req, res) => {
  const c = get('SELECT * FROM contacts WHERE id = ?', +req.params.id)
  if (!c) return res.status(404).json({ error: 'Contact not found' })
  // Effective status, so the pill beside a line agrees with the aging bucket the same document
  // puts it in. The stored column printed UNPAID next to a red "1-30 DAYS" column on the very
  // statement the shop mails to the customer it is chasing.
  const today = todayIso()
  const open = all(`SELECT i.*, ${EFFECTIVE_STATUS_SQL} AS status FROM invoices i WHERE i.contact_id = ? AND i.status != 'void' AND (i.amount_due - i.amount_paid) > 0.005
    ORDER BY COALESCE(i.due_date, date(i.created_at)) ASC, i.id ASC`, today, c.id)
  const settled = all(`SELECT i.*, ${EFFECTIVE_STATUS_SQL} AS status FROM invoices i WHERE i.contact_id = ? AND i.status != 'void' AND (i.amount_due - i.amount_paid) <= 0.005
    AND i.created_at >= ?
    ORDER BY COALESCE(i.due_date, date(i.created_at)) DESC, i.id DESC LIMIT 60`, today, c.id, isoDaysFrom(-365))
  const invoices = [...open, ...settled]
  const buf = customerStatement({ contact: c, settings: getSettings(), invoices, asOf: today })
  res.type('application/pdf').setHeader('Content-Disposition', `inline; filename="statement-${(c.company || c.name || 'customer').replace(/[^\w-]+/g, '-').toLowerCase()}.pdf"`)
  res.send(buf)
}))

app.get('/api/jobs/:id/packing-slip.pdf', wrap((req, res) => {
  const j = get('SELECT * FROM jobs WHERE id = ?', +req.params.id)
  if (!j) return res.status(404).send('Not found')
  const contact = get('SELECT * FROM contacts WHERE id = ?', j.contact_id)
  // jobLines(j), the same source of truth the pick ticket, the work ticket and the purchase order
  // read — not the estimate's items. The per-garment split can be edited on the JOB after the
  // estimate has been invoiced (PUT /api/estimates/:id is 409-locked from that moment, so the
  // estimate can never be brought back into agreement), which made the slip permanently stale.
  // Measured on a job whose customer added 20 hoodies and 12 caps after invoicing: pick ticket,
  // purchase order and work ticket all said 418 pieces; the slip in the box said 386, and named
  // per-size counts that were never picked or bought. That slip is the document the customer
  // signs RECEIVED BY against. The estimate is still read, for the one thing only it carries:
  // the per-line `detail` text the customer approved.
  const est = j.estimate_id ? get('SELECT items FROM estimates WHERE id = ?', j.estimate_id) : null
  const detailFor = new Map(parse(est?.items, []).map((i) => [String(i.description || ''), i.detail || '']))
  const items = jobLines(j).map((l) => ({ ...l, detail: l.detail || detailFor.get(String(l.description || '')) || '' }))
  // The customer's PO number lives on the invoice, which is where the shop types it. The slip's
  // PO / REF cell has printed "—" on every packing slip ever produced because it looked for the
  // number on `jobs`, where there is no such column and never was.
  const inv = j.invoice_id ? get('SELECT po_number FROM invoices WHERE id = ?', j.invoice_id)
    : j.estimate_id ? get("SELECT po_number FROM invoices WHERE estimate_id = ? AND status != 'void' ORDER BY id DESC", j.estimate_id)
      : null
  res.type('application/pdf').setHeader('Content-Disposition', `inline; filename="${j.job_number}-packing-slip.pdf"`)
  res.send(packingSlip({ job: { ...j, po_number: inv?.po_number || '' }, contact, settings: getSettings(), items }))
}))

/** Warehouse pick ticket PDF — the size grid as a checkable pick list. */
app.get('/api/jobs/:id/pick-ticket.pdf', wrap((req, res) => {
  const j = get('SELECT * FROM jobs WHERE id = ?', +req.params.id)
  if (!j) return res.status(404).send('Not found')
  res.type('application/pdf').setHeader('Content-Disposition', `inline; filename="${j.job_number}-pick-ticket.pdf"`)
  res.send(pickTicket({ job: j, settings: getSettings(), sizes: parse(j.sizes, {}), lines: jobLines(j) }))
}))

/** Live blank inventory across connected distributors (degrades to empty when none/unverified). */
app.get('/api/suppliers/inventory', wrap(async (req, res) => {
  const style = String(req.query.style || '').trim()
  if (!style) return res.status(400).json({ error: 'Pass a style, e.g. ?style=Gildan 5000' })
  res.json(await liveInventory(style, getSettings(), { timeoutMs: 8000 }))
}))

/**
 * Order-history import (Printavo/YoPrint/InkSoft/Deco CSV export). Preview parses + summarizes;
 * commit writes the FULL history graph per order — estimate + invoice (+ payment) + completed job,
 * all backdated to the order date — so Reorder Radar cadence, lifetime value, AR aging and
 * "same as last time" work from day one of a trial, not after a year of new data.
 *
 * Open quotes in the export stay open (sent estimate, no invoice); unpaid invoices stay unpaid
 * (they land in AR aging, which is where a switching shop wants them). Everything else is history:
 * paid invoice + payment row + a job in 'complete' so the board stays clean (board shows only
 * status='active'). Re-imports are idempotent on the source order number.
 */
/**
 * Fold an order export's per-line rows into one order each, and decide what the order was worth.
 *
 * A `Total` column means one of two different things depending on who wrote the export: the ORDER
 * total, repeated on every line, or THAT LINE's extended total. The fold used to take the largest
 * value it saw, which is right for the first shape and badly wrong for the second — a real
 * three-line order of 1000 + 600 + 300 was recorded as a $1,900 subtotal under a $1,000 total, and
 * a $1,000 invoice was written and marked paid. $900 of the shop's own history simply disappeared,
 * on an import whose whole promise is that leaving a competitor costs you nothing.
 *
 * The file carries the evidence to tell them apart: quantity x unit price, which the exporter
 * computed independently of whichever total it chose to print. Whichever reading lands closer to
 * that is the one it meant. When the file gives no unit price at all there is nothing to weigh, and
 * an identical total on every single line is the signature of a repeated order total, so that case
 * keeps the old behaviour.
 */
function groupImportedOrders(orders) {
  const qtyOf = (l) => (l.sizes && sizeTotal(l.sizes) > 0 ? sizeTotal(l.sizes) : Number(l.quantity) || 0)
  const grouped = []
  const byRef = new Map()
  for (const o of orders || []) {
    const key = o.order_number ? `#${String(o.order_number).toLowerCase()}` : ''
    if (key && byRef.has(key)) { byRef.get(key)._lines.push(o); continue }
    const g = { ...o, _lines: [o] }
    grouped.push(g)
    if (key) byRef.set(key, g)
  }
  for (const g of grouped) {
    const totals = g._lines.map((l) => Number(l.total)).filter((n) => Number.isFinite(n) && n > 0)
    if (!totals.length) { g.total = null; continue }
    if (totals.length === 1) { g.total = round2(totals[0]); continue }
    const sum = round2(totals.reduce((a, b) => a + b, 0))
    const max = Math.max(...totals)
    const hasUnitPrice = g._lines.some((l) => Number(l.unit_price) > 0)
    // With no unit price there is no evidence to weigh, so the tie-break below must not run at all.
    // It used to: `evidence` came out 0, `|sum - 0| <= |max - 0|` reduces to `sum <= max`, and that
    // is false for every multi-line order whose totals differ — so the rule silently degenerated to
    // "always take max" and re-opened, for every exporter that omits unit price, exactly the defect
    // this function exists to close. Plenty of them do omit it. What is left to read is the shape:
    // an identical total on every line is a repeated ORDER total; totals that differ are LINE
    // totals, and line totals are added up.
    if (!hasUnitPrice) { g.total = totals.every((n) => n === totals[0]) ? round2(max) : sum; continue }
    const evidence = round2(g._lines.reduce((a, l) => a + (Number(l.unit_price) || 0) * qtyOf(l), 0))
    g.total = Math.abs(sum - evidence) <= Math.abs(max - evidence) ? sum : round2(max)
  }
  // The order's other money columns fold the same way an unweighted total does: one value repeated
  // on every line is the ORDER's figure; values that differ are per-line and add up.
  const fold = (g, field) => {
    const vals = g._lines.map((l) => l[field]).filter((n) => n != null && Number.isFinite(Number(n))).map(Number)
    if (!vals.length) return null
    return vals.every((n) => n === vals[0]) ? round2(vals[0]) : round2(vals.reduce((a, b) => a + b, 0))
  }
  for (const g of grouped) {
    for (const field of ['subtotal', 'tax', 'amount_paid', 'balance']) g[field] = fold(g, field)
    // Details the first line of an order may not carry but a later one does.
    for (const field of ['title', 'po_number', 'payment_due_date', 'due_date', 'notes', 'status'])
      if (g[field] == null) g[field] = g._lines.find((l) => l[field] != null)?.[field] ?? null
    // An export with Subtotal and Tax and no Total column still states what was billed.
    if (g.total == null && g.subtotal != null && g.subtotal > 0) g.total = round2(g.subtotal + (g.tax || 0))
  }
  return grouped
}

/**
 * What stops an order import before anything is written, and how the file's statuses read.
 *
 *  · A quantity no order has ever had. Uncapped, one row of 99,999,999 tees at $5 wrote a
 *    $499,999,995 PAID invoice and payment into the shop's history, Revenue and lifetime value.
 *    The editor and the API both stop at MAX_PIECES; the importer refuses the file instead.
 *  · A status the importer cannot read as paid, unpaid, a quote or cancelled (lib/csv.mjs
 *    importOrderStatus). It used to call all of those paid — Cancelled, Refunded, Open, Payment Due.
 *
 * (Imported lines are also stamped `size_upcharges: {}`: historical lines were billed at the old
 * system's price, which the file's unit price already carries. Freezing TODAY'S extended-size
 * upcharges onto them added +$2/+$3 per 2XL/3XL that was never charged, so a paid import read as
 * underpaid and an unpaid one as owing more than the customer was ever invoiced.)
 */
function importOrderRefusal(grouped, kindOf, strict) {
  // Nothing that identifies an order was mapped: no customer, no order number, no amount. This is
  // a file whose headings were not recognised, and writing it produced "Imported customer"
  // contacts with $0 paid invoices and finished jobs — with ok:true. Refuse it and say why.
  if (!grouped.some(o => o.customer_name || o.customer_email || o.order_number || (o.total != null && o.total > 0)))
    return { payment_states: {}, refusal: { error: 'None of this file’s columns were recognised as a customer, an order number or a total, so there is nothing to import. Open “Match your columns” and choose which column holds each, then preview again. No orders were imported.', code: 'import_unmapped' } }
  const payment_states = grouped.reduce((counts,o) => { const k=kindOf(o) || 'needs_review'; counts[k]=(counts[k] || 0)+1; return counts },{})
  const oversized = grouped.filter(o => o._lines.some(l => (Number(l.quantity) || 0) > MAX_PIECES || sizeTotal(l.sizes || {}) > MAX_PIECES))
  if (oversized.length) return { payment_states, refusal: { error: `${oversized.length} order(s) have a quantity above ${MAX_PIECES} pieces (${oversized.slice(0, 5).map(o => o.order_number || o.customer_name || 'unnamed').join(', ')}). Check the quantity column. No orders were imported.`, code: 'import_quantity' } }
  const unresolved = grouped.filter(o => !kindOf(o))
  if (!unresolved.length) return { payment_states, refusal: null }
  if (strict) return { payment_states, refusal: {error:`${unresolved.length} order(s) need payment status review. Use paid, unpaid or quote — or map the file’s Amount paid or Balance column, and the amounts decide. Completed jobs do not prove payment, and a partial payment needs its amount. No orders were imported.`,code:'import_status_review'} }
  const seen = [...new Set(unresolved.map(o => String(o.status || '').trim()))].slice(0, 6).map(v => `"${v.slice(0, 40)}"`).join(', ')
  return { payment_states, refusal: { error: `${unresolved.length} order(s) have a status this import cannot read as paid, unpaid, a quote or cancelled: ${seen}. Change those to paid, unpaid or quote and upload again — or map the file’s Amount paid or Balance column, and the amounts decide. A finished job is not proof of payment. No orders were imported.`, code: 'import_status_review' } }
}

app.post('/api/import/orders', uploadMem.single('file'), reTenant, requireRole('manager'), wrap(async (req, res) => {
  const diagnostic = process.env.PSC_IMPORT_DIAGNOSTICS === '1'
  const metrics = { parse_ms: 0, map_ms: 0, prepare_ms: 0, max_order_ms: 0, max_batch_ms: 0, max_commit_ms: 0, max_checkpoint_ms: 0 }
  const preparedAt = performance.now()
  const text = req.file ? req.file.buffer.toString('utf8') : String(req.body?.text || '')
  if (!text.trim()) return res.status(400).json({ error: 'Upload a CSV file or paste the rows.' })
  let rows = parseCsv(text)
  if (!rows.length) return res.status(400).json({ error: 'No rows found — is the first line the column headers?' })
  let numberHeader = null
  try {
    const info = importMapping(rows, 'orders', req.body?.mapping)
    numberHeader = info.mapping.order_number
    if (req.body?.mapping_only === true || req.body?.mapping_only === 'true') return res.json(info)
    rows = applyImportMapping(rows, 'orders', req.body?.mapping)
  } catch (e) { return res.status(400).json({ error: e.message }) }

  metrics.parse_ms = performance.now() - preparedAt
  const mapped = mapOrderRows(rows)
  metrics.map_ms = performance.now() - preparedAt - metrics.parse_ms
  // Preview what the import will WRITE, not what the file contains. Folded per line-item rows are
  // one order, not four, and the value shown has to be the value that lands: a three-line $1,900
  // order previewed as "3 orders — $1,900 of history" and then wrote one $1,000 invoice.
  // Fold ONCE. The commit path used to group the file a second time further down and throw this
  // copy away, which on a 60,000-row export is a second full pass for nothing.
  // A file first imported before 2.0 whose number column was not recognised then was recorded one
  // row at a time under the file's own identity. Read it exactly that way again: whatever already
  // arrived is skipped, whatever an interruption left behind is added, and nothing is owed twice.
  const fileTag = crypto.createHash('sha1').update(text).digest('hex').slice(0, 12)
  if (numberHeader && isLateNumberHeader(numberHeader) && get("SELECT id FROM estimates WHERE source_ref LIKE ? LIMIT 1", `csv:${fileTag}:%`))
    for (const o of mapped.orders) o.order_number = null
  const grouped = groupImportedOrders(mapped.orders)
  const strict = req.body?.status_policy === 'strict'
  // The export's own status decides how much of the graph gets written (importOrderStatus).
  // …together with the money columns beside it (importPaymentState): an amount paid or a balance
  // settles paid / part-paid / unpaid better than any status word. A blank status reads as paid
  // history only in a file with no status column at all.
  const statusColumn = grouped.some(o => String(o.status || '').trim() !== '')
  const stateOf = (o) => importPaymentState(o, { strict, statusColumn })
  const kindOf = (o) => stateOf(o).kind
  const { refusal, payment_states } = importOrderRefusal(grouped, kindOf, strict)

  const preview = req.body?.preview === 'true' || req.body?.preview === true
  if (preview) {
    const summary = summarizeImport({ orders: grouped, warnings: mapped.warnings })
    return res.json({ preview: true, ...summary, blocked:!!refusal, blocked_reason: refusal?.error || null, payment_states, sample: grouped.slice(0, 8), warnings: mapped.warnings.slice(0, 20) })
  }

  if (refusal) return res.status(400).json(refusal)
  let created = 0, contactsMade = 0, skippedDupes = 0, openQuotes = 0, unpaidInvoices = 0, reconciled = 0, skippedCancelled = 0, partlyPaid = 0
  const findContact = (name, email) => {
    let c = email ? get('SELECT * FROM contacts WHERE lower(email) = lower(?)', email) : null
    if (!c && name) c = get('SELECT * FROM contacts WHERE lower(name) = lower(?)', name)
    if (c) return c
    const id = Number(run('INSERT INTO contacts (name, email, tags, created_at, updated_at) VALUES (?,?,?,?,?)',
      name || email || 'Imported customer', email || '', 'imported', now(), now()).lastInsertRowid)
    contactsMade++
    return get('SELECT * FROM contacts WHERE id = ?', id)
  }

  // (`grouped` is folded once, above the preview branch: many exports are one row PER LINE ITEM
  // with the order number repeated, and a 4-line order must not become 4 one-line orders.)
  const stamp = now()
  // Every imported order needs a stable identity, and plenty of real exports have no order-number
  // column at all — customer, date, product, qty, price is a perfectly ordinary shape. Those rows
  // got an EMPTY ref, which skipped the dedupe check entirely, so re-importing the same file wrote
  // everything a second time: 300 rows became 600 estimates, 600 invoices and 600 payments, and
  // every customer's lifetime value doubled ($208,800 recorded where $104,400 was real). Reorder
  // Radar computes cadence from that same order count, so the shop's "due to reorder" list was
  // then driven off a buying pattern that never happened — while the dialog on screen promised
  // re-running an export was safe. One double-click or one refresh was enough, and there is no
  // screen anywhere that lists imported orders, so nothing could be found or undone afterwards.
  //
  // A content hash of the file plus the row's position gives those rows an identity. It is
  // deliberately per-FILE: two different exports that happen to contain the same order both
  // import, exactly as today, because refusing data the shop meant to add is the worse error.
  /**
   * Write the import in batches, handing the event loop back between them.
   *
   * node:sqlite is synchronous, so one tx() around 60,000 orders is 18 SECONDS of unbroken
   * blocking — measured, with /health answering twice in that window and every other shop on the
   * box frozen behind it, on a 4.79MB file that is well inside the app's own 8MB upload cap. A
   * `tx()` callback must stay synchronous (an await inside would let another request interleave
   * mid-transaction), so the yield goes BETWEEN transactions, not inside one.
   *
   * The unit of atomicity that matters is the ORDER — estimate → invoice → payment → job is what
   * must never be half-written — and a batch never splits one. Whole-file atomicity is what we
   * give up, and it was worth less than it looks: a throw on the last row used to roll back all
   * 18 seconds of work, whereas now the batches that landed stay landed and re-uploading the same
   * file finishes the job. That resumption is not a hope — every row's identity is derived from
   * the file's content hash and its position (`csv:<fileTag>:<index>`), or from the export's own
   * order number, so a re-import skips exactly what already arrived. The gate asserts both halves:
   * that the loop keeps breathing, and that a re-import writes nothing new.
   */
  metrics.prepare_ms = performance.now() - preparedAt
  const BATCH = 200
  const writeOne = (o, rowIndex) => {
    // Idempotent on the source system's order number, matched EXACTLY against its own column.
    // (This was a substring LIKE over the notes text, so importing INV-9 after INV-90 silently
    // discarded the whole order as a "duplicate".)
    const ref = o.order_number ? String(o.order_number).slice(0, 120) : `csv:${fileTag}:${rowIndex}`
    if (get('SELECT id FROM estimates WHERE source_ref = ?', ref)) { skippedDupes++; return }
    const state = stateOf(o), kind = state.kind
    // A cancelled, voided or refunded order is not money the shop received, nor money it is owed.
    if (kind === 'cancelled') { skippedCancelled++; return }

    const c = findContact(o.customer_name, o.customer_email)
    const when = o.date ? `${o.date} 12:00:00` : now()
    const items = o._lines.map((ln) => {
      // A line with a quantity and no size columns is a quantity. It used to be written as
      // {M: qty}: 48 caps, or 500 transfers, became "48 M" on the work ticket, the pick list and
      // every size rollup. A plain `qty` is the shape the rest of the app reads for an unsized
      // line (lineQty, profitability's flat-production rule, capacity's "N pcs").
      const hasGrid = ln.sizes && sizeTotal(ln.sizes) > 0
      const qty = hasGrid ? sizeTotal(ln.sizes) : Math.max(0, Number(ln.quantity) || 0)
      return {
        description: ln.garment || ln.title || ln.order_number || 'Imported order',
        ...(hasGrid ? { sizes: ln.sizes } : { qty }),
        unit_price: Number(ln.unit_price) || (ln.total && qty ? Number(ln.total) / qty : 0),
        decoration: ln.decoration || 'Screen Print',
        taxable: true,
        size_upcharges: {}, // billed at the file's price — never today's 2XL+ upcharges (importOrderRefusal)
      }
    })
    const allSizes = rollupSizes(items)
    const pieces = items.reduce((n, it) => n + lineQty(it), 0)
    freezeUpcharges(items).forEach((it, i) => { items[i] = it }) // keeps the stamped {} above
    const t = computeTotals(items, 0, getUpcharges())
    // A document must never hide money between its subtotal and its total — 8e9239e. The file's
    // total is authoritative, because it is what the shop actually billed; the reconstructed
    // lines are what the document PRINTS, and an export's total routinely carries setup, rush,
    // shipping or tax that no line accounts for. Storing one over the other reproduced that exact
    // defect one layer down: Subtotal $1,000.00 / Tax $0.00 / TOTAL $1,180.00, with $180 arriving
    // from nowhere, stored, carried into the invoice's frozen amount_due and posted to the books.
    // Give the difference a line of its own instead, so the money is named rather than missing.
    //
    // Sales tax is not that difference. When the file states it, it is stored AS tax: it used to
    // be folded into a customer-visible "Other charges" line with tax = 0, so Reports counted the
    // tax as pre-tax sales and showed no tax invoiced at all. Only what is left after the stated
    // tax is unexplained. A tax figure that does not fit inside the total is not believed.
    const filed = Number(o.total) > 0 ? round2(Number(o.total)) : null
    const taxIn = Number(o.tax) > 0 ? round2(Number(o.tax)) : 0
    const tax = taxIn > 0 && (filed == null || taxIn < filed) ? taxIn : 0
    const gap = filed == null ? 0 : round2(filed - tax - t.total)
    if (Math.abs(gap) >= 0.01) {
      items.push({ description: gap > 0 ? 'Other charges' : 'Discount', qty: 1, unit_price: gap, taxable: false })
      reconciled++
    }
    const doc = Math.abs(gap) >= 0.01 ? computeTotals(items, 0, getUpcharges()) : t
    const total = round2(doc.total + tax)
    // The rate the stated tax works out to on the taxable lines — what the document prints beside it.
    const taxRate = tax > 0 && t.subtotal > 0 ? Math.min(100, Math.round((tax / t.subtotal) * 1e6) / 1e4) : 0
    // Keyed off the REAL order number: "was csv:1f1c562505d8:0" is not something to show a customer.
    const notes = `Imported${o.order_number ? ` — was ${ref}` : ''}${o.date ? ` (${o.date})` : ''}`.trim()

    const estStatus = kind === 'quote' ? 'sent' : 'approved'
    const estId = Number(run('INSERT INTO estimates (contact_id, estimate_number, status, items, subtotal, tax, total, tax_rate, notes, source_ref, imported_at, sent_at, approved_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      c.id, nextEstimateNumber(), estStatus, JSON.stringify(items), doc.subtotal, tax, total, taxRate,
      notes, ref, stamp, when, kind === 'quote' ? null : when, when).lastInsertRowid)
    created++
    if (kind === 'quote') { openQuotes++; return }

    // What had been collected. A part-paid order — a deposit down, a balance outstanding — used to
    // arrive as wholly unpaid, so the shop's open A/R on day one overstated what it was owed by
    // every dollar its customers had already paid. The amount lands as ONE payment row marked
    // `imported`, exactly like a fully paid order's, and fires nothing: no receipt, no automation,
    // no webhook, no announcement — this is history, not a payment arriving now.
    const paidAmt = kind === 'paid' ? total : kind === 'partial' ? round2(Math.min(total, Math.max(0, Number(state.paid) || 0))) : 0
    const invId = Number(run('INSERT INTO invoices (estimate_id, contact_id, invoice_number, status, amount_due, amount_paid, due_date, paid_at, po_number, imported_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      estId, c.id, nextInvoiceNumber(), kind === 'paid' ? 'paid' : 'unpaid', total,
      paidAmt, o.payment_due_date || o.due_date || o.date || null, kind === 'paid' ? when : null, o.po_number || '', stamp, when).lastInsertRowid)
    if (paidAmt > 0) {
      run('INSERT INTO payments (invoice_id, amount, method, note, created_at) VALUES (?,?,?,?,?)',
        invId, paidAmt, 'imported', notes, when)
    }
    if (kind === 'partial') { syncInvoiceStatus(invId); partlyPaid++ } // derived, like every invoice status
    if (kind !== 'paid') unpaidInvoices++

    // The job row is what Reorder Radar reads cadence from — created_at MUST be the
    // historical order date, or every imported customer looks like they ordered today.
    run(`INSERT INTO jobs (contact_id, estimate_id, invoice_id, job_number, title, status, stage, decoration, sizes, line_sizes, quantities, due_date, notes, imported_at, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      c.id, estId, invId, nextJobNumber(), o.title || o.garment || o.order_number || 'Imported order',
      'complete', 'complete', o.decoration || 'Screen Print', JSON.stringify(allSizes), JSON.stringify(garmentLines(items)),
      sizeSummary(allSizes) || (pieces > 0 ? `${pieces} pcs` : null),
      o.due_date || null, o.notes ? `${notes}\n${o.notes}` : notes, stamp, when, when)
  }
  // A batch that fails must be reported by the importer, not thrown at the generic error handler.
  // That handler is written for single-statement routes and answers "so nothing was saved", which
  // is exactly false here: every batch before this one is committed and durable. See
  // interruptedImportReport in lib/csv.mjs for what the wrong sentence costs a shop.
  let stopped = null
  const importDb = getDb()
  await withImportCheckpoints(importDb, async checkpoint => {
    for (let i = 0; i < grouped.length;) {
      const start = i, started = performance.now()
      const countsBefore = [created, contactsMade, skippedDupes, openQuotes, unpaidInvoices, reconciled, skippedCancelled, partlyPaid]
      let commitAt = started
      try {
        tx(() => {
          // A fixed row count is not a latency budget: slower disks or large orders can make
          // 200 records monopolize the process. Yield after 25 ms at an ORDER boundary.
          do { const orderAt = performance.now(); writeOne(grouped[i], i); i++; metrics.max_order_ms = Math.max(metrics.max_order_ms, performance.now() - orderAt) }
          while (i < grouped.length && i - start < BATCH && performance.now() - started < 25)
          commitAt = performance.now()
        })
        metrics.max_commit_ms = Math.max(metrics.max_commit_ms, performance.now() - commitAt)
        metrics.max_batch_ms = Math.max(metrics.max_batch_ms, performance.now() - started)
      } catch (e) {
        // SQLite rolled back this whole batch; the partial-import report must do the same.
        ;[created, contactsMade, skippedDupes, openQuotes, unpaidInvoices, reconciled, skippedCancelled, partlyPaid] = countsBefore
        stopped = e; break
      }
      // Checkpoint maintenance yields the request thread after committed counts are durable.
      // A pinned-WAL limit stops here without undoing the batch's successful accounting.
      const checkpointAt = performance.now()
      try { await checkpoint() } catch (error) { stopped = error; break }
      metrics.max_checkpoint_ms = Math.max(metrics.max_checkpoint_ms, performance.now() - checkpointAt)
      if (i < grouped.length) await new Promise((r) => setImmediate(r))
    }
  })
  if (diagnostic) console.log('[import-diagnostics]', JSON.stringify({ orders: grouped.length, ...Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,Math.round(v)])) }))
  if (stopped) {
    const report = interruptedImportReport({
      written: created, total: grouped.length, noun: 'order', err: stopped,
      resume: 'Fix that, then upload the SAME file again — rows already imported are recognised and skipped, so it carries on from where it stopped. Do not re-export from your old system: a fresh export is a different file and would import every order a second time.',
    })
    // On the shop's own timeline, because the money is on the books either way and nothing else
    // in the product would name where it came from. Best effort: whatever stopped the import may
    // stop this too, and the report still has to reach the screen.
    try { logActivity('note', `Import stopped after ${created} of ${grouped.length} order(s) — ${String(stopped.message).slice(0, 160)}`, {}) } catch { /* the disk that stopped the import may stop this too */ }
    return res.status(503).json(report)
  }
  // These orders have committed. A secondary timeline failure must not report that import failed.
  try { logActivity('note', `Imported ${created} order(s) with history (${contactsMade} new customers, ${openQuotes} open quotes, ${unpaidInvoices} unpaid invoices${partlyPaid ? ` (${partlyPaid} part-paid)` : ''}${skippedDupes ? `, ${skippedDupes} duplicates skipped` : ''}${skippedCancelled ? `, ${skippedCancelled} cancelled/refunded skipped` : ''}${reconciled ? `, ${reconciled} with charges the lines did not explain` : ''}) from a CSV`, {}) } catch { /* preserve the durable import result */ }
  res.json({ ok: true, imported: created, new_customers: contactsMade, open_quotes: openQuotes, unpaid_invoices: unpaidInvoices, partly_paid: partlyPaid, skipped_duplicates: skippedDupes, skipped_cancelled: skippedCancelled, totals_reconciled: reconciled, warnings: mapped.warnings.slice(0, 20) })
}))

/* ================= PUBLIC REST API v1 =================
 * Authenticated by Authorization: Bearer psc_live_… (see the gate). On every plan — Printavo
 * gates its API behind Premium, InkSoft behind Unlimited + an undisclosed fee, DecoNetwork
 * behind $439/mo Enterprise with no customer or quote objects at all. Ours ships with docs,
 * published rate limits (120/min) and signed webhooks, for every shop, day one. */

// Must floor to an integer: node:sqlite refuses a fractional binding, so `?limit=2.5` would 500
// the endpoint rather than paginate.
// Number('1e400') is Infinity, and binding Infinity as a SQLite LIMIT/OFFSET throws — so
// ?offset=1e400 returned a 500 from a public, documented query parameter. Coerce to a finite
// integer and clamp; a non-finite or absurd value becomes the default rather than a crash.
const v1int = (v, dflt, lo, hi) => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : dflt
}
const v1Limit = (q, cap = 100) => v1int(q.limit, 25, 1, cap)
const v1Offset = (q) => v1int(q.offset, 0, 0, 1_000_000_000)
const v1List = (res, rows, limit) => res.json({ data: rows.slice(0, limit), has_more: rows.length > limit })

const v1Customer = (c) => c && ({ id: c.id, name: c.name, email: c.email || '', phone: c.phone || '', company: c.company || '', billing_address: c.billing_address || '', shipping_address: c.shipping_address || '', tags: c.tags || '', created_at: c.created_at })
const v1Estimate = (e) => e && ({ id: e.id, number: e.estimate_number, customer_id: e.contact_id, status: e.status, items: parse(e.items, []), subtotal: e.subtotal, tax: e.tax, total: e.total, notes: e.notes || '', billing_address: e.billing_address || '', shipping_address: e.shipping_address || '', sent_at: e.sent_at, approved_at: e.approved_at, created_at: e.created_at })
const v1Invoice = (i) => i && ({ id: i.id, number: i.invoice_number, customer_id: i.contact_id, estimate_id: i.estimate_id, status: i.status, amount_due: i.amount_due, amount_paid: i.amount_paid, balance: Math.round(((i.amount_due || 0) - (i.amount_paid || 0)) * 100) / 100, due_date: i.due_date, paid_at: i.paid_at, created_at: i.created_at, payment_review: i.payment_review || '', ...invoiceCreditSummary(i) })
const v1Job = (j) => j && ({ id: j.id, number: j.job_number, customer_id: j.contact_id, estimate_id: j.estimate_id, invoice_id: j.invoice_id, title: j.title, status: j.status, stage: j.stage, decoration: j.decoration || '', sizes: parse(j.sizes, {}), due_date: j.due_date, rush: !!j.rush, created_at: j.created_at })
const v1Payment = (p) => p && ({ id: p.id, invoice_id: p.invoice_id, amount: p.amount, method: p.method, created_at: p.created_at })

/**
 * A text field arriving from an API caller. Objects and lists are REFUSED, never stringified.
 *
 * `String({})` is "[object Object]", and that is not a refusal — it is a silent wrong write, which
 * docs/API.md explicitly promises this API does not do ("Writes reject bad input rather than
 * coercing it"). It reached money. An integration that maps `email` to a nested address object
 * produced "[object object]" as the DEDUPE KEY, so the second, unrelated buyer to send that shape
 * matched the first: Northgate Athletics' $3,450 quote and Riverside Booster Club's $14,000 quote
 * both landed on customer_id 1, and the shop's customer list showed one school. It also produced
 * contacts literally named "[object Object]", mailed out as "Hi [object,".
 */
const v1BadText = (v) => v !== undefined && v !== null && typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean'
const v1TextProblem = (obj, fields, prefix = '') => {
  for (const f of fields) {
    if (v1BadText(obj?.[f])) {
      return { error: `${prefix}${f} must be text, not ${Array.isArray(obj[f]) ? 'a list' : 'an object'}`, code: 'invalid_text' }
    }
  }
  return null
}

/**
 * One address, or none. `a@x.com, b@y.com` is not an email address.
 *
 * The v1 writer and the CSV importer both accepted it while the app's own routes refuse it, and
 * the consequence was a document that lies: the estimate flipped to `sent` and logged "emailed to
 * a@x.com, b@y.com" while the Outbox held "Not a single valid email address". Blank stays blank —
 * plenty of real customers are phone-only.
 */
const V1_EMAIL_RE = /^[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,4}$/
const v1EmailProblem = (raw, field = 'email') => {
  const e = String(raw ?? '').trim()
  if (!e) return null
  if (!V1_EMAIL_RE.test(e)) {
    return { error: `${field} must be a single valid email address — got "${e.slice(0, 80)}"`, code: 'invalid_email' }
  }
  return null
}

app.get('/api/v1/me', wrap((req, res) => {
  const s = getSettings()
  res.json({ shop: s.shop_name || req.tenant?.shop_name || '', plan: req.tenant?.plan_tier || req.tenant?.plan || 'dev', rate_limit: '120/min', docs: '/docs-api.html', ...(req.agentKey?{agent:{id:req.agentKey.id,name:req.agentKey.name,scopes:req.agentKey.scopes,expires_at:req.agentKey.expires_at}}:{}) })
}))

app.get('/api/v1/customers', wrap((req, res) => {
  const limit = v1Limit(req.query); const off = v1Offset(req.query)
  const q = String(req.query.query || '').trim()
  const rows = q
    ? all('SELECT * FROM contacts WHERE name LIKE ? OR email LIKE ? OR company LIKE ? ORDER BY id DESC LIMIT ? OFFSET ?', `%${q}%`, `%${q}%`, `%${q}%`, limit + 1, off)
    : all('SELECT * FROM contacts ORDER BY id DESC LIMIT ? OFFSET ?', limit + 1, off)
  v1List(res, rows.map(v1Customer), limit)
}))
app.get('/api/v1/customers/:id', wrap((req, res) => {
  const c = get('SELECT * FROM contacts WHERE id = ?', Number(req.params.id))
  if (!c) return res.status(404).json({ error: 'not_found' })
  const orders = all('SELECT * FROM jobs WHERE contact_id = ? ORDER BY created_at DESC LIMIT 20', c.id).map(v1Job)
  // Same effective status as the list and the detail endpoint — this embedded copy had the third
  // spelling of the same invoice.
  const invoices = all(`SELECT i.*, ${EFFECTIVE_STATUS_SQL} AS status FROM invoices i WHERE i.contact_id = ? ORDER BY i.created_at DESC LIMIT 20`, todayIso(), c.id).map(v1Invoice)
  res.json({ ...v1Customer(c), recent_jobs: orders, recent_invoices: invoices })
}))
// Store creation and its retry receipt in the same shop transaction. Authorization and
// tenant selection have already run; credential rotation intentionally starts a new namespace.
const v1Create = (operation, create) => wrap((req, res) => {
  const principal = req.agentKey ? `agent:${req.agentKey.id}` : req.apiKeyAuth
    ? `legacy:${crypto.createHash('sha256').update((req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()).digest('hex')}`
    : req.member ? `member:${req.member.id}` : 'local'
  const result = createWithRetry(getDb(), { principal, operation, key: req.headers['idempotency-key'], body: req.body }, afterCommit => create(req, afterCommit))
  for (const fn of result.afterCommit || []) { try { fn() } catch (error) { console.error('API post-commit hook failed:', error.message) } }
  if (req.headers['idempotency-key'] !== undefined && result.status >= 200 && result.status < 300) res.setHeader('Idempotency-Replayed', result.replayed ? 'true' : 'false')
  res.status(result.status).json(result.body)
})

app.post('/api/v1/customers', v1Create('customers', (req, afterCommit) => {
  const b = req.body || {}
  let postal
  try { postal = postalPatch(b) } catch (error) { return createResult(400, { error: error.message, code: error.code }) }
  const bad = v1TextProblem(b, ['name', 'email', 'phone', 'company'])
  if (bad) return createResult(400, bad)
  const name = String(b.name || '').trim()
  if (!name) return createResult(400, { error: 'name is required' })
  const badEmail = v1EmailProblem(b.email)
  if (badEmail) return createResult(400, badEmail)
  const email = String(b.email || '').trim().toLowerCase()
  const dupe = email ? get('SELECT * FROM contacts WHERE lower(email) = ?', email) : null
  if (dupe) return createResult(409, { error: 'A customer with that email already exists', id: dupe.id })
  const id = Number(run('INSERT INTO contacts (name, email, phone, company, tags, billing_address, shipping_address, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
    name.slice(0, 120), email.slice(0, 160), String(b.phone || '').slice(0, 40), String(b.company || '').slice(0, 120), 'api', postal.billing_address, postal.shipping_address, now(), now()).lastInsertRowid)
  const c = get('SELECT * FROM contacts WHERE id = ?', id)
  afterCommit(() => fireAuto('contact.created', { contact: c }))
  return createResult(201, v1Customer(c))
}))

app.get('/api/v1/estimates', wrap((req, res) => {
  const limit = v1Limit(req.query); const off = v1Offset(req.query)
  const st = String(req.query.status || '').trim()
  const rows = st
    ? all('SELECT * FROM estimates WHERE status = ? ORDER BY id DESC LIMIT ? OFFSET ?', st, limit + 1, off)
    : all('SELECT * FROM estimates ORDER BY id DESC LIMIT ? OFFSET ?', limit + 1, off)
  v1List(res, rows.map(v1Estimate), limit)
}))
app.get('/api/v1/estimates/:id', wrap((req, res) => {
  const e = get('SELECT * FROM estimates WHERE id = ?', Number(req.params.id))
  if (!e) return res.status(404).json({ error: 'not_found' })
  res.json(v1Estimate(e))
}))
app.post('/api/v1/estimates', v1Create('estimates', (req, afterCommit) => {
  const b = req.body || {}
  let customerAddresses
  try { postalPatch(b); customerAddresses = postalPatch(b.customer) }
  catch (error) { return createResult(400, { error: error.message, code: error.code }) }
  if(req.agentKey && b.customer && !b.customer_id && !req.agentKey.scopes.includes('customers:write'))return createResult(403, {error:'Use an existing customer_id or grant customers:write to this key.',code:'agent_scope_denied',required_scope:'customers:write'})
  // A customer_id that names nobody used to fall through to the customer{} block and CREATE
  // someone: `{"customer_id": 9999, "customer": {"name":"Ghost"}}` returned 201 with the estimate
  // attached to a brand-new contact 3. The caller asked to bill an existing account and got a
  // duplicate instead — a silent wrong write, which is worse than a refusal. An id that was
  // supplied is authoritative: honour it or say it does not exist.
  let contact = null
  if (b.customer_id !== undefined && b.customer_id !== null && b.customer_id !== '') {
    const cid = Number(b.customer_id)
    if (!Number.isInteger(cid) || cid <= 0) return createResult(400, { error: 'customer_id must be a positive whole number', code: 'invalid_customer_id' })
    contact = get('SELECT * FROM contacts WHERE id = ?', cid)
    if (!contact) return createResult(404, { error: `customer_id ${cid} does not exist`, code: 'customer_not_found' })
  }
  if (!contact && b.customer && typeof b.customer === 'object' && !Array.isArray(b.customer) && b.customer.name) {
    const badC = v1TextProblem(b.customer, ['name', 'email', 'phone', 'company'], 'customer.')
    if (badC) return createResult(400, badC)
    const badCEmail = v1EmailProblem(b.customer.email, 'customer.email')
    if (badCEmail) return createResult(400, badCEmail)
    const email = String(b.customer.email || '').trim().toLowerCase()
    contact = email ? get('SELECT * FROM contacts WHERE lower(email) = ?', email) : null
    if (!contact) {
      const id = Number(run('INSERT INTO contacts (name, email, phone, company, tags, created_at, updated_at, billing_address, shipping_address) VALUES (?,?,?,?,?,?,?,?,?)',
        String(b.customer.name).slice(0, 120), email.slice(0, 160), String(b.customer.phone || '').slice(0, 40), String(b.customer.company || '').slice(0, 120), 'api', now(), now(), customerAddresses.billing_address, customerAddresses.shipping_address).lastInsertRowid)
      contact = get('SELECT * FROM contacts WHERE id = ?', id)
    }
  }
  if (!contact) return createResult(400, { error: 'customer_id or customer{name,…} is required' })
  if (!Array.isArray(b.items) || !b.items.length) return createResult(400, { error: 'items[] is required' })
  // Reject, never coerce. An integration cannot see a silently-defaulted quantity or a dropped
  // line — it just gets a 201 and a wrong dollar figure on a document a customer will sign.
  if (b.items.length > 50) return createResult(400, { error: 'items[] is limited to 50 lines per estimate', code: 'too_many_items' })
  const items = []
  for (const [i, it] of b.items.entries()) {
    const where = `items[${i}]`
    // A null element is what a Zapier or Make line-item mapping emits for a blank row, and it was
    // the one malformed shape that reached `it.sizes` and threw — a 500 where every other bad
    // element ("str", 123, [], true) already answered 400. The docs promise refusals, not crashes.
    if (!it || typeof it !== 'object' || Array.isArray(it)) {
      return createResult(400, { error: `${where} must be an object like {"description":"…","quantity":24,"unit_price":9.5}`, code: 'invalid_item' })
    }
    let sizes
    if (it.sizes != null) {
      if (typeof it.sizes !== 'object' || Array.isArray(it.sizes)) return createResult(400, { error: `${where}.sizes must be an object like {"M":24}` })
      sizes = {}
      for (const [k, v] of Object.entries(it.sizes)) {
        if (!SIZES.includes(k)) return createResult(400, { error: `${where}.sizes has unknown size "${k}" — allowed: ${SIZES.join(', ')}` })
        // The same "reject, never coerce" rule unit_price gets below. Number(true) is 1 and
        // Number([24]) is 24, and both pass Number.isInteger — so {"M":true} booked one piece and
        // {"M":[24]} booked twenty-four, each with a 201 and no way for the caller to see it.
        if (typeof v !== 'number' && !(typeof v === 'string' && v.trim() !== '')) {
          return createResult(400, { error: `${where}.sizes["${k}"] must be a whole number >= 0`, code: 'invalid_quantity' })
        }
        const n = Number(v)
        if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) return createResult(400, { error: `${where}.sizes["${k}"] must be a whole number >= 0`, code: 'invalid_quantity' })
        // Number.isInteger(1e300) is true. Uncapped, that reached the money arithmetic and came
        // back a stored subtotal of 1e302. The app's own screens clamp to MAX_PIECES; the public
        // API refuses instead, because an integration must never see a silently-changed quantity.
        if (n > MAX_PIECES) return createResult(400, { error: `${where}.sizes["${k}"] must be at most ${MAX_PIECES}`, code: 'invalid_quantity' })
        sizes[k] = n
      }
      if (!Object.values(sizes).some((n) => n > 0)) return createResult(400, { error: `${where}.sizes must contain at least one quantity greater than zero` })
    } else {
      // `qty` is the canonical name in public/js/shared/pricing.js; `quantity` is its documented alias.
      // Same rule as unit_price: a real number or a string that says one. Number(true) is 1 and
      // Number([24]) is 24, so `quantity: true` used to book one piece and `quantity: [24]`
      // twenty-four, both with a 201 — while `taxable: 1` one field over was already a 400.
      const rawQ = it.quantity ?? it.qty
      if (typeof rawQ !== 'number' && !(typeof rawQ === 'string' && rawQ.trim() !== '')) {
        return createResult(400, { error: `${where} needs sizes{} or quantity > 0`, code: 'invalid_quantity' })
      }
      const q = Number(rawQ)
      if (!Number.isFinite(q) || q <= 0) return createResult(400, { error: `${where} needs sizes{} or quantity > 0`, code: 'invalid_quantity' })
      // Reject a fraction rather than rounding it. Math.round() was wrong in both directions:
      // 0.4 became 0 pieces and a $0 estimate, and 2.5 billed the caller for 3. Shirts do not
      // come in halves, so a fractional quantity is a caller bug worth reporting, not guessing at.
      if (!Number.isInteger(q)) return createResult(400, { error: `${where}.quantity must be a whole number (got ${q})`, code: 'invalid_quantity' })
      // The operand PRICE_CAP's twin was missing. 1e300 pieces at $10,000,000 overflowed round2
      // and stored a $0 estimate, with a 201.
      if (q > MAX_PIECES) return createResult(400, { error: `${where}.quantity must be at most ${MAX_PIECES}`, code: 'invalid_quantity' })
      sizes = { M: q }
    }
    // Reject, never coerce. An omitted unit_price used to default to 0, so a caller that forgot
    // the field got a 201 and a $0 estimate a customer could approve. That was fixed with a
    // `== null` check, which only catches null and undefined — and the values integrations
    // actually send are neither. An HTML form posts "" for an empty field; a Zapier line-item
    // mapping with nothing bound sends "" or []; a toggle sends false. All three coerced to 0 and
    // shipped a $0 quote, which is the same bug wearing different clothes.
    //
    // So require a real number, or a string that says one. A free line is still expressible —
    // pass unit_price: 0 explicitly, and that is what docs/API.md promises.
    const priceGiven = typeof it.unit_price === 'number' ||
      (typeof it.unit_price === 'string' && it.unit_price.trim() !== '')
    if (!priceGiven) return createResult(400, { error: `${where}.unit_price is required — pass 0 explicitly for a no-charge line`, code: 'unit_price_required' })
    const price = Number(it.unit_price)
    if (!Number.isFinite(price) || price < 0) return createResult(400, { error: `${where}.unit_price must be a number >= 0`, code: 'invalid_unit_price' })
    // Number.isFinite(1e308) is true, but multiplying it by a quantity is not: computeTotals
    // overflowed to Infinity, SQLite stored NULL, and the caller got a 201 for an estimate whose
    // subtotal and total were both null. Refuse a price no shop will ever charge instead.
    const PRICE_CAP = 1e7
    if (price > PRICE_CAP) return createResult(400, { error: `${where}.unit_price must be at most ${PRICE_CAP}`, code: 'invalid_unit_price' })
    // Same "reject, never coerce" rule as unit_price above, and it was broken the same way.
    // `it.taxable !== false` is a strict identity test against the boolean, so EVERY other way an
    // integration expresses no came out taxable: the string "false" (a form post, a spreadsheet
    // column, a Zapier text field), 0, "no", null. A resale or freight line arrived exempt and was
    // taxed anyway, on a document the customer signs — 8.75% of it, silently, with a 201.
    let taxable = true
    if (it.taxable !== undefined && it.taxable !== null) {
      if (typeof it.taxable === 'boolean') taxable = it.taxable
      else if (typeof it.taxable === 'string' && /^(true|false)$/i.test(it.taxable.trim())) taxable = it.taxable.trim().toLowerCase() === 'true'
      else return createResult(400, { error: `${where}.taxable must be true or false`, code: 'invalid_taxable' })
    }
    if (it.decoration_pricing != null) return createResult(400, { error: 'Per-location pricing must be saved through the estimate editor or /api/estimates endpoint.', code: 'location_pricing_requires_estimate_editor' })
    items.push({
      description: String(it.description || 'Item').slice(0, 200),
      sizes,
      unit_price: Number.isFinite(price) ? price : 0,
      decoration: String(it.decoration || '').slice(0, 80),
      taxable,
    })
  }
  const rate = taxRateFor(contact.id)
  freezeUpcharges(items).forEach((it, i) => { items[i] = it })
  const t = computeTotals(items, rate, getUpcharges())
  // Backstop: never store a total the arithmetic could not produce. A NULL subtotal on a document
  // a customer can approve is worse than a refusal.
  if (![t.subtotal, t.tax, t.total].every(Number.isFinite)) {
    return createResult(400, { error: 'those line items do not add up to a representable total', code: 'invalid_total' })
  }
  const addresses = postalPatch(b, postalDefaults(contact))
  const id = Number(run('INSERT INTO estimates (contact_id, estimate_number, status, items, subtotal, tax, total, tax_rate, notes, created_at, billing_address, shipping_address) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    contact.id, nextEstimateNumber(), 'draft', JSON.stringify(items), t.subtotal, t.tax, t.total, rate, String(b.notes || '').slice(0, 2000), now(), addresses.billing_address, addresses.shipping_address).lastInsertRowid)
  logActivity('estimate', `Estimate created via API for ${contact.name}`, { contact_id: contact.id })
  // The ninth estimate writer, and the only one that never did this. A quote written through the
  // API existed as a document and as nothing else: no card on the pipeline board, no contribution
  // to open_value, invisible on the one screen a shop uses to decide who to chase — while an
  // identical quote typed into the app appeared immediately. Worse than merely missing, because
  // the first syncFromEstimate then ran at APPROVAL, which inserts the opportunity and in the same
  // call sets it to 'won': the deal was born already won, having never once been counted as open.
  // win_rate is wonN/(wonN+lostN), so every API-sourced quote that closes lands in both halves
  // having never been open, and every one that goes quiet lands in neither. The forecast reads low
  // and the win rate reads high, structurally, and they are the two numbers a shop plans its year
  // with. The manual workaround makes it worse rather than better: POST /api/opportunities has no
  // estimate_id in its INSERT, so a card added by hand does not bind to the quote and approving it
  // later mints a second one on top.
  syncPipeline(get('SELECT * FROM estimates WHERE id = ?', id), 'created')
  return createResult(201, v1Estimate(get('SELECT * FROM estimates WHERE id = ?', id)))
}))

app.get('/api/v1/invoices', wrap((req, res) => {
  const limit = v1Limit(req.query); const off = v1Offset(req.query)
  const st = String(req.query.status || '').trim()
  // Effective status, same as the app's own list — an integration polling for overdue invoices
  // must not miss the ones that went overdue while nothing wrote to them.
  const today = todayIso()
  const rows = st
    ? all(`SELECT i.*, ${EFFECTIVE_STATUS_SQL} AS status FROM invoices i WHERE ${EFFECTIVE_STATUS_SQL} = ? ORDER BY i.id DESC LIMIT ? OFFSET ?`, today, today, st, limit + 1, off)
    : all(`SELECT i.*, ${EFFECTIVE_STATUS_SQL} AS status FROM invoices i ORDER BY i.id DESC LIMIT ? OFFSET ?`, today, limit + 1, off)
  v1List(res, rows.map(v1Invoice), limit)
}))
app.get('/api/v1/invoices/:id', wrap((req, res) => {
  // The stored `status` column does not know what day it is. The LIST endpoint computes the
  // effective status (EFFECTIVE_STATUS_SQL turns an unpaid invoice past its due date into
  // 'overdue'); the DETAIL endpoint returned the stale column. So one invoice reported 'overdue'
  // from /invoices, came back 'unpaid' from /invoices/:id, and appeared under ?status=overdue
  // while denying it — an integrator reconciling the two saw the API contradict itself.
  const i = get(`SELECT i.*, ${EFFECTIVE_STATUS_SQL} AS status FROM invoices i WHERE i.id = ?`, todayIso(), Number(req.params.id))
  if (!i) return res.status(404).json({ error: 'not_found' })
  res.json({ ...v1Invoice(i), payments: all('SELECT * FROM payments WHERE invoice_id = ? ORDER BY id', i.id).map(v1Payment) })
}))

app.get('/api/v1/jobs', wrap((req, res) => {
  const limit = v1Limit(req.query); const off = v1Offset(req.query)
  const stage = String(req.query.stage || '').trim()
  const rows = stage
    ? all('SELECT * FROM jobs WHERE stage = ? ORDER BY id DESC LIMIT ? OFFSET ?', stage, limit + 1, off)
    : all('SELECT * FROM jobs ORDER BY id DESC LIMIT ? OFFSET ?', limit + 1, off)
  v1List(res, rows.map(v1Job), limit)
}))
app.get('/api/v1/jobs/:id', wrap((req, res) => {
  const j = get('SELECT * FROM jobs WHERE id = ?', Number(req.params.id))
  if (!j) return res.status(404).json({ error: 'not_found' })
  res.json(v1Job(j))
}))
app.post('/api/v1/jobs/:id/stage', wrap((req, res) => {
  const j = get('SELECT * FROM jobs WHERE id = ?', Number(req.params.id))
  if (!j) return res.status(404).json({ error: 'not_found' })
  const stage = String(req.body?.stage || '')
  if (!STAGE_KEYS.includes(stage)) return res.status(400).json({ error: `stage must be one of: ${STAGE_KEYS.join(', ')}` })
  const from = j.stage
  try { guardWorkflowStage(j.id,stage) } catch(e) { return res.status(e.status||409).json({error:e.message}) }
  run("UPDATE jobs SET stage = ?, status = ?, updated_at = ? WHERE id = ?", stage, stage === 'complete' ? 'complete' : 'active', now(), j.id)
  stampShipDate(j, stage)
  orderFollowsJob({ estimate_id: j.estimate_id, stage })
  const fresh = get('SELECT * FROM jobs WHERE id = ?', j.id)
  if (from !== stage) {
    logActivity('stage', `${j.job_number} moved to ${STAGES.find((s) => s.key === stage)?.label || stage} via API`, { contact_id: j.contact_id, job_id: j.id })
    fireAuto('job.stage', { job: fresh, contact: get('SELECT * FROM contacts WHERE id = ?', j.contact_id) })
  }
  rtBroadcast('board', { job_id: j.id, stage, from, actor: 'api' })
  res.json(v1Job(fresh))
}))

app.get('/api/v1/payments', wrap((req, res) => {
  const limit = v1Limit(req.query); const off = v1Offset(req.query)
  // docs/API.md has documented `?invoice_id=` narrowing this list since the endpoint shipped, and
  // the handler ignored it — so an integration reconciling one invoice was silently handed every
  // payment in the shop and had no way to tell that its filter had not been applied.
  const raw = req.query.invoice_id
  if (raw !== undefined) {
    const invoiceId = Number(raw)
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
      return res.status(400).json({ error: 'invoice_id must be a positive whole number', code: 'invalid_invoice_id' })
    }
    return v1List(res, all('SELECT * FROM payments WHERE invoice_id = ? ORDER BY id DESC LIMIT ? OFFSET ?', invoiceId, limit + 1, off).map(v1Payment), limit)
  }
  v1List(res, all('SELECT * FROM payments ORDER BY id DESC LIMIT ? OFFSET ?', limit + 1, off).map(v1Payment), limit)
}))

// Webhook subscription CRUD — same handlers back both the API-key surface and the Developers UI.
const listWebhooks = () => all('SELECT id, url, events, active, created_at FROM webhook_subscriptions ORDER BY id')
const WEBHOOK_EVENTS = ['contact.created', 'estimate.sent', 'estimate.approved', 'invoice.paid', 'job.stage',
  'art.sent', 'art.approved', 'art.rejected', 'opportunity.won', 'opportunity.lost', 'conversation.received']
const MAX_WEBHOOKS = 10

/**
 * Subscribe an endpoint. Validated at SUBSCRIBE time, not just at delivery time — accepting a URL
 * we will always refuse to call (private address, bad scheme) and handing back a signing secret
 * teaches the integrator their setup works when it never will.
 */
async function createWebhook(b) {
  const bad = (msg) => { const e = new Error(msg); e.status = 400; e.expose = true; return e }
  const url = String(b?.url || '').trim()
  try { await assertPublicUrl(url) } catch (e) { throw bad(e.message) }
  // `events: []` is not the same request as omitting `events`. An empty array is truthy in JS, so
  // `[] || '*'` kept the array, String([]) made it '', and `'' || '*'` turned "subscribe to
  // nothing" into "subscribe to everything" — the endpoint that asked for no events received all
  // of them, with a 201 confirming it. Omitted still means all, as documented; explicitly empty is
  // a caller mistake worth naming.
  const rawEvents = b?.events
  let events
  if (rawEvents === undefined || rawEvents === null) events = '*'
  else if (Array.isArray(rawEvents)) {
    const list = rawEvents.map((x) => String(x).trim()).filter(Boolean)
    if (!list.length) throw bad('events must name at least one event, or "*" for all — an empty list subscribes to nothing.')
    events = list.join(',')
  } else {
    events = String(rawEvents).trim()
    if (!events) throw bad('events must name at least one event, or "*" for all — an empty list subscribes to nothing.')
  }
  if (events !== '*') {
    const unknown = events.split(',').map((x) => x.trim()).filter(Boolean).filter((e) => !WEBHOOK_EVENTS.includes(e))
    if (unknown.length) throw bad(`Unknown event(s): ${unknown.join(', ')}. Allowed: ${WEBHOOK_EVENTS.join(', ')} (or * for all).`)
  }
  // One URL, one secret. Nothing refused the same URL twice and the schema has no uniqueness on
  // it, so two 201s minted two DIFFERENT signing secrets — and dispatchSubscriptions fans out to
  // every matching row, so one contact.created produced two byte-identical deliveries signed with
  // two different keys. The integrator has configured one of them, so half of every event they
  // receive fails X-PSC-Signature verification for ever, while the delivery log shows green on
  // both. Subscribing again is the ordinary way someone tries to rotate a secret, and the ordinary
  // result of running a Zapier setup wizard twice.
  //
  // Refused at the door, naming the id that already holds it, so the way out is a Delete the shop
  // can find on the Developers screen. Deliberately NOT a unique index with a de-duping migration:
  // an install that already carries a duplicate must keep both rows visible and deletable rather
  // than have one of them silently removed out from under an integration that may be using it.
  const already = get('SELECT id FROM webhook_subscriptions WHERE url = ?', url.slice(0, 500))
  if (already) {
    throw bad(`That URL is already subscribed (endpoint #${already.id}). Two subscriptions to one URL send every event twice, each signed with a different secret, so half of them fail verification — delete #${already.id} first if you need a new signing secret.`)
  }
  if (get('SELECT COUNT(*) AS n FROM webhook_subscriptions').n >= MAX_WEBHOOKS) {
    throw bad(`A shop can have at most ${MAX_WEBHOOKS} webhook endpoints — delete one first.`)
  }
  // docs/API.md has told integrators to send their own `secret` since this endpoint shipped, and
  // it was overwritten here, unconditionally and silently: 201, a green delivery log, and every
  // signature check on the receiving end failing against the secret they had configured. Honour
  // it — but never quietly accept one too weak to sign with, because the whole point of the
  // header is that a forged delivery cannot be produced without it.
  const given = b?.secret === undefined || b?.secret === null ? '' : String(b.secret).trim()
  if (given && given.length < 24) {
    throw bad('A webhook secret needs at least 24 characters — it is what proves a delivery came from us. Omit it and one will be generated for you.')
  }
  const secret = given || `whsec_${crypto.randomBytes(24).toString('base64url')}`
  const id = Number(run('INSERT INTO webhook_subscriptions (url, events, secret, active) VALUES (?,?,?,1)', url.slice(0, 500), events.slice(0, 500), secret.slice(0, 200)).lastInsertRowid)
  // The secret is returned ONCE, at creation — store it then; we only keep it server-side for signing.
  return { id, url, events, active: 1, secret }
}
// Same authorization as the Developers UI twins. A cookie session reaches /api/v1/* with its real
// role, so without these a staff member could subscribe an endpoint of their choosing to every
// event in the shop (and read back its signing secret) simply by calling the v1 URL instead.
// API-key callers are unaffected: the gate grants them 'manager'.
app.get('/api/v1/webhooks', requireRole('manager'), wrap((_req, res) => res.json({ data: listWebhooks() })))
app.post('/api/v1/webhooks', requireRole('manager'), wrap(async (req, res) => res.status(201).json(await createWebhook(req.body))))
app.delete('/api/v1/webhooks/:id', requireRole('manager'), wrap((req, res) => {
  const r = run('DELETE FROM webhook_subscriptions WHERE id = ?', Number(req.params.id))
  if (!r.changes) return res.status(404).json({ error: 'not_found' })
  res.json({ ok: true })
}))

app.get('/api/v1/pricing',wrap((_req,res)=>{
  const s=getSettings()
  res.json({price_book:resolveBook(s.price_book),matrices:matrices.listMatrices().map(matrices.summary),defaults:{tax_rate:s.tax_rate,garment_cost:s.default_garment_cost,markup:s.default_markup,size_upcharges:getUpcharges()}})
}))
app.get('/api/v1/matrices/:id',wrap((req,res)=>{const m=matrices.getMatrix(Number(req.params.id));if(!m)return res.status(404).json({error:'Matrix not found'});res.json({matrix:m})}))
app.get('/api/v1/matrices/:id/price',wrap((req,res)=>{const m=matrices.getMatrix(Number(req.params.id));if(!m)return res.status(404).json({error:'Matrix not found'});if(req.query.qty!==undefined && (!Number.isFinite(Number(req.query.qty)) || Number(req.query.qty)<0 || Number(req.query.qty)>1000000))return res.status(400).json({error:'Quantity must be a finite number between 0 and 1000000.'});res.json({matrix:{id:m.id,name:m.name,unit:m.unit},...(matrices.lookupPrice(m,req.query) || {price:null})})}))

// Agent production tools use the same revision checks and workflow gates as the web UI.
const agentRoute=fn=>async(req,res,next)=>{try{await fn(req,res)}catch(e){if(e.status)res.status(e.status).json({error:e.message});else next(e)}}
const agentActor=req=>({id:req.member?.id || null,name:req.agentKey?'Agent: '+req.agentKey.name:req.member?.name || 'API operator',manager:hasRole(req,'manager')})
const agentJob=req=>{const j=get('SELECT id FROM jobs WHERE id=?',Number(req.params.id));if(!j)throw Object.assign(new Error('Job not found'),{status:404});return j.id}
app.get('/api/v1/production/team',agentRoute((req,res)=>res.json({data:req.tenant?listMembers(req.tenant.id).filter(m=>m.status==='active').map(m=>({id:m.id,name:m.name})):[]})))
app.get('/api/v1/production/queue',agentRoute((req,res)=>res.json(agentProduction.productionQueue({department:String(req.query.department || ''),mine:req.query.mine==='1',memberId:req.member?.id || null,page:Number(req.query.page)||1,pageSize:50}))))
app.get('/api/v1/jobs/:id/workflow',agentRoute((req,res)=>res.json(agentProduction.workflow(agentJob(req)))))
app.post('/api/v1/jobs/:id/tasks/:taskId/action',agentRoute((req,res)=>{
  if(req.body?.action!=='complete')return res.status(400).json({error:'Choose complete; corrections use the web UI.'})
  const result=agentProduction.transitionTask(agentJob(req),Number(req.params.taskId),req.body,agentActor(req));rtBroadcast('production',{});res.json(result)
}))
app.put('/api/v1/jobs/:id/timing',requireRole('manager'),agentRoute((req,res)=>{const result=agentProduction.saveJobTiming(agentJob(req),req.body,agentActor(req).name);rtBroadcast('production',{});res.json(result)}))
app.put('/api/v1/jobs/:id/tasks/:taskId/assignment',requireRole('manager'),agentRoute((req,res)=>{
  const id=agentJob(req),task=agentProduction.workflow(id).tasks.find(t=>t.id===Number(req.params.taskId))
  if(!task)return res.status(404).json({error:'Task not found'})
  if(!Object.hasOwn(req.body || {},'assigned_id'))return res.status(400).json({error:'Provide assigned_id or null to unassign.'})
  const result=agentProduction.editTask(id,task.id,{...task,revision:req.body.revision,assigned_id:req.body.assigned_id},agentActor(req).name,req.tenant?listMembers(req.tenant.id):[]);rtBroadcast('production',{});res.json(result)
}))

/* ---- Developers (cookie-auth UI side): key management + subscriptions + delivery log ---- */
const managedAgentRoute=fn=>[requireRole('manager'),agentRoute((req,res)=>{if(!AUTH_ENABLED || !req.tenant || !req.member)return res.status(400).json({error:'Agent keys require a signed-in shop account.'});return fn(req,res)})]
app.get('/api/developers/agents',...managedAgentRoute((req,res)=>res.json({keys:agentAccess.list(req.tenant.id),scopes:AGENT_SCOPES})))
app.post('/api/developers/agents',...managedAgentRoute((req,res)=>{const result=agentAccess.create(req.tenant.id,req.member.id,req.body || {});logActivity('note','Agent key created: '+result.key.name,{});res.status(201).json(result)}))
app.delete('/api/developers/agents/:id',...managedAgentRoute((req,res)=>{agentAccess.revoke(req.tenant.id,Number(req.params.id));logActivity('note','Agent key revoked: '+req.params.id,{});res.json({ok:true})}))
app.get('/api/developers/agents/:id/audit',...managedAgentRoute((req,res)=>res.json({requests:agentAccess.audit(req.tenant.id,Number(req.params.id))})))


app.get('/api/developers', requireRole('manager'), wrap((req, res) => {
  const key = req.tenant?.api_key || ''
  res.json({
    api_key_set: !!key,
    api_access: getSettings().api_access || 'full',
    api_key_preview: key ? `${key.slice(0, 13)}…${key.slice(-4)}` : '',
    webhooks: listWebhooks(),
    // Failures first, then the rest of the window. This is the rule GET /api/qbo/queue already
    // sorts by, and the defect the Outbox's `?needs=1` filter closed: the ONE button that releases
    // a permanently latched failure is drawn per row, so a failure that falls off a newest-first
    // cap is a state no screen in the product can reach.
    // Here: "Send again" is drawn only on status='failed', and redeliver is the only way back into
    // the pipeline. An hour's outage burns 40 deliveries to 'failed' with next_attempt_at NULL,
    // which retryDueWebhooks() never looks at again; one afternoon of successful deliveries hides
    // every one of them. When PSC_WEBHOOK_RETENTION_DAYS prunes, the payloads go too.
    deliveries: all(`SELECT d.id, d.event, d.status, d.attempts, d.last_error, d.created_at, s.url
                     FROM webhook_deliveries d JOIN webhook_subscriptions s ON s.id = d.subscription_id
                     ORDER BY (d.status != 'failed'), d.id DESC LIMIT 25`),
    failed_deliveries: get("SELECT COUNT(*) AS c FROM webhook_deliveries WHERE status = 'failed'").c,
    events: ['contact.created', 'estimate.sent', 'estimate.approved', 'invoice.paid', 'job.stage', 'art.sent', 'art.approved', 'art.rejected', 'opportunity.won', 'opportunity.lost', 'conversation.received'],
    docs: '/docs-api.html',
  })
}))
app.post('/api/developers/key/create-readonly', requireRole('manager'), wrap((req,res) => {
  if (!AUTH_ENABLED || !req.tenant) return res.status(400).json({error:'API keys need a signed-in shop.'})
  // Re-read the registry so two tabs cannot rotate a newly created key behind one another.
  if (getTenantById(req.tenant.id)?.api_key) return res.status(409).json({error:'This shop already has an API key. Manage it in Developers.'})
  setSetting('api_access','read')
  const api_key=rotateApiKey(req.tenant.id)
  logActivity('note','Read-only agent API key created',{})
  res.json({api_key})
}))
app.post('/api/developers/key/rotate', requireRole('manager'), wrap((req, res) => {
  if (!AUTH_ENABLED || !req.tenant) return res.status(400).json({ error: 'API keys need a signed-in shop (multi-tenant mode).' })
  const key = rotateApiKey(req.tenant.id)
  logActivity('note', 'API key rotated', {})
  res.json({ api_key: key }) // shown once
}))
app.post('/api/developers/key/revoke', requireRole('manager'), wrap((req, res) => {
  if (!AUTH_ENABLED || !req.tenant) return res.status(400).json({ error: 'API keys need a signed-in shop (multi-tenant mode).' })
  revokeApiKey(req.tenant.id)
  logActivity('note', 'API key revoked', {})
  res.json({ ok: true })
}))
app.post('/api/developers/webhooks', requireRole('manager'), wrap(async (req, res) => res.status(201).json(await createWebhook(req.body))))
app.patch('/api/developers/webhooks/:id', requireRole('manager'), wrap((req, res) => {
  run('UPDATE webhook_subscriptions SET active = ? WHERE id = ?', req.body?.active ? 1 : 0, Number(req.params.id))
  res.json({ ok: true })
}))
app.delete('/api/developers/webhooks/:id', requireRole('manager'), wrap((req, res) => {
  run('DELETE FROM webhook_subscriptions WHERE id = ?', Number(req.params.id))
  res.json({ ok: true })
}))

/**
 * Re-drive one webhook delivery.
 *
 * Three attempts inside about ten minutes is the entire retry budget, so an endpoint that was down
 * over a lunch hour lost every event in that window permanently: the row goes to 'failed' with
 * next_attempt_at NULL and retryDueWebhooks() only ever looks at 'retrying'/'pending' rows under
 * the attempt cap. The Developers log showed those events red, with the HTTP code, and there was
 * nothing on the screen to press — while the QuickBooks queue and the automation sequence queue
 * each already ship exactly this button.
 *
 * Replaying costs almost nothing, because the evidence is still on the row:
 * webhook_deliveries.payload holds the exact JSON body for PSC_WEBHOOK_RETENTION_DAYS. Resetting
 * the counter hands the delivery back to the durable pipeline, which owns it from there —
 * including across a restart, since it reads next_attempt_at off the row.
 */
app.post('/api/developers/deliveries/:id/redeliver', requireRole('manager'), wrap((req, res) => {
  const d = get('SELECT * FROM webhook_deliveries WHERE id = ?', Number(req.params.id))
  if (!d) return res.status(404).json({ error: 'Delivery not found', code: 'not_found' })
  const sub = get('SELECT * FROM webhook_subscriptions WHERE id = ?', d.subscription_id)
  if (!sub) return res.status(404).json({ error: 'That subscription no longer exists.', code: 'not_found' })
  if (!sub.active) return res.status(409).json({ error: 'That webhook is paused — switch it back on first.', code: 'webhook_paused' })
  run("UPDATE webhook_deliveries SET status = 'pending', attempts = 0, last_error = NULL, next_attempt_at = ? WHERE id = ?", now(), d.id)
  let payload
  try { payload = JSON.parse(d.payload) } catch { payload = { event: d.event } }
  attemptWebhookDelivery(curSlug(), { id: d.id, url: sub.url, secret: sub.secret, event: d.event, payload, attempts: 0 })
  res.json({ ok: true })
}))

/* ================= QUICKBOOKS ONLINE ================= */

// The address registered in the shop's Intuit app must be the one the card shows, so both read the
// operator's configured public URL first (a proxy's Host header is not what Intuit redirects to).
const QBO_REDIRECT = (req) => `${publicOrigin(req)}/api/qbo/callback`

/** Start the Intuit OAuth consent flow. Owner-only: this decides which company's books the shop writes to. */
app.get('/api/qbo/connect', requireRole('owner'), wrap((req, res) => {
  const s = getSettings()
  if (!s.qbo_client_id || !s.qbo_client_secret) return res.status(400).json({ code: 'qbo_keys_missing', error: 'Add your Intuit app’s Client ID and Client Secret first — Books → QuickBooks Online.' })
  const state = crypto.randomBytes(12).toString('base64url')
  setSetting('qbo_oauth_state', state)
  res.json({ url: qbo.authorizeUrl({ clientId: s.qbo_client_id, redirectUri: QBO_REDIRECT(req), state }) })
}))

/**
 * Intuit redirects back here with an auth code + realmId.
 *
 * Manager, like the /connect route it finishes. The `state` nonce was the ONLY check here, and
 * GET /api/settings used to hand that nonce to every signed-in account — so a staff member could
 * consent to the shop's own Intuit app against their OWN QuickBooks company and repoint the books.
 * The state is no longer published (lib/db.mjs INTERNAL_KEYS), and this is the second lock: a
 * nonce proves a flow was started, never who is finishing it.
 *
 * This cannot break a connection that worked before. The session cookie is SameSite=Lax, so it
 * rides a top-level redirect from Intuit, and the success path already redirects to /#/settings —
 * a page that needs a session in this browser anyway. Plain text, not requireRole's JSON: this
 * response is read by a human in an address bar.
 */
/**
 * Drop every QuickBooks id this shop has stored.
 *
 * A QuickBooks id is only meaningful inside the company that issued it. contacts.qbo_id,
 * invoices.qbo_id / qbo_sync_token and payments.qbo_id are written by syncInvoiceToQboInner and
 * cleared by NOTHING — not the disconnect route, which clears settings keys and never touches a
 * business table, and not the callback below. So a shop that moves to a new QuickBooks company
 * (a year-end incorporation, a new accountant, the trial file being scrapped) kept the old
 * company's ids: `custId = contact.qbo_id` short-circuits ensureCustomer, and pushInvoice then
 * builds a sparse UPDATE against an Id the new company has never issued. Every push fails, the
 * queue backs off six times and parks 'failed', and the books never receive another invoice —
 * from any screen, for ever, with no column any part of the product could null.
 *
 * Called on a realm CHANGE only. A disconnect and reconnect of the SAME company must keep its
 * mappings, or the next push creates a duplicate of every invoice — which is the exact thing
 * persisting these ids exists to prevent.
 */
function clearQboMappings() {
  run('UPDATE contacts SET qbo_id = NULL WHERE qbo_id IS NOT NULL')
  run('UPDATE invoices SET qbo_id = NULL, qbo_sync_token = NULL WHERE qbo_id IS NOT NULL')
  run("UPDATE payments SET qbo_id = NULL WHERE qbo_id IS NOT NULL AND qbo_id != ''")
}

app.get('/api/qbo/callback', wrap(async (req, res) => {
  if (!hasRole(req, 'owner')) return res.status(403).send('Connecting QuickBooks needs the shop owner. Ask the owner to finish this.')
  const s = getSettings()
  if (!req.query.state || req.query.state !== s.qbo_oauth_state) return res.status(400).send('QuickBooks connection expired — try again.')
  const r = await qbo.exchangeCode({ clientId: s.qbo_client_id, clientSecret: s.qbo_client_secret, code: String(req.query.code || ''), redirectUri: QBO_REDIRECT(req) })
  if (!r.ok) return res.status(400).send(`QuickBooks connection failed: ${esc(r.error || 'unknown')}`)
  // Compare BEFORE applySettingsPatch overwrites the realm we are comparing against.
  const realm = String(req.query.realmId || r.realmId || '')
  /**
   * …and compare against the REMEMBERED realm, not only the live one.
   *
   * The realm-change guard read `s.qbo_realm_id`, which POST /api/settings/disconnect/quickbooks
   * blanks — and Disconnect-then-Connect is exactly the sequence the Books screen invites, in
   * those words ("Removes the saved keys and tokens… anything waiting will queue until you
   * connect again"). So on the next callback the previous realm was '' , falsy, and the branch
   * was skipped whichever company was on the other end.
   *
   * Measured against a per-realm stub: connect A, sync two invoices, Disconnect, connect B —
   * every push then failed for ever with `Object Not Found : Id 101`, and an invoice that had
   * NEVER touched company A failed too, with `Invalid Reference Id: Customers element id 100`,
   * because `contact.qbo_id` short-circuits ensureCustomer. clearQboMappings() is the only thing
   * in the tree that nulls those columns; Requeue, Retry, reconnect and disconnect-reconnect all
   * reproduced it. No column any screen could clear.
   *
   * A same-company reconnect must still keep its mappings — clearing them there would duplicate
   * every invoice in QuickBooks on the next push — so the test stays an exact string equality.
   */
  const prevRealm = s.qbo_realm_id || s.qbo_last_realm_id
  if (realm && prevRealm && realm !== prevRealm) {
    clearQboMappings()
    logActivity('note', 'QuickBooks company changed — the ids from the previous company were cleared so this one can sync from scratch', {})
  }
  applySettingsPatch({ qbo_realm_id: realm, qbo_access_token: r.accessToken, qbo_refresh_token: r.refreshToken })
  // Not through applySettingsPatch: qbo_token_expires is in SETTINGS_NOT_PATCHABLE precisely
  // because no client may claim it — which silently dropped it here too, in the one place that
  // legitimately establishes it. It has been stored as '' since the column existed.
  setSetting('qbo_token_expires', String(r.expiresAt || ''))
  setSetting('qbo_last_realm_id', realm)
  setSetting('qbo_oauth_state', '')
  setSetting('qbo_needs_reconnect', '')
  // Which company is this? Shown on the card so nobody connects the wrong books and finds out at
  // month end. A failure here is not a failed connection — the name is filled in on the next sync.
  const info = await qbo.companyInfo({ realmId: realm, accessToken: r.accessToken, apiBase: qbo.apiBaseFor(s.qbo_environment) })
  setSetting('qbo_company_name', info.ok ? String(info.name || '').slice(0, 120) : '')
  logActivity('note', `QuickBooks Online connected${info.ok && info.name ? ` — ${info.name}` : ''}`, {})
  res.redirect('/#/books?qbo=connected')
}))

/* ================= GOOGLE DRIVE (art storage) ================= */

const GDRIVE_REDIRECT = (req) => `${req.protocol}://${req.get('host')}/api/gdrive/callback`

/** Is Google Drive connected for this shop? (drives the onboarding step + Settings state) */
app.get('/api/gdrive/status', wrap((_req, res) => {
  const s = getSettings()
  // Both signals, so the status card and the upload path can never disagree about whether Drive
  // is on. They did: the card read gdrive_connected and the uploader read the refresh token.
  res.json({ connected: !!(s.gdrive_refresh_token && s.gdrive_connected), configured: !!(s.gdrive_client_id && s.gdrive_client_secret) })
}))

/** Start the Google consent flow. Needs the platform Google app's client id/secret in settings. */
app.get('/api/gdrive/connect', requireRole('manager'), wrap((req, res) => {
  const s = getSettings()
  if (!s.gdrive_client_id || !s.gdrive_client_secret) return res.status(400).json({ error: 'Add your own Google Client ID and secret first (Settings or the onboarding Drive step).' })
  const state = crypto.randomBytes(16).toString('hex')
  setSetting('gdrive_oauth_state', state)
  res.json({ url: gdrive.authorizeUrl({ clientId: s.gdrive_client_id, redirectUri: GDRIVE_REDIRECT(req), state }) })
}))

/**
 * Google redirects back with an auth code; store the refresh token + mark connected.
 *
 * Manager, for the same reason as the QuickBooks callback above, and the consequence here is
 * worse: once gdrive_refresh_token belongs to somebody else, POST /api/jobs/:id/art uploads every
 * subsequent customer proof into their Drive, shares it, and then deletes the local copy.
 */
app.get('/api/gdrive/callback', wrap(async (req, res) => {
  if (!hasRole(req, 'manager')) return res.status(403).send('Connecting Google Drive needs manager access. Ask an owner or manager to finish this.')
  const s = getSettings()
  if (!req.query.state || req.query.state !== s.gdrive_oauth_state) return res.status(400).send('Google Drive connection expired — start again from Settings.')
  const r = await gdrive.exchangeCode({ clientId: s.gdrive_client_id, clientSecret: s.gdrive_client_secret, code: String(req.query.code || ''), redirectUri: GDRIVE_REDIRECT(req) })
  if (!r.ok) return res.status(400).send(`Google Drive connection failed: ${esc(r.error || 'unknown')}`)
  applySettingsPatch({ gdrive_access_token: r.accessToken, gdrive_refresh_token: r.refreshToken })
  setSetting('gdrive_token_expires', String(r.expiresAt || ''))
  setSetting('gdrive_connected', '1')
  setSetting('gdrive_oauth_state', '')
  logActivity('note', 'Google Drive connected — new art will be stored there', {})
  res.redirect('/#/settings?gdrive=connected')
}))

/** Disconnect Drive (future uploads go back to local storage; existing Drive files stay in Drive). */
app.post('/api/gdrive/disconnect', requireRole('manager'), wrap((_req, res) => {
  // setSetting, NOT applySettingsPatch. The patch helper deliberately skips any SECRET_KEYS entry
  // whose new value is empty, so that saving the settings form does not wipe a stored credential
  // the form renders as blank. Both Drive tokens are SECRET_KEYS, so "Disconnect" wrote nothing:
  // it cleared the gdrive_connected flag and left the refresh token in place. The UI said
  // disconnected while the upload path — which gates on the token, not the flag — kept pushing
  // customer artwork into the Drive the shop had just revoked, and kept deleting the local copy.
  // A shop disconnects because someone left the company. That is the worst possible time to be
  // still uploading to their account.
  for (const k of ['gdrive_access_token', 'gdrive_refresh_token', 'gdrive_token_expires', 'gdrive_root_folder']) setSetting(k, '')
  setSetting('gdrive_connected', '')
  res.json({ ok: true })
}))

/** Manual "sync this invoice to QuickBooks" — inert until connected. */
/* ---- QBO sync engine + reconciliation queue ----
 * Every push is a qbo_sync row a human can SEE — status, the actual error, attempts — with
 * auto-retry and a one-click manual retry. The incumbents' syncs fail silently until the
 * bookkeeper finds the hole at reconciliation time; ours keeps receipts. Invoice + its
 * payments sync together (payment can't land without its invoice's QBO id), and QBO entity
 * ids are persisted, so a re-sync UPDATES instead of duplicating. */

const qboConnected = () => { const s = getSettings(); return !!(s.qbo_realm_id && s.qbo_refresh_token) }
/** Has this shop ever set QuickBooks up? Queue for them even while the connection is down. */
const qboConfigured = () => !!getSettings().qbo_realm_id

/**
 * Queue an invoice for QBO push (idempotent while a row is still open).
 *
 * Queues whenever the shop has EVER configured QuickBooks — not only while the token is live.
 * Dropping the row when the connection happens to be down is exactly the silent-gap failure this
 * whole queue exists to prevent: the money moves, nobody is told, and the books quietly diverge.
 * processQboQueue() no-ops while disconnected and drains once the shop reconnects.
 */
function enqueueQbo(invoiceId) {
  if (!qboConfigured() || getSettings().qbo_autosync === 'off') return
  const open = get("SELECT id FROM qbo_sync WHERE entity = 'invoice' AND entity_id = ? AND status IN ('pending','retrying','syncing')", Number(invoiceId))
  if (open) return
  run("INSERT INTO qbo_sync (entity, entity_id, status, next_attempt_at) VALUES ('invoice', ?, 'pending', ?)", Number(invoiceId), now())
}

/**
 * Push one invoice (customer → invoice → unsynced payments) to QBO.
 *
 * Serialized per invoice: the manual button, the retry button and the tick worker can all ask for
 * the same invoice at once, and every duplicate guard here (contacts.qbo_id, invoices.qbo_id,
 * payments.qbo_id) is read before a multi-second network call and written after it — a textbook
 * read-check-write race that would post the same invoice to the books twice.
 */
// This map is process-wide and every shop shares it, so the key MUST carry the tenant. Keyed on
// the invoice id alone, shop B asking for its invoice 5 was handed shop A's in-flight promise for
// a completely different invoice: B's push never happened, and B's row was then marked ok and
// stamped with A's QuickBooks id. Invoice ids start at 1 in every shop's own database, so this
// was not a rare collision — it was the common case whenever two shops synced at the same moment.
const qboInFlight = new Map()
function syncInvoiceToQbo(invoiceId) {
  const id = Number(invoiceId)
  const key = `${curSlug()}#${id}`
  const running = qboInFlight.get(key)
  if (running) return running
  const p = syncInvoiceToQboInner(id).finally(() => qboInFlight.delete(key))
  qboInFlight.set(key, p)
  return p
}

async function syncInvoiceToQboInner(invoiceId) {
  if(get('SELECT 1 FROM invoice_credits WHERE invoice_id=?',Number(invoiceId))) return {ok:false,manual:true,error:'This invoice has a credit on it. Enter the credit memo in QuickBooks by hand, then mark this row done — credits are not pushed automatically.'}
  if(get("SELECT 1 FROM payments WHERE invoice_id=? AND stripe_session LIKE 'reversal:%'",Number(invoiceId))) return {ok:false,manual:true,error:'This invoice has a card refund or void on it. Enter the refund in QuickBooks by hand, then mark this row done — refunds are not pushed automatically.'}
  const s = getSettings()
  if (!s.qbo_realm_id || !s.qbo_refresh_token) return { ok: false, own: true, error: 'QuickBooks is not connected' }
  const apiBase = qbo.apiBaseFor(s.qbo_environment)
  const contactOf = (id) => get('SELECT * FROM contacts WHERE id = ?', id)
  const out = await qbo.withRefresh({
    clientId: s.qbo_client_id, clientSecret: s.qbo_client_secret, refreshToken: s.qbo_refresh_token,
    onRefresh: (nt) => {
      applySettingsPatch({ qbo_access_token: nt.accessToken, qbo_refresh_token: nt.refreshToken })
      setSetting('qbo_token_expires', String(nt.expiresAt || ''))
    },
    // withRefresh REPLAYS this whole callback after a 401 refresh, so it must be idempotent:
    // every piece of state is re-read here rather than captured once outside.
    op: async (accessToken = s.qbo_access_token) => {
      const inv = get('SELECT * FROM invoices WHERE id = ?', Number(invoiceId))
      if (!inv) return { ok: false, error: 'Invoice not found' }
      /* A voided invoice is a cancelled demand and must never be pushed as live A/R. The push below
       * creates or re-sends the invoice with its full lines, so a void (or a card payment arriving
       * on one, which enqueues a sync) put the cancelled amount on the books as money owed.
       *  · never pushed: nothing to tell QuickBooks — done.
       *  · pushed, no money on it: void it there too.
       *  · money recorded on it: that is a refund the shop owes, and QBO cannot hold a payment
       *    against a voided invoice — park it for a human rather than invent a document. */
      if (inv.status === 'void') {
        if (get('SELECT 1 FROM payments WHERE invoice_id = ?', inv.id)) {
          return { ok: false, manual: true, error: `${inv.invoice_number} is voided but has money recorded on it — refund it at the processor and reconcile it in QuickBooks by hand; a voided invoice is never pushed as open A/R.` }
        }
        if (!inv.qbo_id) return { ok: true, qbo_id: '', skipped: 'void' }
        const voided = await qbo.voidInvoice({ realmId: s.qbo_realm_id, accessToken, apiBase, qboId: inv.qbo_id, syncToken: inv.qbo_sync_token ?? '0' })
        if (!voided.ok) return voided
        run('UPDATE invoices SET qbo_sync_token = ? WHERE id = ?', String(voided.syncToken ?? inv.qbo_sync_token ?? ''), inv.id)
        return { ok: true, qbo_id: inv.qbo_id }
      }
      const contact = contactOf(inv.contact_id)
      const est = inv.estimate_id ? get('SELECT items, tax FROM estimates WHERE id = ?', inv.estimate_id) : null
      const items = est ? parse(est.items, []) : []
      const lines = items.map((it) => ({ description: it.description, amount: lineAmount(it, getUpcharges()) }))

      // Tax must not silently vanish. invoices.amount_due is subtotal + tax, but `lines` only
      // carries the subtotal components — pushing them alone books an invoice for less than the
      // payment that follows it, which is precisely the "amounts don't match for reconciliation"
      // complaint that drives shops off the incumbents.
      const lineSum = round2(lines.reduce((t, l) => t + (Number(l.amount) || 0), 0))
      const taxAmount = round2((Number(inv.amount_due) || 0) - lineSum)
      if (Math.abs(taxAmount) > 0.005) {
        // Sales tax is a liability, not income. When the gap IS the quote's tax, the line goes
        // through an item mapped to Sales Tax Payable (lib/quickbooks.mjs ensureTaxItem); pushed
        // as a plain line it posted to income and overstated revenue by the tax. A shop that
        // wants the old plain line sets qbo_tax_mode = 'income_line'. If QuickBooks will not give
        // us the item, the push stops with something a bookkeeper can act on — never a guess.
        const isTax = est && Math.abs(round2(Number(est.tax) || 0) - taxAmount) <= 0.005
        let itemRef = ''
        if (isTax && s.qbo_tax_mode !== 'income_line') {
          itemRef = getSettings().qbo_tax_item_id || ''
          if (!itemRef) {
            const item = await qbo.ensureTaxItem({ realmId: s.qbo_realm_id, accessToken, apiBase })
            if (!item.ok) {
              if (qbo.needsReconnect(item)) return item
              return { ok: false, own: true, error: `QuickBooks would not set up the “${qbo.TAX_ITEM_NAME}” item sales tax is posted through (${String(item.error || 'no reason given').slice(0, 160)}). In QuickBooks, create a Service item with exactly that name mapped to your sales tax liability account, then retry.` }
            }
            itemRef = String(item.id || '')
            if (itemRef) setSetting('qbo_tax_item_id', itemRef)
          }
        }
        lines.push({ description: isTax ? 'Sales tax' : 'Other charges', amount: taxAmount, qty: 1, ...(itemRef ? { itemRef } : {}) })
      }
      const pushSum = round2(lines.reduce((t, l) => t + (Number(l.amount) || 0), 0))
      if (Math.abs(pushSum - (Number(inv.amount_due) || 0)) > 0.005) {
        return { ok: false, own: true, error: `Not sent: the lines add up to ${money(pushSum)} but the invoice is ${money(inv.amount_due)}. Fix the invoice, then retry.` }
      }

      // Customer: reuse the persisted mapping; resolve + persist on first contact.
      let custId = contact?.qbo_id || ''
      if (!custId) {
        const cust = await qbo.ensureCustomer({ realmId: s.qbo_realm_id, accessToken, apiBase, contact })
        if (!cust.ok) return cust
        custId = cust.id
        // Never write a non-id into an id column. ensureCustomer returns { ok: true, id: r.data
        // ?.Customer?.Id }, so a 200 with an unreadable body (a TLS-inspecting proxy, an nginx
        // error page) yields id === undefined and this stored the literal string 'undefined' —
        // which then short-circuits ensureCustomer for that customer on EVERY future invoice.
        if (!custId) return { ok: false, own: true, error: 'QuickBooks accepted the customer but returned no id. Nothing was recorded — retry.' }
        if (contact) run('UPDATE contacts SET qbo_id = ? WHERE id = ?', String(custId), contact.id)
      }
      // Invoice: create, or update in place when we already hold its QBO id + current SyncToken.
      // QBO rotates the token on every write and rejects a stale one (error 5010).
      const pushed = await qbo.pushInvoice({
        realmId: s.qbo_realm_id, accessToken, apiBase, customer: custId, lines,
        // The shop's calendar date, not the UTC stamp: an invoice raised at 6pm in California is
        // not tomorrow's invoice in the books.
        invoice: { ...inv, txn_date: localDateOf(inv.created_at), ...(inv.qbo_id ? { qboId: inv.qbo_id, syncToken: inv.qbo_sync_token ?? '0' } : {}) },
      })
      if (!pushed.ok) return pushed
      run('UPDATE invoices SET qbo_id = ?, qbo_sync_token = ? WHERE id = ?', String(pushed.id), String(pushed.syncToken ?? ''), inv.id)
      // QuickBooks answers with what the document now totals. If it added tax of its own (automatic
      // sales tax on the customer) the two disagree, and the payment that follows would not match.
      if (pushed.totalAmt != null && Math.abs(Number(pushed.totalAmt) - (Number(inv.amount_due) || 0)) > 0.005)
        return { ok: false, own: true, qbo_id: pushed.id, error: `QuickBooks shows ${inv.invoice_number} as ${money(Number(pushed.totalAmt))} but it is ${money(inv.amount_due)} here — QuickBooks is likely adding its own sales tax. Mark the customer or the invoice non-taxable in QuickBooks (the tax is already on the invoice as its own line), then retry.` }
      // Payments: everything recorded here that QBO hasn't seen yet.
      for (const p of all("SELECT * FROM payments WHERE invoice_id = ? AND (qbo_id IS NULL OR qbo_id = '')", inv.id)) {
        const pr = await qbo.pushPayment({ realmId: s.qbo_realm_id, accessToken, apiBase, payment: { ...p, txn_date: localDateOf(p.created_at) }, qboInvoiceId: pushed.id, customerId: custId })
        if (!pr.ok) return qbo.needsReconnect(pr) ? pr : { ok: false, own: true, qbo_id: pushed.id, error: `The invoice is in QuickBooks, but a ${money(p.amount)} payment on it was not accepted. ${qbo.friendlyError(pr, 'the payment')}` }
        run('UPDATE payments SET qbo_id = ? WHERE id = ?', String(pr.id), p.id)
      }
      return { ok: true, qbo_id: pushed.id }
    },
  })
  if (out.ok) {
    setSetting('qbo_last_sync_at', now())
    if (getSettings().qbo_needs_reconnect) setSetting('qbo_needs_reconnect', '')
    return { ok: true, qbo_id: out.qbo_id || out.id }
  }
  // The connection itself is gone (revoked, expired, wrong keys). That is one problem with one
  // fix, not a failure of this invoice — say so once on the card instead of failing every row.
  if (!out.own && !out.manual && qbo.needsReconnect(out)) {
    setSetting('qbo_needs_reconnect', '1')
    return { ok: false, reconnect: true, error: qbo.friendlyError(out), qbo_id: out.qbo_id }
  }
  const invNo = get('SELECT invoice_number FROM invoices WHERE id = ?', Number(invoiceId))?.invoice_number
  return { ok: false, manual: !!out.manual, qbo_id: out.qbo_id,
    error: out.own || out.manual ? String(out.error) : qbo.friendlyError(out, invNo || 'this invoice') }
}

/** Work the reconciliation queue: due rows, oldest first, exponential backoff, 6 tries then parked. */
async function processQboQueue(limit = 5, { force = false } = {}) {
  if (!qboConnected()) return 0
  // A lapsed sign-in fails every row the same way. Wait for the reconnect instead of burning each
  // row's six attempts on it; Sync now (force) is the owner asking to try anyway.
  if (getSettings().qbo_needs_reconnect && !force) return 0
  // Reclaim rows abandoned by a crash/restart mid-push before looking for new work.
  run("UPDATE qbo_sync SET status = 'retrying' WHERE status = 'syncing' AND updated_at < datetime('now', '-15 minutes')")
  const due = all("SELECT * FROM qbo_sync WHERE status IN ('pending','retrying') AND (next_attempt_at IS NULL OR next_attempt_at <= ?) ORDER BY id LIMIT ?", now(), limit)
  let done = 0
  for (const row of due) {
    // Claim the row before awaiting: two overlapping ticks (or a tick and a manual retry) would
    // otherwise both work the same invoice across a multi-second network call.
    const claim = run("UPDATE qbo_sync SET status = 'syncing', updated_at = ? WHERE id = ? AND status IN ('pending','retrying')", now(), row.id)
    if (!claim.changes) continue
    let r
    try { r = await syncInvoiceToQbo(row.entity_id) } catch (e) { r = { ok: false, error: e.message } }
    const attempts = (row.attempts || 0) + 1
    if (r.ok) {
      run("UPDATE qbo_sync SET status = 'ok', qbo_id = ?, error = NULL, attempts = ?, updated_at = ? WHERE id = ?", String(r.qbo_id || ''), attempts, now(), row.id)
      const inv = get('SELECT * FROM invoices WHERE id = ?', row.entity_id)
      if (inv) logActivity('note', `Invoice ${inv.invoice_number} synced to QuickBooks`, { contact_id: inv.contact_id })
      done++
    } else if (r.reconnect) {
      // Not this invoice's fault: back on the queue untouched, and stop — the rest would fail the same way.
      run("UPDATE qbo_sync SET status = 'pending', error = ?, updated_at = ? WHERE id = ?", String(r.error || '').slice(0, 400), now(), row.id)
      break
    } else if (r.manual) {
      // Something only a person can enter (a credit memo, a refund). Retrying cannot fix it, so it
      // is parked at once with the reason, and everything behind it keeps moving.
      run("UPDATE qbo_sync SET status = 'manual', error = ?, attempts = ?, next_attempt_at = NULL, updated_at = ? WHERE id = ?", String(r.error || '').slice(0, 400), attempts, now(), row.id)
    } else {
      const backoffMin = Math.min(5 * 2 ** attempts, 240)
      const next = new Date(Date.now() + backoffMin * 60_000).toISOString().slice(0, 19).replace('T', ' ')
      run('UPDATE qbo_sync SET status = ?, error = ?, attempts = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?',
        attempts >= 6 ? 'failed' : 'retrying', String(r.error || 'unknown').slice(0, 400), attempts, attempts >= 6 ? null : next, now(), row.id)
    }
  }
  return done
}

/** Manual "sync this invoice now" — records the attempt in the queue either way. */
app.post('/api/invoices/:id/qbo-sync', requireRole('manager'), wrap(async (req, res) => {
  if (!qboConnected()) return res.status(400).json({ code: 'qbo_not_connected', error: 'QuickBooks Online is not connected — connect it under Books → QuickBooks Online. The “Export to QuickBooks” button on the Profitability screen produces an IIF file that imports today.' })
  const inv = get('SELECT * FROM invoices WHERE id = ?', +req.params.id)
  if (!inv) return res.status(404).json({ error: 'Invoice not found' })
  const r = await syncInvoiceToQbo(inv.id)
  const open = get("SELECT id FROM qbo_sync WHERE entity = 'invoice' AND entity_id = ? AND status IN ('pending','retrying','failed','manual')", inv.id)
  if (r.ok) {
    if (open) run("UPDATE qbo_sync SET status = 'ok', qbo_id = ?, error = NULL, updated_at = ? WHERE id = ?", String(r.qbo_id || ''), now(), open.id)
    else run("INSERT INTO qbo_sync (entity, entity_id, status, qbo_id, attempts) VALUES ('invoice', ?, 'ok', ?, 1)", inv.id, String(r.qbo_id || ''))
    logActivity('note', `Invoice ${inv.invoice_number} synced to QuickBooks`, { contact_id: inv.contact_id })
    return res.json({ ok: true, qbo_id: r.qbo_id })
  }
  const failAs = r.manual ? 'manual' : r.reconnect ? 'pending' : 'retrying'
  if (open) run("UPDATE qbo_sync SET status = ?, error = ?, updated_at = ? WHERE id = ?", failAs, String(r.error).slice(0, 400), now(), open.id)
  else run("INSERT INTO qbo_sync (entity, entity_id, status, error, attempts, next_attempt_at) VALUES ('invoice', ?, ?, ?, 1, ?)", inv.id, failAs, String(r.error).slice(0, 400), now())
  res.status(502).json({ error: r.error || 'QuickBooks sync failed' })
}))

/** The reconciliation queue, for the UI: what's synced, what's failing, and why. */
app.get('/api/qbo/queue', requireRole('manager'), wrap((_req, res) => {
  const rows = all(`SELECT q.*, i.invoice_number, i.amount_due, i.status AS invoice_status, c.name AS contact_name
    FROM qbo_sync q LEFT JOIN invoices i ON i.id = q.entity_id LEFT JOIN contacts c ON c.id = i.contact_id
    ORDER BY CASE q.status WHEN 'failed' THEN 0 WHEN 'manual' THEN 0 WHEN 'retrying' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END, q.updated_at DESC LIMIT 200`)
  res.json({
    connected: qboConnected(),
    autosync: getSettings().qbo_autosync !== 'off',
    counts: {
      ok: get("SELECT COUNT(*) AS n FROM qbo_sync WHERE status = 'ok'").n,
      open: get("SELECT COUNT(*) AS n FROM qbo_sync WHERE status IN ('pending','retrying','syncing')").n,
      failed: get("SELECT COUNT(*) AS n FROM qbo_sync WHERE status = 'failed'").n,
      manual: get("SELECT COUNT(*) AS n FROM qbo_sync WHERE status = 'manual'").n,
    },
    rows,
  })
}))
app.post('/api/qbo/queue/:id/retry', requireRole('manager'), wrap(async (req, res) => {
  const row = get('SELECT * FROM qbo_sync WHERE id = ?', +req.params.id)
  if (!row) return res.status(404).json({ error: 'Not found' })
  const r = await syncInvoiceToQbo(row.entity_id)
  if (r.ok) run("UPDATE qbo_sync SET status = 'ok', qbo_id = ?, error = NULL, attempts = attempts + 1, updated_at = ? WHERE id = ?", String(r.qbo_id || ''), now(), row.id)
  else run("UPDATE qbo_sync SET status = ?, error = ?, attempts = attempts + 1, updated_at = ?, next_attempt_at = ? WHERE id = ?", r.manual ? 'manual' : r.reconnect ? 'pending' : 'retrying', String(r.error).slice(0, 400), now(), new Date(Date.now() + 600_000).toISOString().slice(0, 19).replace('T', ' '), row.id)
  res.status(r.ok ? 200 : 502).json(r.ok ? { ok: true, qbo_id: r.qbo_id } : { error: r.error })
}))
app.post('/api/qbo/queue/:id/dismiss', requireRole('manager'), wrap((req, res) => {
  const row = get('SELECT * FROM qbo_sync WHERE id = ?', +req.params.id)
  if (!row) return res.status(404).json({ error: 'That queue row is no longer there.', code: 'not_found' })
  run("UPDATE qbo_sync SET status = 'dismissed', updated_at = ? WHERE id = ?", now(), row.id)
  res.json({ ok: true })
}))

/**
 * Un-dismiss — the way back onto the queue.
 *
 * Dismiss exists so a bookkeeper who has re-keyed an invoice into QuickBooks by hand can clear the
 * red row. It was written as a TERMINAL state: books.js draws no buttons at all on a dismissed row,
 * processQboQueue only ever claims 'pending'/'retrying', and the only two enqueueQbo call sites
 * both need ANOTHER payment on an invoice that is already paid in full. So one mis-click on a
 * ghost-styled button with no confirmation left collected money permanently marked as dealt-with by
 * the queue whose whole job is to prove the books were told — $2,850.00 of a real cheque, with the
 * only exit an UPDATE typed into sqlite3.
 *
 * Nothing here changes what is sent to or inferred from QuickBooks: it puts a row of our own table
 * back into the state the sweep already knows how to process.
 */
app.post('/api/qbo/queue/:id/requeue', requireRole('manager'), wrap((req, res) => {
  const row = get('SELECT * FROM qbo_sync WHERE id = ?', +req.params.id)
  if (!row) return res.status(404).json({ error: 'That queue row is no longer there.', code: 'not_found' })
  run("UPDATE qbo_sync SET status = 'pending', error = NULL, attempts = 0, next_attempt_at = ?, updated_at = ? WHERE id = ?",
    now(), now(), row.id)
  logActivity('note', `QuickBooks sync re-queued for #${row.entity_id}`, {})
  res.json({ ok: true })
}))

/* ================= EXPORT ================= */

/**
 * Your data, on demand, complete — including line items and size grids.
 *
 * Every incumbent in this category treats the invoice archive as the moat: exports that
 * drop line items, customers who stay only because leaving means losing their history.
 * This exists so switching away from us is never the reason to stay.
 */
// A plain negative number. NOT a formula, and the exception that makes the guard below usable:
// a leading apostrophe forces Excel and Sheets to treat the cell as TEXT, so every credit,
// discount, refund and negative adjustment was silently skipped by the bookkeeper's SUM. On a
// $300.00 document whose lines are 400.00 and -100.00, the column added up to $400.00 — always
// overstating, never flagged, in the file a shop hands to its accountant.
const CSV_NUMBER = /^-\d+(\.\d+)?([eE][-+]?\d+)?$/
const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v)
  // Neutralize CSV/spreadsheet formula injection: a cell starting with = + - @ (or tab/CR) is
  // treated as a formula by Excel/Sheets. Attacker-controlled fields (contact names from public
  // lead/gang-sheet forms) reach these exports, so prefix a quote to force it to a literal string.
  // `-7.75` is the one shape that is unambiguously a number rather than a formula, and it is the
  // shape money actually takes here — round2 writes plain decimals. Everything else that starts
  // with a formula character, including `-2+3+cmd|…`, still gets quoted.
  if (/^[=+\-@\t\r]/.test(s) && !CSV_NUMBER.test(s)) s = `'${s}`
  // \r is quoted for the same reason \n is: Excel and Google Sheets both treat a LONE carriage
  // return as a record terminator, so an unquoted one ends the row mid-field and every remaining
  // column starts a new row shifted left. The injection guard one line up already lists \r as
  // dangerous; it just did not also quote it. Free text reaches these exports unfiltered (str()
  // passes control characters through), and a CR with its LF stripped is an ordinary paste.
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
/**
 * Each export is a CURSOR, not an array.
 *
 * These were `all(...)`, and the route then handed the whole array to a toCsv() that built the
 * entire file as one more string on top of it. Measured on a shop with five years of history:
 * payments.csv blocked the event loop for 891 ms and took RSS from 79 MB to 398 MB to produce a
 * 13 MB file — on the 512 MB box INSTALL.md documents, with every other shop on that box sharing
 * it, and node:sqlite is synchronous so the blocking is fleet-wide. The whole-shop JSON export
 * next door was converted to a cursor for exactly this reason in v1.7.0; this half was left
 * behind, and it is the half a shop reaches for first.
 *
 * line_items also did a contact lookup per estimate — an N+1 — which the JOIN removes.
 */
const EXPORTS = {
  contacts: () => iterate('SELECT * FROM contacts ORDER BY id'),
  estimates: () => iterate('SELECT * FROM estimates ORDER BY id'),
  invoices: () => iterate('SELECT * FROM invoices ORDER BY id'),
  payments: () => iterate('SELECT * FROM payments ORDER BY id'),
  jobs: () => iterate('SELECT * FROM jobs ORDER BY id'),
  shipments: () => iterate('SELECT * FROM shipping_records ORDER BY id'),
  shipment_events: () => iterate('SELECT * FROM shipping_events ORDER BY id'),
  activities: () => iterate('SELECT * FROM activities ORDER BY id'),
  art_versions: () => iterate('SELECT * FROM art_versions ORDER BY id'),
  // The one everyone else drops: every line of every document, flattened, with sizes.
  line_items: function* () {
    // Hoisted, because getUpcharges() is a full `SELECT key, value FROM settings` plus an object
    // build plus a JSON.parse, and it was called TWICE PER LINE. On a three-year shop that is
    // 60,020 settings scans in one request — 3.0s of wall clock, and because SQLite here is
    // synchronous it is 3.0s of blocked event loop for every OTHER shop on the box too. The rates
    // cannot change mid-export: this generator holds no await between rows.
    const up = getUpcharges()
    for (const e of iterate('SELECT e.*, c.name AS customer, c.company FROM estimates e LEFT JOIN contacts c ON c.id = e.contact_id ORDER BY e.id')) {
      for (const [i, it] of parse(e.items, []).entries()) {
        yield {
          estimate_number: e.estimate_number, status: e.status, created_at: e.created_at,
          customer: e.customer || '', company: e.company || '',
          line: i + 1, description: it.description || '', detail: it.detail || '',
          decoration: it.decoration || '', size_breakdown: sizeSummary(it.sizes) || '',
          qty: lineQty(it), unit_price: it.unit_price ?? 0,
          taxable: it.taxable === false ? 'no' : 'yes',
          // lineAmount, not qty x unit_price. Extended sizes carry a per-piece upcharge — 2XL +$2,
          // 3XL +$3 out of the box — and the document's stored subtotal has always included it.
          // The export did not, so the lines under a $2,325 estimate summed to $2,150 and the
          // difference was nowhere on the file: the one number a bookkeeper reconciles against.
          // The upcharge gets its own column so the two figures can be told apart.
          size_upcharge: lineUpcharge(it, up),
          amount: lineAmount(it, up),
        }
      }
    }
  },
}

app.get('/api/export/:table.csv', requireRole('manager'), wrap(async (req, res) => {
  // hasOwn, not a bare lookup: EXPORTS.constructor / __proto__ / toString are inherited and would
  // otherwise be "found" and called, 500ing on junk instead of returning a clean 404.
  const fn = Object.hasOwn(EXPORTS, req.params.table) ? EXPORTS[req.params.table] : null
  if (!fn) return res.status(404).json({ error: `Nothing to export called "${req.params.table}"` })
  // Validate before attachment headers; malformed filters must never download a partial CSV.
  let filter = null
  if (req.params.table === 'contacts' && ['q','tag','tag_mode','exclude_tag'].some(key => Object.hasOwn(req.query,key))) {
    try { filter = contactSearchFilter(req.query) } catch (e) { return res.status(400).json({error:e.message}) }
  }
  const rows = filter ? iterate(`SELECT c.* FROM contacts c WHERE ${filter.sql} ORDER BY c.name, c.id`, ...filter.params) : fn()
  res.setHeader('Cache-Control', 'private, no-store')
  res.type('text/csv').setHeader('Content-Disposition', `attachment; filename="printshopcrm-${req.params.table}.csv"`)
  // Same backpressure contract as the JSON export: yield to the event loop when the socket is
  // full, so the copy does not simply move from the heap into the socket's user-space queue.
  const write = async (chunk) => { if (!res.write(chunk)) await drainOnce(res) }
  // Every row of a `SELECT *` has the same keys, and line_items yields a fixed shape, so the
  // first row's keys are the header — the old code took the union of all of them, which is the
  // same answer and required holding all of them. An empty table sends an empty body, as before.
  let cols = null
  try {
    for (const row of rows) {
      if (!cols) { cols = Object.keys(row); await write(cols.join(',')) }
      await write(`\n${cols.map((c) => csvCell(row[c])).join(',')}`)
    }
  } catch (e) {
    // The attachment header went out with the first row, so this cannot become a 500 — the
    // browser is already saving a file. Say so IN the file: a silently truncated export that
    // looks complete is how a shop discovers three months later that its records stop in May.
    try { res.write(`\n"EXPORT FAILED — this file is incomplete: ${String(e && e.message || e).slice(0, 200).replace(/"/g, "'")}"`) } catch { /* socket already gone */ }
    console.error(`export/${req.params.table}.csv failed after headers:`, e && e.message)
  } finally {
    res.end()
  }
}))

/** Everything, as one JSON file. No support ticket, no fee, no waiting. */
// The whole-shop export STREAMS, one row at a time. It used to load every table into memory and
// then JSON.stringify(out, null, 2) the entire graph — building a second, pretty-printed copy of
// everything at once. On a real shop (one prod tenant has 2,836 contacts; the largest table,
// activities, runs to tens of thousands of rows) that was a ~17 MB string on top of the data, and
// this app runs 14 shops in 40 MB. So the one feature whose entire job is "get all your data out,
// no lock-in" was the one most likely to OOM at the moment a shop actually needed it. Streaming
// bounds memory to a single row, and the AGPL anti-lock-in promise holds at any size.
//
// STREAM_TABLES carry a raw SQL string so they can be iterated; the derived line_items view is
// streamed from the estimates cursor with the contact name JOINed in (the old code did a contact
// lookup per estimate — an N+1). EXPORTS (used by the per-table CSV) stays as-is for small pulls.
const STREAM_TABLES = {
  contacts: 'SELECT * FROM contacts ORDER BY id',
  estimates: 'SELECT * FROM estimates ORDER BY id',
  invoices: 'SELECT * FROM invoices ORDER BY id',
  payments: 'SELECT * FROM payments ORDER BY id',
  jobs: 'SELECT * FROM jobs ORDER BY id',
  activities: 'SELECT * FROM activities ORDER BY id',
  art_versions: 'SELECT * FROM art_versions ORDER BY id',
}
/**
 * Wait for the socket to drain, so a big export costs one row of memory rather than the whole file.
 *
 * res.write() returning false means the kernel buffer is full and Node is now queueing the rest in
 * USER space. The loop below ignored that return value and never yielded, so the event loop never
 * turned and not one byte reached the wire until the last row had been generated: measured at 60k
 * activity rows, the loop ended with 14.8 MB still sitting in socket.writableLength and RSS up
 * from 45 MB to 175 MB. At 400k rows it was 99 MB queued and 440 MB RSS, and then the final flush
 * failed with writev EINVAL — the client got zero bytes and the server log said nothing at all.
 * v1.7.0 moved the copy off the heap and into the socket's write queue; it did not remove it.
 *
 * Rejects rather than hanging if the client goes away, so a cancelled download is not a wedged
 * request holding a SQLite cursor open.
 */
const drainOnce = (res) => new Promise((resolve, reject) => {
  const done = (err) => {
    res.off('drain', ok); res.off('close', gone); res.off('error', fail)
    err ? reject(err) : resolve()
  }
  const ok = () => done()
  const gone = () => done(new Error('the download was cancelled'))
  const fail = (e) => done(e)
  res.once('drain', ok); res.once('close', gone); res.once('error', fail)
})

/**
 * Tables deliberately left out of "export everything", and why. Anything NOT named here is
 * exported — so a table added later is in the export by default rather than quietly missing from
 * it, which is how this drifted to 7 of 26 in the first place.
 */
const EXPORT_SKIP = new Map([
  ['sessions', 'live login sessions — credentials, not shop data'],
  ['password_resets', 'single-use password reset tokens — credentials, not shop data'],
  ['blank_cache', 'cached supplier catalogue — refetched from the supplier, not yours'],
  ['garments', 'cached supplier catalogue — refetched from the supplier, not yours'],
])

/**
 * Credential COLUMNS inside tables that are otherwise the shop's own data.
 *
 * EXPORT_SKIP is a whole-TABLE deny-list and had no way to say this. webhook_subscriptions is
 * shop data — the shop wants its endpoints and event selections back — but `secret` is the live
 * HMAC signing key, and listWebhooks() is careful never to return it. The export was not: an
 * export file gets emailed around and dropped in Drive, which is the reason the settings branch
 * below redacts, and holding one let anyone forge a signed invoice.paid into whatever the shop
 * had wired up. The row still exports, with the secret blanked and flagged, so re-importing tells
 * the shop what it has to re-issue rather than silently handing back a key that will not verify.
 */
const EXPORT_REDACT = new Map([['webhook_subscriptions', ['secret']]])

/** Every table this shop's database actually has, minus credentials and refetchable cache. */
const exportTableNames = () => all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .map((r) => r.name).filter((n) => !EXPORT_SKIP.has(n))

app.get('/api/export/all.json', requireRole('manager'), wrap(async (_req, res) => {
  res.type('application/json').setHeader('Content-Disposition', 'attachment; filename="printshopcrm-export.json"')
  const write = async (chunk) => { if (!res.write(chunk)) await drainOnce(res) }

  const skipped = Object.fromEntries([...EXPORT_SKIP].map(([k, why]) => [k, why]))
  // Named, not silent: a shop reading this file must be able to see that a column was held back,
  // the same way it can see which tables were.
  const redacted = Object.fromEntries([...EXPORT_REDACT].map(([t, cols]) => [t, `${cols.join(', ')} — live credential, re-issue rather than restore`]))
  await write(`{\n  "exported_at": ${JSON.stringify(now())},\n  "shop": ${JSON.stringify(getSettings().shop_name)},\n  "excluded": ${JSON.stringify(skipped)},\n  "redacted": ${JSON.stringify(redacted)},\n  "tables": {\n`)

  // The export used to name seven tables from a hand-kept list while README, docs/API.md and the
  // Settings card all promised "every table" / "the whole database" / "Everything is yours,
  // complete" — and the e2e gate asserted "with every table present" against that same short list,
  // so the gap shipped green every release. The list is derived from the schema now.
  const tableNames = [...exportTableNames(), 'line_items']
  let openArray = false
  let firstTable = true
  try {
    for (const name of tableNames) {
      await write(`${firstTable ? '' : ',\n'}    ${JSON.stringify(name)}: [`)
      firstTable = false
      openArray = true
      let first = true
      const emit = async (row) => { await write(`${first ? '\n' : ',\n'}      ${JSON.stringify(row)}`); first = false }

      if (name === 'line_items') {
        // Flatten every estimate's line items, contact name joined in — no per-row lookup. Same
        // hoist as the CSV generator above: getUpcharges() is a settings scan and it was running
        // twice per line, blocking the shared event loop for 3.1s on a three-year shop.
        const up = getUpcharges()
        for (const e of iterate('SELECT e.*, c.name AS customer, c.company FROM estimates e LEFT JOIN contacts c ON c.id = e.contact_id ORDER BY e.id')) {
          for (const [i, it] of parse(e.items, []).entries()) {
            await emit({
              estimate_number: e.estimate_number, status: e.status, created_at: e.created_at,
              customer: e.customer || '', company: e.company || '',
              line: i + 1, description: it.description || '', detail: it.detail || '',
              decoration: it.decoration || '', size_breakdown: sizeSummary(it.sizes) || '',
              qty: lineQty(it), unit_price: it.unit_price ?? 0,
              taxable: it.taxable === false ? 'no' : 'yes',
              size_upcharge: lineUpcharge(it, up),
              amount: lineAmount(it, up),
            })
          }
        }
      } else if (name === 'settings') {
        // The shop's own configuration is theirs and includes the price book — but the same row
        // holds every integration credential, and an export file gets emailed around and dropped
        // in Drive. Same allowlist the API redaction already uses.
        for (const row of iterate('SELECT key, value FROM settings ORDER BY key')) {
          await emit(SECRET_KEYS.includes(row.key) ? { key: row.key, value: '', redacted: true } : row)
        }
      } else {
        const redact = EXPORT_REDACT.get(name)
        for (const row of iterate(STREAM_TABLES[name] || `SELECT * FROM "${name}"`)) {
          if (redact) { for (const col of redact) if (col in row) row[col] = ''; row.redacted = true }
          await emit(row)
        }
      }
      await write(`${first ? '' : '\n    '}]`)
      openArray = false
    }
    await write('\n  },\n  "complete": true\n}\n')
  } catch (e) {
    // The status line and the attachment header went out with the first row, so this cannot be
    // turned into a 500 — the browser has already started saving a file. It CAN still be told the
    // truth. Previously the terminal handler saw headersSent and returned without res.end(), so
    // the shop was left holding a silently truncated file that looked complete, and the socket
    // hung open until the client gave up (measured: 75s, one leaked socket and SQLite cursor per
    // retry). Close the JSON, say complete:false, and name the failure.
    if (openArray) { try { res.write('\n    ]') } catch { /* socket already gone */ } }
    try {
      res.write(`\n  },\n  "complete": false,\n  "error": ${JSON.stringify(String(e && e.message || e).slice(0, 300))}\n}\n`)
    } catch { /* socket already gone */ }
    console.error('export/all.json failed after headers:', e && e.message)
  } finally {
    res.end()
  }
}))

/**
 * QuickBooks IIF export — invoices as A/R transactions and payments as deposits, ready to
 * import into QuickBooks Desktop. (QBO's two-way API sync is the connected upgrade; this file
 * export works today with no credentials, and is more reliable than Printavo's 2-hour one-way
 * push.) Tab-delimited IIF is QuickBooks' native interchange format.
 */
app.get('/api/export/quickbooks.iif', requireRole('manager'), wrap((req, res) => {
  // ?from=YYYY-MM-DD&to=YYYY-MM-DD (shop calendar) so a bookkeeper can export one period instead
  // of re-importing the shop's whole history every month. History that was itself imported from
  // another system is already in their books; ?imported=1 includes it.
  const isoDay = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '')
  const fromDay = isoDay(req.query.from), toDay = isoDay(req.query.to)
  const inRange = (ts) => { const day = localDateOf(ts); return (!fromDay || day >= fromDay) && (!toDay || day <= toDay) }
  const withImported = String(req.query.imported || '') === '1'
  // Stored timestamps are UTC. Read as server-local they put an evening sale on the next day — and
  // across a month end, in the wrong month of the bookkeeper's ledger. The shop's calendar date.
  const d = (s) => { const [y, m, day] = localDateOf(s).split('-').map(Number); return `${m}/${day}/${y}` }
  const money2 = (n) => (Number(n) || 0).toFixed(2)
  // IIF is tab-delimited and newline-terminated, so a tab or a newline inside ANY field ends the
  // field or the record early and everything after it is read by QuickBooks as new columns or a new
  // transaction. payments.method went in raw and is free text a STAFF account writes; the customer
  // name stripped tabs but not newlines, and a contact name is writable by an unauthenticated
  // stranger holding the shop's public embed key. Either one could splice a complete, correctly
  // delimited TRNS/SPL/ENDTRNS journal entry into the file the owner imports into their books.
  // Every field goes through this — the delimiters are what must not survive, not the characters
  // a real customer's name might legitimately contain.
  const iif = (v, max = 80) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim().slice(0, max)
  const lines = [
    '!TRNS\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO',
    '!SPL\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO',
    '!ENDTRNS',
  ]
  // A voided invoice is not a receivable and must never be posted to Accounts Receivable / Sales
  // Income. These three reports were the only balance queries in the file without the filter the
  // other nine carry, so the dashboard said $0.00 outstanding while Books, the customer's mailed
  // statement and the bookkeeper's IIF all still billed the cancelled invoice.
  for (const i of all(`SELECT i.*, c.name AS cn, e.subtotal AS est_subtotal, e.tax AS est_tax FROM invoices i LEFT JOIN contacts c ON c.id=i.contact_id LEFT JOIN estimates e ON e.id=i.estimate_id WHERE i.status != 'void' ORDER BY i.id`)) {
    if (!inRange(i.created_at) || (i.imported_at && !withImported)) continue
    const name = iif(i.cn || 'Customer')
    const docnum = iif(i.invoice_number, 32)
    lines.push(`TRNS\tINVOICE\t${d(i.created_at)}\tAccounts Receivable\t${name}\t${money2(i.amount_due)}\t${docnum}\tPrintShopCRM`)
    // Sales tax collected is a liability, not income. The whole amount_due used to post to Sales
    // Income, overstating revenue by the tax on every taxed invoice. Tax is split out only when it
    // is KNOWN — the same rule Reports uses: the frozen credit base, or an estimate whose
    // subtotal + tax still equals what the invoice bills.
    const c100 = (n) => Math.round((Number(n) || 0) * 100)
    let taxC = 0
    const frozen = i.credit_base ? parse(i.credit_base, null) : null
    if (frozen) {
      if (frozen.tax_known !== false) taxC = Math.max(0, c100(frozen.tax) - (get('SELECT COALESCE(SUM(tax_cents),0) AS t FROM invoice_credits WHERE invoice_id=? AND cancelled_at IS NULL', i.id)?.t || 0))
    } else if (i.est_subtotal != null && c100(i.est_subtotal) + c100(i.est_tax) === c100(i.amount_due)) taxC = c100(i.est_tax)
    taxC = Math.min(Math.max(0, taxC), Math.max(0, c100(i.amount_due)))
    lines.push(`SPL\tINVOICE\t${d(i.created_at)}\tSales Income\t${name}\t${money2(-(c100(i.amount_due) - taxC) / 100)}\t${docnum}\t`)
    if (taxC > 0) lines.push(`SPL\tINVOICE\t${d(i.created_at)}\tSales Tax Payable\t${name}\t${money2(-taxC / 100)}\t${docnum}\tSales tax`)
    lines.push('ENDTRNS')
  }
  for (const p of all(`SELECT p.*, i.invoice_number, i.imported_at AS inv_imported, c.name AS cn FROM payments p JOIN invoices i ON i.id=p.invoice_id LEFT JOIN contacts c ON c.id=i.contact_id WHERE i.status != 'void' ORDER BY p.id`)) {
    if (!inRange(p.created_at) || (p.inv_imported && !withImported)) continue
    const name = iif(p.cn || 'Customer')
    const docnum = iif(p.invoice_number, 32)
    lines.push(`TRNS\tPAYMENT\t${d(p.created_at)}\tUndeposited Funds\t${name}\t${money2(p.amount)}\t${docnum}\t${iif(p.method, 40)}`)
    lines.push(`SPL\tPAYMENT\t${d(p.created_at)}\tAccounts Receivable\t${name}\t${money2(-p.amount)}\t${docnum}\t`)
    lines.push('ENDTRNS')
  }
  res.type('text/plain').setHeader('Content-Disposition', 'attachment; filename="printshopcrm-quickbooks.iif"')
  res.send(lines.join('\n'))
}))

/* ================= SEARCH ================= */

/** One box that finds anything: customer, job number, estimate/invoice number, or title. */
app.get('/api/search', wrap((req, res) => {
  const raw = String(req.query.q || '').trim()
  if (raw.length < 1) return res.json([])
  const q = `%${raw.toLowerCase()}%`
  const out = []

  for (const c of all(`SELECT id, name, company, email FROM contacts
    WHERE lower(name) LIKE ? OR lower(COALESCE(company,'')) LIKE ? OR lower(COALESCE(email,'')) LIKE ? LIMIT 5`, q, q, q)) {
    out.push({ type: 'customer', icon: '◉', id: c.id, title: c.name, sub: c.company || c.email || '', href: `/contacts/${c.id}` })
  }
  for (const j of all(`SELECT j.id, j.job_number, j.title, j.stage, c.name AS cn FROM jobs j LEFT JOIN contacts c ON c.id=j.contact_id
    WHERE lower(j.job_number) LIKE ? OR lower(j.title) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ? LIMIT 6`, q, q, q)) {
    out.push({ type: 'job', icon: '▦', id: j.id, title: j.title, sub: `${j.job_number} · ${j.cn || ''} · ${String(j.stage).replace('_', ' ')}`, href: `/jobs/${j.id}` })
  }
  for (const e of all(`SELECT e.id, e.estimate_number, e.total, e.status, c.name AS cn FROM estimates e LEFT JOIN contacts c ON c.id=e.contact_id
    WHERE lower(e.estimate_number) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ? LIMIT 5`, q, q)) {
    out.push({ type: 'estimate', icon: '▤', id: e.id, title: e.estimate_number, sub: `${e.cn || ''} · ${money(e.total)} · ${e.status}`, href: `/estimates/${e.id}` })
  }
  for (const i of all(`SELECT i.id, i.invoice_number, i.amount_due, i.status, c.name AS cn FROM invoices i LEFT JOIN contacts c ON c.id=i.contact_id
    WHERE lower(i.invoice_number) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ? LIMIT 5`, q, q)) {
    out.push({ type: 'invoice', icon: '▣', id: i.id, title: i.invoice_number, sub: `${i.cn || ''} · ${money(i.amount_due)} · ${i.status}`, href: `/invoices/${i.id}` })
  }
  for (const o of all(`SELECT o.id, o.title, o.value, o.stage, c.name AS cn FROM opportunities o LEFT JOIN contacts c ON c.id=o.contact_id
    WHERE lower(o.title) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ? LIMIT 4`, q, q)) {
    out.push({ type: 'deal', icon: '◱', id: o.id, title: o.title, sub: `${o.cn || ''} · ${money(o.value)} · ${o.stage}`, href: `/pipeline` })
  }
  res.json(out)
}))

/* ================= ACTIVITY / OUTBOX / SETTINGS ================= */

app.get('/api/activities', wrap((_req, res) => {
  res.json(all(`SELECT a.*, c.name AS contact_name, j.job_number FROM activities a
    LEFT JOIN contacts c ON c.id=a.contact_id LEFT JOIN jobs j ON j.id=a.job_id
    ORDER BY a.created_at DESC, a.id DESC LIMIT 100`))
}))

/**
 * The Outbox, and the messages in it that still need a person.
 *
 * This was a bare `ORDER BY id DESC LIMIT 50` with no filter of any kind, and the only Send
 * button in the product is drawn per row on this screen. So every unsent message past the 50th
 * had no Send control anywhere — not on this screen, not on any other — while the card above the
 * list promises "nothing vanishes… add SMTP and the same calls go out for real". Fifty messages
 * is one busy week for a shop in Manual follow-ups mode, and the ones that fall off the bottom
 * are the OLDEST, which is to say the ones that have been waiting longest.
 *
 * `?needs=1` returns only the rows that need sending — a draft, a failure, or anything queued
 * before mail was wired — so the backlog is always reachable however long it is. The count comes
 * back on every response so the screen can say there is one without asking twice.
 */
app.get('/api/outbox', wrap((req, res) => {
  const NEEDS = `delivered = 0 AND via IN ('draft', 'error', 'logged')`
  const needs_sending = get(`SELECT COUNT(*) AS n FROM email_log WHERE ${NEEDS}`).n
  const rows = String(req.query.needs ?? '') === '1'
    ? all(`SELECT * FROM email_log WHERE ${NEEDS} ORDER BY id DESC LIMIT 500`)
    : all('SELECT * FROM email_log ORDER BY id DESC LIMIT 50')
  res.json({ rows, needs_sending })
}))

/**
 * Send — or re-send — one message from the Outbox. The missing half of it.
 *
 * Two ordinary states put a row here that nothing in the product could ever move on:
 *
 *   'draft'  Settings → Automation Modes → Follow-ups set to Manual. The card promises the system
 *            "drafts and waits for a person" and queueEmail's own comment says the message will
 *            "land in the outbox as drafts for a person to send". The person had no button, on any
 *            screen, so every drafted nudge sat there forever and Manual mode sent nothing, ever.
 *            The Outbox even rendered it as "logged" — the label for "no email is connected" —
 *            so a shop in Manual mode was told nothing was expected of them.
 *
 *   'error'  the send was attempted and the mail server refused it: wrong password, expired API
 *            token, greylisted. The estimate says "sent", the customer never got it, and the only
 *            way to try again was to re-send the estimate itself, which re-stamps sent_at and
 *            re-fires every estimate.sent automation behind it.
 *
 * The QuickBooks queue and the automation sequence queue each already ship exactly this button.
 */
app.post('/api/outbox/:id/send', outboundLimit, wrap(async (req, res) => {
  const row = get('SELECT * FROM email_log WHERE id = ?', +req.params.id)
  if (!row) return res.status(404).json({ error: 'Message not found', code: 'not_found' })
  if(row.payment_stale || (row.invoice_id && get('SELECT payment_review FROM invoices WHERE id=?',row.invoice_id)?.payment_review)) return res.status(409).json({error:'Invoice payment details changed. Create a fresh message after reviewing the invoice.',code:'payment_review'})
  if (row.delivered) return res.status(409).json({ error: 'That message has already gone out.', code: 'already_sent' })
  const recipientIssue=recipientMessageIssue(row)
  if(recipientIssue)return res.status(409).json({error:recipientIssue,code:'recipient_review'})
  const c = row.contact_id ? get('SELECT email, phone FROM contacts WHERE id = ?', row.contact_id) : null
  const to = String(row.to_email || '').trim() || String((row.kind === 'sms' ? c?.phone : c?.email) || '').trim()
  if (!to) return res.status(400).json({ error: 'No address on file for this message — add one to the customer first.', code: 'no_recipient' })
  // Claim the row BEFORE the await, the way every sibling drain in this file does (qbo_sync goes
  // 'syncing', a webhook moves next_attempt_at, a PO goes 'submitting'). The already-sent check
  // above reads `delivered`, which is not written until after the relay answers — so two Send
  // clicks a second apart, or two staff working the same outbox, both passed it and the customer
  // received the message twice from ONE email_log row. The row then recorded a single delivery,
  // so nothing in the product could show it had happened, and the shop's only evidence was the
  // customer replying twice.
  //
  // Time-stamped, not a flag: a process killed mid-send would otherwise strand the row for good,
  // and nothing else in the product clears this column. sendEmail is bounded by smtpTimeoutMs()
  // (60s ceiling), so five minutes is well clear of a slow relay and still releases a lost claim
  // inside one automation tick.
  const claim = tx(()=>{
    const fresh=get('SELECT * FROM email_log WHERE id=?',row.id)
    const issue=recipientMessageIssue(fresh)
    if(issue)throw Object.assign(new Error(issue),{status:409,expose:true,code:'recipient_review'})
    return run(
    "UPDATE email_log SET sending_at = ? WHERE id = ? AND delivered = 0 AND (sending_at IS NULL OR sending_at < datetime('now', '-5 minutes'))",
    now(), row.id)
  })
  if (!claim.changes) return res.status(409).json({ error: 'That message is going out right now — give it a moment.', code: 'already_sending' })
  const s = getSettings()
  const r = row.kind === 'sms'
    ? await sendSms({ to, body: row.body, settings: s })
    : await sendEmail({ to, subject: row.subject, body: row.body, settings: s })
  run('UPDATE email_log SET to_email = ?, delivered = ?, via = ?, delivery_error = ?, sending_at = NULL WHERE id = ?',
    to, r.delivered ? 1 : 0, r.via || 'logged', r.error || null, row.id)
  // The mail has already gone out by this point, and email_log already says so. A throw here — a
  // dangling contact_id, a disk hiccup — used to become a 500 on a send that actually succeeded,
  // which reads to the shop as "it failed", and the retry then answers "already gone out". Record
  // the timeline line if we can, and never let the bookkeeping contradict the delivery.
  try {
    logActivity('note', `Outbox: "${row.subject}" ${r.delivered ? 'sent to' : 'could NOT be sent to'} ${to}${r.error ? ` — ${String(r.error).slice(0, 140)}` : ''}`, { contact_id: row.contact_id })
  } catch (e) { console.error('outbox log:', e?.message || e) }
  if (!r.delivered) {
    return res.status(502).json({
      ok: false,
      code: 'not_delivered',
      error: r.error || 'No email connection yet — add your SMTP details under Settings → Message Delivery and try again.',
      via: r.via || 'logged',
    })
  }
  res.json({ ok: true, via: r.via, to })
}))

app.get('/api/settings', wrap((req, res) => {
  // publicSettings() redacts every secret (API keys, tokens, passwords) to a `<key>_set` flag —
  // secrets are never sent to the browser. Staff (the sign-in accounts) come from the members table.
  // Only owners/managers see the staff roster (names/emails/roles); plain staff get an empty list.
  const members = AUTH_ENABLED && req.tenant && hasRole(req, 'manager') ? listMembers(req.tenant.id) : []
  res.json({ settings: publicSettings(), members, role: req.role || 'owner', single_tenant: !AUTH_ENABLED })
}))

app.get('/api/payments/setup', requireRole('manager'), wrap((req,res) => {
  const s=getSettings(), origin=trustedOrigin(req)
  let key=req.tenant?.embed_key || s.payment_callback_key
  if(!key && !AUTH_ENABLED) { key=crypto.randomBytes(24).toString('hex');setSetting('payment_callback_key',key) }
  res.json({provider:paymentProvider(s),ready:paymentsReady(s),currency:currencyCode(s.currency),
    stripe_webhook_url:key ? `${origin}/webhooks/payments/${key}/stripe` : null,
    authorize_webhook_url:key ? `${origin}/webhooks/payments/${key}/authorize_net` : null,
    attempts:recentAttempts(),reversals:recentReversals()})
}))
app.post('/api/payments/test-authorize',requireRole('manager'),rateLimit({windowMs:60000,max:10}),wrap(async (req,res) => {
  try { res.json(await testAuthorize(getSettings())) }
  catch(e) { res.status(400).json({error:e.message}) }
}))
app.get('/api/payments/collections',requireRole('manager'),wrap((req,res)=>{
  res.set('Cache-Control','private, no-store')
  const value=req.query.invoice_id
  if(value!==undefined && (typeof value!=='string' || !/^[1-9][0-9]*$/.test(value) || /\s/.test(value) || !Number.isSafeInteger(Number(value)))) return res.status(400).json({error:'Invoice ID must be a positive integer.'})
  res.json(collectionStatus(value===undefined?undefined:Number(value)))
}))
app.get('/api/payments/collections/:reference',requireRole('manager'),wrap((req,res)=>{
  res.set('Cache-Control','private, no-store')
  const collection=publicCollection(req.params.reference)
  res.status(collection?200:404).json(collection?{collection}:{error:'Checkout not found.'})
}))
async function collectionManagerAction(req,res,action) {
  res.set('Cache-Control','private, no-store')
  const a=paymentAttempt(req.params.reference)
  if(!a) return res.status(404).json({error:'Checkout not found.'})
  try {
    const c=paymentCollection(a.reference),revision=req.body?.revision
    if(action!=='recheck' && (!Number.isSafeInteger(revision) || revision!==(c?.revision||0))) throw collectionError('collection_stale')
    const client=collectionClient(getSettings(),a.provider)
    let result
    if(c) result=action==='resume'?await resumeCollection({reference:a.reference,revision,client}):await checkCollection({reference:a.reference,revision,client,transactionId:req.body?.transaction_id,sessionId:req.body?.session_id,expire:action==='expire'})
    else {
      if(action==='resume') throw collectionError('collection_review')
      const id=a.provider==='authorize_net'?req.body?.transaction_id:a.session_id
      if(!id) throw collectionError('collection_review')
      const account=await client.account(),session=a.provider==='authorize_net'?await client.retrieveTransaction(id):await client.retrieve(id)
      if(!client.matchesSettings(getSettings()) || !!session.test!==!!a.is_test || session.currency!==a.currency || session.amountCents!==a.amount_cents) throw collectionError('collection_account')
      if(a.provider!=='authorize_net' && (String(session.metadata?.slug ?? "")!==curSlug() || session.id!==a.session_id || (session.metadata?.checkout_ref && session.metadata.checkout_ref!==a.reference))) throw collectionError('collection_account')
      if(a.provider==='authorize_net' && session.reference!==a.reference) throw collectionError('collection_account')
      let final=session
      if(action==='expire') {
        if(a.provider==='authorize_net') throw collectionError('collection_review')
        if(!session.paid && session.status==='open') final=await client.expire({sessionId:a.session_id,idempotencyKey:a.reference+'_expire'})
        if(!client.matchesSettings(getSettings())) throw collectionError('collection_account')
        if(final.status==='expired' && !final.paid) run("UPDATE payment_attempts SET status='expired',error=NULL WHERE reference=? AND status='pending'",a.reference)
      }
      result={session:final,account}
    }
    let confirmed={}
    if(result.session.paid) confirmed=reconcileCheckout(paymentAttempt(a.reference),result.session,a.provider==='authorize_net'?result.session.transactionId:result.session.id,result.account)
    let url
    if(action==='resume' && !result.session.paid && result.session.status!=='expired' && result.session.status!=='complete') url=a.provider==='authorize_net'?new URL(`/p/checkout/${a.reference}?s=${encodeURIComponent(curSlug())}`,a.return_url).href:result.url
    res.json({ok:true,...confirmed,collection:publicCollection(a.reference),...(url?{url}:{})})
  } catch(e) {
    failAttempt(a.reference,e.collectionSafe?e.message:'Payment provider verification is unavailable. Recheck before paying again.')
    res.status(e.collectionSafe?e.status:503).json({error:e.collectionSafe?e.message:'Payment provider verification is unavailable. Recheck before paying again.',code:e.collectionSafe?e.code:'collection_unavailable',collection:publicCollection(a.reference)})
  }
}
app.post('/api/payments/reconcile/:reference',requireRole('manager'),rateLimit({windowMs:60000,max:10}),wrap((req,res)=>collectionManagerAction(req,res,'recheck')))
app.post('/api/payments/collections/:reference/resume',requireRole('manager'),rateLimit({windowMs:60000,max:10}),wrap((req,res)=>collectionManagerAction(req,res,'resume')))
app.post('/api/payments/collections/:reference/expire',requireRole('manager'),rateLimit({windowMs:60000,max:10}),wrap((req,res)=>collectionManagerAction(req,res,'expire')))

app.post('/api/payments/reversals/:provider/:id/recheck',requireRole('manager'),rateLimit({windowMs:60000,max:20}),wrap(async(req,res)=>{
  try { res.json(await reconcileReversal(req.params.provider,req.params.id)) }
  catch(e) { res.status(400).json({error:e.message}) }
}))
app.get('/api/invoices/:id/credit-reference',requireRole('manager'),wrap((req,res)=>{
  const inv=get('SELECT * FROM invoices WHERE id=?',Number(req.params.id))
  if(!inv) return res.status(404).json({error:'Invoice not found'})
  // `remaining` is what the credit dialog pre-fills: the creditable amount BEFORE tax, and the tax.
  res.setHeader('Cache-Control','no-store');res.json({reference:crypto.randomBytes(16).toString('hex'),remaining:creditRemaining(inv)})
}))
app.post('/api/invoices/:id/credits',requireRole('manager'),wrap((req,res)=>{
  try { res.json(addInvoiceCredit(Number(req.params.id),req.body || {})) }
  catch(e) { res.status(400).json({error:e.message}) }
}))
app.post('/api/invoices/:id/credits/:reference/cancel',requireRole('manager'),wrap((req,res)=>{
  try { res.json(cancelInvoiceCredit(Number(req.params.id),req.params.reference,req.body?.reason)) }
  catch(e) { res.status(400).json({error:e.message}) }
}))
app.post('/api/invoices/:id/payment-review',requireRole('manager'),wrap((req,res)=>{
  const id=Number(req.params.id),note=String(req.body?.note || '').trim()
  if(!note || note.length>1000) return res.status(400).json({error:'Explain the reviewed balance before resuming collections (1–1,000 characters).'})
  const inv=get('SELECT * FROM invoices WHERE id=?',id)
  if(!inv) return res.status(404).json({error:'Invoice not found'})
  if(get("SELECT 1 FROM payment_reversals WHERE invoice_id=? AND status IN ('pending','requires_action','refundPendingSettlement')",id)) return res.status(409).json({error:'A refund is still pending. Recheck it with the provider before resuming collections.'})
  if(invoiceCollectionHold(id)) return res.status(409).json({error:'An existing checkout or verified payment still needs reconciliation. Verify or close it before clearing this review.',code:'collection_review'})
  tx(()=>{run("UPDATE payment_collection_receipts SET state='reviewed',updated_at=? WHERE invoice_id=? AND state='applied_review'",now(),id);run("UPDATE invoices SET payment_review='' WHERE id=?",id);logActivity('payment',`Payment review completed on ${inv.invoice_number}: ${note}`,{contact_id:inv.contact_id})})
  // A payment that settled the invoice while it was under review was never announced and never
  // moved the order card. Clearing the review is the moment it counts (announceInvoicePaid).
  syncInvoiceStatus(id)
  announceInvoicePaid(id)
  res.json({ok:true})
}))

app.get('/api/sms-setup', requireRole('manager'), wrap((req,res) => {
  if (!req.tenant) return res.json({reason:'Incoming SMS needs a signed-in shop. Enable multi-tenant accounts on your self-hosted installation.'})
  const origin=String(process.env.PSC_PUBLIC_URL || '').replace(/\/$/,'') || learnedOriginFor(req.tenant)
  if (!origin) return res.json({reason:'Set PSC_PUBLIC_URL to the public HTTPS address, then reload setup.'})
  res.json({url:`${origin}/api/sms/${req.tenant.embed_key}/incoming`,public_https:origin.startsWith('https://')})
}))

/* ---- Slack self-setup (authed) ---- */

/**
 * Everything a shop needs to connect Slack themselves, in one payload.
 *
 * The manifest is the important part: Slack can create an app from a pasted manifest, so instead
 * of walking an owner through scopes, event subscriptions and two request URLs by hand, we hand
 * them a blob that already contains their own URLs and the exact scopes required. Paste, install,
 * copy two values back. That is the whole setup.
 */
app.get('/api/slack-operator', requireRole('manager'), wrap((req,res)=>res.json(operatorConfig(req.tenant?listMembers(req.tenant.id):[]))))
app.put('/api/slack-operator', requireRole('manager'), wrap((req,res)=>{
  try { res.json(saveOperatorConfig(req.body,req.tenant?listMembers(req.tenant.id):[])) }
  catch(e) { if(e.status)res.status(e.status).json({error:e.message});else throw e }
}))

app.get('/api/slack-setup', requireRole('manager'), wrap((req, res) => {
  const s = getSettings()
  const key = req.tenant?.embed_key || getSettings().embed_key || ''
  if (!key) return res.json({ unavailable: true, reason: 'Slack setup needs a hosted shop account — it is not available in single-tenant mode.' })
  const origin = publicOrigin(req)
  const events = `${origin}/api/slack/${key}/events`
  const command = `${origin}/api/slack/${key}/command`
  const shop = String(s.shop_name || 'Print Shop').slice(0, 30)
  const manifest = {
    display_information: { name: `${shop} Quotes`.slice(0, 35), description: 'Paste a customer request, get a draft estimate back.', background_color: '#101418' },
    features: {
      bot_user: { display_name: `${shop} Quotes`.slice(0, 35), always_online: true },
      slash_commands: [{ command: '/quote', url: command, description: 'Draft an estimate from a pasted customer request', usage_hint: '40 navy tees, 2 colour front, by Sept 8', should_escape: false }],
    },
    oauth_config: { scopes: { bot: ['app_mentions:read', 'chat:write', 'commands', 'im:history', 'im:read', 'im:write'] } },
    settings: {
      event_subscriptions: { request_url: events, bot_events: ['app_mention', 'message.im'] },
      interactivity: { is_enabled: false },
      org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false,
    },
  }
  res.json({
    connected: slackConfigured(s),
    events_url: events, command_url: command,
    manifest: JSON.stringify(manifest, null, 2),
    has_token: !!String(s.slack_bot_token || '').trim(),
    has_secret: !!String(s.slack_signing_secret || '').trim(),
  })
}))

/** Slack's API error codes are enums; a shop owner needs to know which box to go re-copy. */
const SLACK_ERRORS = {
  invalid_auth: "Slack didn't accept that token. Make sure you copied the Bot User OAuth Token that starts with \u201Cxoxb-\u201D from OAuth & Permissions \u2014 not the App-Level token (xapp-) or the Client Secret.",
  not_authed: 'No token reached us. Paste your Bot User OAuth Token above, save, then test again.',
  account_inactive: 'This Slack app was uninstalled from your workspace. Reinstall it from OAuth & Permissions \u2192 Install to Workspace, then paste the new token here.',
  token_revoked: 'This token was revoked in Slack. Reinstall the app and copy the new Bot User OAuth Token.',
  missing_scope: "This token is missing a permission the bot needs. Reinstall the app from the setup file above \u2014 it grants exactly the right scopes.",
}
const slackError = (code) => SLACK_ERRORS[code] || `Slack rejected the connection (${code || 'unknown error'}). Re-copy both values and try again.`

/**
 * Prove the connection end to end before the shop trusts it.
 *
 * Two halves have to work and they fail independently: the BOT TOKEN lets us post, and the SIGNING
 * SECRET lets Slack reach us. Checking only the token (auth.test) is what an obvious implementation
 * does, and it reports a confident green tick on a shop whose secret is wrong — every real event
 * then 401s forever and the owner has no reason to look here again. So we also sign a synthetic
 * handshake with the stored secret and post it to this shop's own events URL: if the secret is
 * wrong, our own endpoint rejects it and we say so specifically.
 */
/**
 * Ten a minute. The reachability half makes TWO outbound fetches per call, one of them to an
 * address that used to come off the Host header, so an unlimited version was an internal port
 * scanner with a signed payload attached. A human pressing "Test connection" presses it once.
 */
const slackTestLimit = rateLimit({ windowMs: 60_000, max: 10, message: 'Too many connection tests — wait a minute and try again.' })
app.post('/api/slack-test', requireRole('manager'), slackTestLimit, wrap(async (req, res) => {
  const s = getSettings()
  const token = String(req.body?.token || '').trim() || String(s.slack_bot_token || '').trim()
  const secret = String(s.slack_signing_secret || '').trim()
  if (!token) return res.status(400).json({ ok: false, error: 'Paste your Bot User OAuth Token above and save first.' })

  const auth = await slackTestAuth(token)
  if (!auth.ok) return res.json({ ok: false, error: slackError(auth.error) })

  if (!secret) {
    return res.json({ ok: false, half: 'token', team: auth.team, bot: auth.bot,
      error: `Token works \u2014 connected to ${auth.team}. Now add your Signing Secret (Basic Information \u2192 App Credentials \u2192 Show) so Slack can reach your shop.` })
  }

  // Round-trip a signed handshake through our own public URL, exactly as Slack would.
  let reachable = false, why = ''
  try {
    /**
     * The target is NOT built from the Host header.
     *
     * It used to be, and that made this route a blind SSRF with a signature on it. Driven: a
     * manager POSTing with a forged `Host: 127.0.0.1:39099` made the app server POST to that
     * loopback listener, signed with the shop's own Slack secret. A second run pointed Host at a
     * public host the caller controlled which answered 302 to
     * `http://127.0.0.1:.../latest/meta-data/iam` — Node's fetch followed it and downgraded POST
     * to GET, which is exactly the request a real 169.254.169.254 metadata read needs. So an
     * allowlist on the first hop alone would not have closed it.
     *
     * Three locks, because each one alone has a hole. trustedOrigin() prefers PSC_PUBLIC_URL and
     * then the origin an OWNER of this shop actually signed in on, falling back to Host only on
     * an install that has neither — the same ladder the password-reset link uses, for the same
     * reason. assertPublicUrl() then refuses a loopback, private or link-local target even in
     * that fallback case. And redirect:'error' stops a public first hop bouncing us inward.
     */
    const origin = trustedOrigin(req)
    const url = `${origin}/api/slack/${req.tenant?.embed_key || s.embed_key}/events`
    await assertPublicUrl(url)
    const payload = JSON.stringify({ type: 'url_verification', challenge: `psc-${Date.now()}` })
    const ts = Math.floor(Date.now() / 1000).toString()
    const sig = 'v0=' + crypto.createHmac('sha256', secret).update(`v0:${ts}:${payload}`).digest('hex')
    const r = await fetch(url, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json', 'x-slack-request-timestamp': ts, 'x-slack-signature': sig }, body: payload, signal: AbortSignal.timeout(8000) })
    const text = await r.text()
    reachable = r.status === 200 && text === JSON.parse(payload).challenge
    if (!reachable) why = r.status === 401 ? 'signature' : `http_${r.status}`
  } catch (e) { why = 'unreachable'; console.error('slack self-test:', e.message) }

  if (reachable) { if(token!==String(getSettings().slack_bot_token || '').trim() || secret!==String(getSettings().slack_signing_secret || '').trim()) return res.json({ok:false,error:'Save the Slack credentials, then test the connection again.'}); setSetting('slack_team_id', auth.team_id || ''); return res.json({ ok: true, team: auth.team, bot: auth.bot }) }
  if (why === 'signature') {
    return res.json({ ok: false, half: 'secret', team: auth.team, bot: auth.bot,
      error: `Token works \u2014 connected to ${auth.team} \u2014 but the Signing Secret doesn't match, so Slack can't reach your shop. Re-copy it from Basic Information \u2192 App Credentials \u2192 Signing Secret \u2192 Show.` })
  }
  return res.json({ ok: false, half: 'reach', team: auth.team, bot: auth.bot,
    error: `Token works \u2014 connected to ${auth.team} \u2014 but we couldn't reach this shop's own web address to complete the check. If this shop isn't on a public https:// address yet, Slack won't be able to reach it either.` })
}))

const OWNER_PAYMENT_KEYS = ['payment_provider', 'stripe_secret', 'stripe_webhook_secret', 'stripe_publishable', 'anet_login_id', 'anet_transaction_key', 'anet_signature_key', 'anet_environment']
app.put('/api/settings', requireRole('manager'), wrap(async (req, res) => {
  const patch = { ...(req.body || {}) }
  // Where card money goes is the owner's decision. stripe_account_id was already unpatchable for
  // that reason, but a manager could still paste their OWN processor keys or switch provider, and
  // every pay link in the shop then paid into their account. An empty secret means "unchanged" and
  // an unchanged value is not a change, so a manager saving the rest of Settings is unaffected.
  if (!hasRole(req, 'owner')) {
    const cur = getSettings()
    if (OWNER_PAYMENT_KEYS.some((k) => k in patch && String(patch[k] ?? '') !== '' && String(patch[k]) !== String(cur[k] ?? '')))
      return res.status(403).json({ error: 'Only the shop owner can change where card payments go.', code: 'owner_only_payments' })
  }
  // Which company's books the shop writes to is the owner's decision too (Books → QuickBooks Online).
  if (!hasRole(req, 'owner')) {
    const cur = getSettings()
    if (['qbo_client_id', 'qbo_client_secret', 'qbo_environment', 'qbo_realm_id', 'qbo_access_token', 'qbo_refresh_token'].some((k) => k in patch && String(patch[k] ?? '') !== '' && String(patch[k]) !== String(cur[k] ?? '')))
      return res.status(403).json({ error: 'Only the shop owner can change the QuickBooks connection.', code: 'owner_only_quickbooks' })
  }
  if ('qbo_environment' in patch && !['production', 'sandbox'].includes(patch.qbo_environment)) return res.status(400).json({ error: 'Choose production or sandbox.' })
  if ('qbo_tax_mode' in patch && !['liability', 'income_line'].includes(patch.qbo_tax_mode)) return res.status(400).json({ error: 'Choose how sales tax is posted: liability or income_line.' })
  // Size keys are printed on documents and in Settings; keep them to what a size name can be.
  if (patch.size_upcharges && typeof patch.size_upcharges === 'object' && !Array.isArray(patch.size_upcharges)
    && Object.keys(patch.size_upcharges).some((k) => k.length > 24 || /[<>"'&`\\\u0000-\u001f]/.test(k)))
    return res.status(400).json({ error: 'A size name can be letters, numbers, spaces and dashes — up to 24 characters.', code: 'invalid_upcharges' })
  // A shop's SMTP host must not point into this server's own network (lib/notify.mjs re-checks
  // and pins the address at every connect; this is so the shop hears it while saving).
  if ('smtp_host' in patch) { const why = await smtpHostProblem(patch.smtp_host); if (why) return res.status(400).json({ error: why, code: 'smtp_host_blocked' }) }
  for(const key of ['brand_primary','brand_secondary'])if(key in patch){if(!validBrandColor(patch[key]))return res.status(400).json({error:'Choose a six-digit hex color, such as #2563eb, or leave it blank for the default.'});patch[key]=patch[key].toLowerCase()}
  if('brand_theme' in patch && !BRAND_THEMES.includes(patch.brand_theme))return res.status(400).json({error:'Choose a light, dark or system appearance.'})
  if ('payment_provider' in patch && !['stripe','authorize_net','off'].includes(patch.payment_provider)) return res.status(400).json({error:'Choose Stripe, Authorize.net or off.'})
  if ('anet_environment' in patch && !['sandbox','live'].includes(patch.anet_environment)) return res.status(400).json({error:'Choose sandbox or live.'})
  if ('anet_currency' in patch && !/^[A-Z]{3}$/.test(String(patch.anet_currency))) return res.status(400).json({error:'Use a three-letter merchant currency.'})
  if ('api_access' in patch && !['read','full'].includes(patch.api_access)) return res.status(400).json({error:'API access must be read or full.'})
  if ('deposit_percent' in patch) { const n = Number(patch.deposit_percent); if (!Number.isFinite(n) || n < 1 || n > 100) return res.status(400).json({ error: 'Deposit must be a percentage from 1 to 100.', code: 'deposit_invalid' }); patch.deposit_percent = String(Math.round(n * 100) / 100) }
  // The two settings every document is formatted through are checked on the way IN, not folded to
  // a default on the way out. format.js does fall back to USD/en-US on a value it cannot use, so a
  // bad row can never break a PDF — but a 200 for `currency: "US$"` that then invoices in dollars
  // is the setting silently not taking, which is the exact complaint this feature answers. An
  // empty value means "back to the default", the way a cleared field reads to a person.
  if ('currency' in patch) {
    const c = String(patch.currency ?? '').trim().toUpperCase()
    if (!c) patch.currency = 'USD'
    else if (!isCurrencyCode(c)) return res.status(400).json({ error: `"${patch.currency}" is not an ISO 4217 currency code — use USD, CAD, GBP, EUR, AUD…`, code: 'currency_invalid' })
    else patch.currency = c
  }
  if ('locale' in patch) {
    const l = String(patch.locale ?? '').trim()
    if (!l) patch.locale = 'en-US'
    else if (!isLocale(l)) return res.status(400).json({ error: `"${patch.locale}" is not a locale this server can format — use a tag like en-GB, fr-CA, de-DE`, code: 'locale_invalid' })
  }
  // The zone decides what "today" is for due dates, overdue and ship dates (lib/shop-time.mjs), so
  // a name the runtime cannot use is refused rather than silently falling back to the server zone.
  // Stored canonical (america/los_angeles → America/Los_Angeles); blank = the server's zone.
  if ('timezone' in patch) {
    const raw = typeof patch.timezone === 'string' ? patch.timezone.trim() : patch.timezone
    if (raw === '' || raw === null || raw === undefined) patch.timezone = ''
    else {
      const zone = canonicalTimezone(raw)
      if (!zone) return res.status(400).json({ error: `"${String(raw).slice(0, 64)}" is not a time zone this server knows — use an IANA name like America/Los_Angeles or Europe/London`, code: 'timezone_invalid' })
      patch.timezone = zone
    }
  }
  // applySettingsPatch preserves a stored secret when its field comes back empty (unchanged),
  // and erases it for the one sentinel value that means erase — see CLEAR_SECRET.
  const slackBefore=getSettings()
  applySettingsPatch(patch)
  const slackAfter=getSettings()
  if(['slack_bot_token','slack_signing_secret'].some(k=>slackBefore[k]!==slackAfter[k]))setSetting('slack_team_id','')
  if(['brand_primary','brand_secondary','brand_theme','brand_name','brand_tagline'].some(k=>k in patch))rtBroadcast('branding',{})
  res.json(publicSettings())
}))

/**
 * Disconnect an integration — the exit every one of them was missing.
 *
 * Google Drive was the only integration in the product with a way out. Everything else was
 * write-only: a secret field renders blank, blanking it is a deliberate no-op, and there was no
 * route that removed one. So a shop that pasted the wrong Stripe key, or whose Slack admin,
 * bookkeeper or office manager just left with the credentials in their head, could not take that
 * connection out of the product from any screen. The answer was sqlite3, which is the definition
 * of a state a human cannot fix.
 *
 * Grouped, so the UI names an integration rather than having to know which six keys make up a
 * QuickBooks connection. setSetting, NOT applySettingsPatch — see the note at /api/gdrive/disconnect.
 */
const DISCONNECT_GROUPS = {
  payments: ['payment_callback_key','stripe_secret','stripe_webhook_secret','anet_login_id','anet_transaction_key','anet_signature_key'],
  slack: ['slack_bot_token', 'slack_signing_secret', 'slack_team_id'],
  authorize_net: ['anet_login_id','anet_transaction_key','anet_signature_key'],
  stripe: ['stripe_secret', 'stripe_webhook_secret', 'stripe_publishable', 'stripe_account_id', 'stripe_charges_enabled'],
  twilio: ['twilio_sid', 'twilio_token', 'twilio_from'],
  smtp: ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'smtp_secure'],
  ai: ['ai_api_key'],
  quickbooks: ['qbo_realm_id', 'qbo_client_id', 'qbo_client_secret', 'qbo_access_token', 'qbo_refresh_token', 'qbo_token_expires', 'qbo_oauth_state', 'qbo_company_name', 'qbo_needs_reconnect', 'qbo_tax_item_id'],
  ss: ['ss_account', 'ss_api_key'],
  sanmar: ['sanmar_user', 'sanmar_pass', 'sanmar_cust'],
  alpha: ['alpha_account', 'alpha_pass'],
  shipping_labels: ['easypost_api_key'],
}
app.post('/api/settings/disconnect/:group', requireRole('manager'), wrap((req, res) => {
  const group = String(req.params.group)
  const keys = DISCONNECT_GROUPS[Object.hasOwn(DISCONNECT_GROUPS, group) ? group : '']
  if (!keys) return res.status(404).json({ error: 'No such integration', code: 'unknown_group' })
  if (['payments', 'stripe', 'authorize_net'].includes(group) && !hasRole(req, 'owner')) return res.status(403).json({ error: 'Only the shop owner can disconnect card payments.', code: 'owner_only_payments' })
  for (const k of keys) setSetting(k, '')
  // On the shop's own timeline, because removing a credential is the kind of thing someone asks
  // about a week later — and in a shop with staff it needs to be traceable to a person.
  logActivity('note', `${group} disconnected — its credentials were removed`, {})
  res.json({ ok: true, cleared: keys, settings: publicSettings() })
}))

/**
 * Upload the shop's logo. Goes on every customer-facing document (estimates, invoices, receipts,
 * proofs). Images only — an arbitrary upload rendered in an <img> on our own origin is a delivery
 * vector, and while /uploads already ships a sandboxing CSP, the type check keeps junk out entirely.
 */
const LOGO_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'])
app.post('/api/settings/logo', requireRole('manager'), upload.single('file'), reTenant, wrap((req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose an image file' })
  if (!LOGO_MIME.has(req.file.mimetype)) {
    try { unlinkSync(join(UPLOADS, req.file.filename)) } catch { /* best effort */ }
    return res.status(400).json({ error: 'That needs to be an image (PNG, JPG, WEBP, GIF or SVG).' })
  }
  if(req.file.size>5*1024*1024){dropUpload(req);return res.status(400).json({error:'Use a logo smaller than 5 MB.'})}
  const logoError=req.file.mimetype==='image/gif' ? !/^GIF8[79]a/.test(readFileSync(req.file.path).subarray(0,6).toString('ascii')) : validArtFile(req.file)
  if(logoError){dropUpload(req);return res.status(400).json({error:'That logo is corrupt or mislabeled. Re-export the image and try again.'})}
  setSetting('shop_logo', req.file.filename)
  rtBroadcast('branding',{})
  res.json({ ok: true, shop_logo: req.file.filename })
}))

/** Remove the logo (the file itself stays — other documents may already reference it). */
app.delete('/api/settings/logo', requireRole('manager'), wrap((_req, res) => {
  setSetting('shop_logo', '')
  rtBroadcast('branding',{})
  res.json({ ok: true })
}))

/* ---- AI: bring-your-own provider + key (usage bills to the shop, never the platform) ---- */

// Returns config only — never probes the model, so Settings renders instantly even when a live
// model check would take seconds. The card verifies on demand via /api/ai/test.
app.get('/api/ai/providers', wrap((_req, res) => {
  const s = getSettings()
  res.json({
    providers: AI_PROVIDERS, defaults: DEFAULT_MODELS,
    current: { provider: s.ai_provider || '', model: s.ai_model || '', key_set: !!String(s.ai_api_key || '').trim() },
  })
}))

/** Probe a provider + key WITHOUT saving — so a bad key never gets stored. */
app.post('/api/ai/test', requireRole('manager'), wrap(async (req, res) => {
  const b = req.body || {}
  const key = String(b.api_key || '').trim() || (b.use_saved ? String(getSettings().ai_api_key || '') : '')
  res.json(await testAi({ provider: String(b.provider || ''), key, model: String(b.model || '') }))
}))

/* ---- staff members: real logins with Owner / Manager / Staff roles ---- */

const staffGuard = (req, res) => {
  if (!AUTH_ENABLED || !req.tenant) { res.status(400).json({ error: 'Staff logins require multi-tenant mode (PSC_AUTH=1).' }); return false }
  if (!hasRole(req, 'manager')) { res.status(403).json({ error: 'Only owners and managers can manage staff.', code: 'forbidden' }); return false }
  return true
}
// Only an owner may create, change, or remove another owner — managers can't touch owner accounts.
const touchesOwner = (req, targetRole, existing) =>
  (targetRole === 'owner' || existing?.role === 'owner') && !hasRole(req, 'owner')

app.get('/api/members', wrap((req, res) => {
  if (!staffGuard(req, res)) return
  res.json({ members: listMembers(req.tenant.id) })
}))

// outboundLimit: this route MAILS, and it is the only mailing route in the file that spends the
// PLATFORM's sending reputation rather than the shop's — sendStaffInviteEmail passes
// `platform: true`, so lib/notify.mjs uses the platform relay, not the shop's own SMTP. It had no
// limiter of any kind. Signup is open, so anyone is an owner five seconds after arriving, and
// addMember's globally-unique-email check (the only thing that would stop a repeat) is cleared by
// DELETE /api/members/:id — 40 add-and-delete cycles against one stranger's address all answered
// 200. Joining the existing shared 'outbound' bucket rather than minting a fourteenth allowance.
app.post('/api/members', outboundLimit, wrap(async (req, res) => {
  if (!staffGuard(req, res)) return
  const b = req.body || {}
  const role = ROLES.includes(b.role) ? b.role : 'staff'
  if (touchesOwner(req, role)) return res.status(403).json({ error: 'Only an owner can add another owner.' })
  try {
    const member = await addMember(req.tenant.id, { name: b.name, email: b.email, password: b.password, role })
    // Fire-and-forget: hand the new member their own login. Uses the plaintext temp password the owner
    // just set (addMember only returns the hashed record), so send it before the response, not after.
    // trustedOrigin, not publicOrigin: the rule this file states at the Host-header helpers is that
    // Host may choose the link only when the recipient is the shop's own staff looking at their own
    // URL. The recipient here is an address the CALLER named, which is the password-reset case
    // trustedOrigin() was written for — otherwise a forged Host puts an attacker's domain in the
    // "Web address:" line of a mail the platform sent.
    sendStaffInviteEmail({ tenant: req.tenant, member, tempPassword: b.password, inviterName: req.member?.name, origin: trustedOrigin(req) })
    res.json(member)
  } catch (e) { res.status(e.code === 'dupe_email' ? 409 : e.code === 'reserved_email' ? 403 : 400).json({ error: e.message }) }
}))

app.patch('/api/members/:id', wrap((req, res) => {
  if (!staffGuard(req, res)) return
  const b = req.body || {}
  const existing = getMemberById(+req.params.id)
  if (!existing || existing.tenant_id !== req.tenant.id) return res.status(404).json({ error: 'No such member' })
  if (touchesOwner(req, b.role, existing)) return res.status(403).json({ error: 'Only an owner can change an owner account.' })
  try {
    res.json(updateMember(req.tenant.id, +req.params.id, { role: b.role, name: b.name, status: b.status }))
  } catch (e) { res.status(e.code === 'last_owner' ? 409 : 400).json({ error: e.message }) }
}))

app.delete('/api/members/:id', wrap((req, res) => {
  if (!staffGuard(req, res)) return
  const existing = getMemberById(+req.params.id)
  if (!existing || existing.tenant_id !== req.tenant.id) return res.status(404).json({ error: 'No such member' })
  if (existing.role === 'owner' && !hasRole(req, 'owner')) return res.status(403).json({ error: 'Only an owner can remove an owner.' })
  if (req.member && existing.id === req.member.id) return res.status(400).json({ error: "You can't remove your own account." })
  try {
    if (deleteMember(req.tenant.id, +req.params.id)) forgetMember(existing.id)
    res.json({ ok: true })
  } catch (e) { res.status(e.code === 'last_owner' ? 409 : 400).json({ error: e.message }) }
}))

/* ================= EMBEDDABLE GANG SHEET (shop's site + shop's Stripe) =================
 * These run on the SHOP's website, with no login. The shop's iframe carries its embed key
 * (?shop=KEY); we resolve it to that shop and run the request inside their isolated database,
 * so the order, the customer, and the Stripe account are all the right shop's. */
const embedTenant = (req) => {
  const key = req.query.shop || (req.body && req.body.shop) || req.query.s
  return key ? getTenantByEmbedKey(String(key)) : null
}
async function embedRun(req, res, fn) {
  try {
    if (!AUTH_ENABLED) return await fn()          // single-tenant dev → default db
    // A suspended shop is closed to its customers too, not only to its own staff. 404, not 403:
    // the answer must not tell a scraper which shops exist or what state they are in.
    const t = embedTenant(req)
    if (!tenantOpen(t)) return res.status(404).json({ error: 'Unknown shop' })
    return await withTenant(t.slug, fn)
  } catch (e) { console.error('embed:', e); if (!res.headersSent) res.status(500).json({ error: 'Something went wrong.' }) }
}

/** Public config the embedded builder needs — branding + DTF pricing + whether Stripe is on.
 *  The secret key is NEVER sent; only whether checkout is available. */
app.get('/api/embed/config', (req, res) => embedRun(req, res, () => {
  const s = getSettings()
  res.json({
    shop: s.shop_name, tagline: s.shop_tagline,
    // The widget runs on the shop's own site and never loads core.js, so it is told how to write
    // a price the same way every other surface is.
    currency: s.currency || 'USD', locale: s.locale || 'en-US',
    dtf: { sheetWidth: Number(s.dtf_sheet_width) || 22, pricePerInch: Number(s.dtf_price_per_inch) || 0.95, minCharge: Number(s.dtf_min_charge) || 10 },
    checkout: paymentsReady(s) ? 'stripe' : 'quote',
  })
}))

/**
 * A customer submitted a gang sheet from the shop's website. Verify the price server-side
 * (never trust the client), create the customer + estimate in this shop's account, and either
 * start a Stripe Checkout on the SHOP's account or record it as a quote for the shop to follow up.
 */
app.post('/api/embed/gangsheet/order', embedLimit(20, 'Too many orders from this connection. Try again shortly.'), (req, res) => embedRun(req, res, async () => {
    const b = req.body || {}
    const items = Array.isArray(b.items) ? b.items : []
    if (!items.length) return res.status(400).json({ error: 'Add at least one design' })
    // This is a PUBLIC, unauthenticated endpoint that creates a contact and a sent estimate and
    // fires the estimate.sent automations, so it needs bounds on both volume and geometry. The
    // nester caps quantity and width, but height was unbounded: a design 1e15 inches tall priced
    // the sheet in the quadrillions and stored it as a real estimate. No DTF design is taller than
    // a few feet; refuse anything outside a sane envelope rather than nesting it.
    if (items.length > 100) return res.status(400).json({ error: 'That is more designs than a single sheet holds.' })
    const MAX_IN = 120 // 10 feet — comfortably past any real transfer, far short of an overflow
    for (const it of items) {
      const w = Number(it?.w), h = Number(it?.h), qty = Number(it?.qty)
      if (!(w > 0 && w <= MAX_IN) || !(h > 0 && h <= MAX_IN)) {
        return res.status(400).json({ error: 'A design size looks off — width and height must be between 0 and 120 inches.' })
      }
      if (!(qty >= 1 && qty <= 5000)) return res.status(400).json({ error: 'A design quantity looks off — it must be between 1 and 5000.' })
    }
    const s = getSettings()
    // The nester materialises at most 5,000 boxes and clamps a too-wide design to the roll. Both
    // were silent: 10,000 transfers were charged as 5,000, and a 60" design on a 22" roll was
    // accepted at the minimum charge. Refuse what the price would not cover.
    const rollW = Number(s.dtf_sheet_width) || 22
    if (items.reduce((n, i) => n + Math.floor(Number(i.qty) || 0), 0) > 5000)
      return res.status(400).json({ error: 'That is more than 5,000 transfers in one order. Split it into smaller orders, or contact the shop for a bulk quote.' })
    if (items.some((i) => Number(i.w) > rollW + 1e-6))
      return res.status(400).json({ error: `A design is wider than the ${rollW}" roll. Make it ${rollW}" wide or narrower.` })
    const { usedHeight } = nest(items, { sheetWidth: rollW })
    const price = priceSheet(usedHeight, { pricePerInch: Number(s.dtf_price_per_inch) || 0.95, minCharge: Number(s.dtf_min_charge) || 10 })
    const name = (String(b.name || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 120)) || 'Website order'
    const email = String(b.email || '').trim().slice(0, 254)
    // This address receives the shop's "your estimate" mail. Anything that is not one plain address
    // is refused rather than stored and mailed.
    if (email && !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)) return res.status(400).json({ error: 'That email address does not look right. Check it and try again.' })

    // Find or create the customer in this shop's CRM.
    let contact = email ? get('SELECT * FROM contacts WHERE lower(email)=lower(?)', email) : null
    // A stranger on the public builder may be LINKED to an existing customer and may NOT write on
    // one — the rule lib/agent.mjs enforces for the chat widget, which this twin never got. Both
    // are unauthenticated and both are reached with nothing but the shop's embed key, which ships
    // inside the snippet the shop pastes on its own website. So anyone who scrapes that key and
    // knows one customer's address could burn a real estimate number onto that account, mark it
    // sent, put its value in the shop's forecast, and fire the shop's estimate.sent automations —
    // which means the customer receives email from their printer about an order they never placed.
    // A brand-new visitor is their own record, and that path is unchanged.
    const unverified = !!contact
    if (!contact) {
      const id = Number(run('INSERT INTO contacts (name, email, tags, created_at, updated_at) VALUES (?,?,?,?,?)', name, email, 'website,gang-sheet', now(), now()).lastInsertRowid)
      contact = get('SELECT * FROM contacts WHERE id = ?', id)
    }
    const desc = `DTF gang sheet — ${items.reduce((n, i) => n + (Number(i.qty) || 0), 0)} design${items.length === 1 ? '' : 's'}, ${Math.ceil(usedHeight)}" of ${s.dtf_sheet_width}" roll`
    // The public builder prices the sheet client-side from /api/embed/config, which carries no tax
    // rate — so the button on the shop's own website says $11.40 while adding tax here charged the
    // card $12.28. The quoted sheet price is what gets charged; tax stays out of the embed flow.
    const estItems = freezeUpcharges([{ description: desc, detail: `Built on ${s.shop_name}'s website`, decoration: 'DTF Transfer', qty: 1, unit_price: price.subtotal, taxable: false }])
    const t = computeTotals(estItems, s.tax_rate, getUpcharges())
    const num = nextEstimateNumber()
    const estId = Number(run('INSERT INTO estimates (contact_id, estimate_number, status, items, subtotal, tax, total, notes, sent_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      contact.id, num, unverified ? 'draft' : 'sent', JSON.stringify(estItems), t.subtotal, t.tax, t.total,
      unverified
        ? '⚠ UNVERIFIED — a website visitor gave this customer’s email address; nobody has confirmed they are them. Gang sheet from the website'
        : 'Gang sheet from the website',
      unverified ? null : now(), now()).lastInsertRowid)
    logActivity('estimate', `Gang-sheet order ${num} from the website${unverified ? ' — UNVERIFIED, the visitor supplied only this customer’s email' : ''} — ${money(t.total)}`, { contact_id: contact.id })
    // 'created' is what an ordinary DRAFT quote does (see POST /api/estimates), which lands the
    // deal in 'quoted' rather than the 'sent' column the shop's forecast is read from.
    syncPipeline(get('SELECT * FROM estimates WHERE id = ?', estId), unverified ? 'created' : 'sent')
    if (!unverified) fireAuto('estimate.sent', { estimate: get('SELECT * FROM estimates WHERE id = ?', estId), contact, total: t.total })

    if (paymentsReady(s)) {
      const origin = `${req.protocol}://${req.get('host')}`
      const shopQ = req.query.shop ? `&shop=${encodeURIComponent(req.query.shop)}` : ''
      // The estimate above is already real. A checkout that cannot start (processor down, keys
      // revoked) used to answer 500, and every retry by the customer minted another sent estimate.
      // Fall through to the quote answer instead: the order is on file and the shop follows up.
      try {
        const co = await startCheckout(s, {
          customerEmail: email,
          lineItems: [{ name: `DTF Gang Sheet (${Math.ceil(usedHeight)}" × ${s.dtf_sheet_width}")`, amountCents: Math.round(t.total * 100), qty: 1 }],
          successUrl: `${origin}/embed/gangsheet?paid=1${shopQ}`, cancelUrl: `${origin}/embed/gangsheet?canceled=1${shopQ}`,
          metadata: { estimate: num, shop: s.shop_name },
        })
        return res.json({ mode: 'stripe', checkout_url: co.url, estimate: num, total: t.total })
      } catch (e) { console.error('gangsheet checkout:', e.message) }
    }
    // No Stripe connected — it's a quote the shop follows up on.
    res.json({ mode: 'quote', estimate: num, total: t.total, price })
}))

/** The embeddable page itself — chrome-less, drops into an iframe on the shop's website. */
app.get('/embed/gangsheet', (_req, res) => {
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>DTF Gang Sheet Builder</title>
    <link rel="stylesheet" href="/css/embed.css"><style>${SOURCE_FOOT_CSS}</style></head>
    <body><div id="gs-root"></div>${sourceFooterHtml()}<script type="module" src="/embed/gangsheet.js"></script></body></html>`)
})

/* ================= AI RECEPTIONIST — public chat widget (shop's website) ================= */

/**
 * The self-contained widget. A shop pastes:
 *   <script src="https://app.example.com/embed/chat.js?shop=THEIR_KEY" defer></script>
 * and gets a floating chat bubble powered by their configured bot, isolated in a shadow root
 * so it can't collide with their site's CSS. Everything it needs it reads off its own <script>.
 */
const CHAT_WIDGET_JS = String.raw`(function(){
  var me = document.currentScript || (function(){var s=document.getElementsByTagName('script');return s[s.length-1]})();
  if(!me) return;
  var src = new URL(me.src, location.href);
  var ORIGIN = src.origin;
  var KEY = src.searchParams.get('shop') || me.getAttribute('data-shop') || '';
  if(!KEY) { console.warn('[PrintShopCRM chat] missing shop key'); return; }
  var session=null, accent='#10d39a', botName='Assistant', busy=false, started=false;

  var host=document.createElement('div');
  host.setAttribute('id','psc-chat-widget');
  document.body.appendChild(host);
  var root=host.attachShadow({mode:'open'});

  function css(){ return '\
    :host{all:initial} *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif}\
    .bubble{position:fixed;bottom:20px;right:20px;width:60px;height:60px;border-radius:50%;background:'+accent+';color:#04140f;\
      display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 8px 30px rgba(0,0,0,.25);z-index:2147483000;\
      transition:transform .15s ease;border:none}\
    .bubble:hover{transform:scale(1.06)} .bubble svg{width:28px;height:28px}\
    .panel{position:fixed;bottom:92px;right:20px;width:370px;max-width:calc(100vw - 32px);height:560px;max-height:calc(100vh - 120px);\
      background:#0f1512;border:1px solid #223028;border-radius:16px;display:none;flex-direction:column;overflow:hidden;z-index:2147483000;\
      box-shadow:0 24px 70px rgba(0,0,0,.45)}\
    .panel.open{display:flex}\
    .hd{padding:16px 18px;background:linear-gradient(135deg,'+accent+'22,transparent);border-bottom:1px solid #223028;display:flex;align-items:center;gap:10px}\
    .hd .av{width:34px;height:34px;border-radius:50%;background:'+accent+';color:#04140f;font-weight:700;display:flex;align-items:center;justify-content:center}\
    .hd .nm{color:#eaf5ef;font-weight:600;font-size:15px} .hd .st{color:#7fd4b6;font-size:12px}\
    .hd .x{margin-left:auto;background:none;border:none;color:#6b7f74;font-size:20px;cursor:pointer;line-height:1}\
    .body{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px;background:#0b0f0d}\
    .msg{max-width:82%;padding:10px 13px;border-radius:14px;font-size:14px;line-height:1.5;white-space:pre-wrap;word-wrap:break-word}\
    .bot{background:#1a241e;color:#e7f2eb;align-self:flex-start;border-bottom-left-radius:4px}\
    .me{background:'+accent+';color:#04140f;align-self:flex-end;border-bottom-right-radius:4px;font-weight:500}\
    .typing{align-self:flex-start;color:#6b7f74;font-size:13px;padding:4px 6px}\
    .quick{display:flex;flex-wrap:wrap;gap:6px;padding:0 16px 8px}\
    .chip{background:#16201b;border:1px solid #2a3a31;color:#bfe6d5;border-radius:20px;padding:7px 12px;font-size:12.5px;cursor:pointer}\
    .chip:hover{border-color:'+accent+'}\
    .ft{border-top:1px solid #223028;padding:10px;display:flex;gap:8px;background:#0f1512}\
    .ft input{flex:1;background:#0b0f0d;border:1px solid #2a3a31;border-radius:10px;color:#eaf5ef;padding:11px 13px;font-size:14px;outline:none}\
    .ft input:focus{border-color:'+accent+'} .ft button{background:'+accent+';border:none;border-radius:10px;color:#04140f;font-weight:700;padding:0 16px;cursor:pointer}\
    .powered{text-align:center;font-size:10.5px;color:#4a5a51;padding:6px}\
    .powered a{color:#5b7d6f;text-decoration:none}';
  }
  function icon(){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'}

  root.innerHTML='<style>'+css()+'</style>'+
    '<button class="bubble" id="b">'+icon()+'</button>'+
    '<div class="panel" id="p"><div class="hd"><div class="av" id="av">A</div>'+
      '<div><div class="nm" id="nm">Assistant</div><div class="st">Typically replies instantly</div></div>'+
      '<button class="x" id="x">&times;</button></div>'+
      '<div class="body" id="body"></div><div class="quick" id="quick"></div>'+
      '<div class="ft"><input id="in" placeholder="Type a message..." autocomplete="off"><button id="send">Send</button></div>'+
      '<div class="powered">Powered by <a href="https://printshopcrm.com" target="_blank" rel="noopener">PrintShopCRM</a>'+
      ' · <a href="__PSC_SOURCE_URL__" target="_blank" rel="noopener noreferrer" class="source-link">Source · AGPL-3.0</a></div></div>';

  var $=function(id){return root.getElementById(id)};
  function api(path,body){return fetch(ORIGIN+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign({shop:KEY},body||{}))}).then(function(r){return r.json()})}
  function add(text,who){var d=document.createElement('div');d.className='msg '+(who==='me'?'me':'bot');d.textContent=text;$('body').appendChild(d);$('body').scrollTop=$('body').scrollHeight;return d}
  function typing(on){var t=root.getElementById('typing');if(on){if(!t){t=document.createElement('div');t.className='typing';t.id='typing';t.textContent=botName+' is typing…';$('body').appendChild(t);$('body').scrollTop=$('body').scrollHeight}}else if(t){t.remove()}}
  function chips(list){var q=$('quick');q.innerHTML='';(list||[]).forEach(function(c){var b=document.createElement('button');b.className='chip';b.textContent=c;b.onclick=function(){sendMsg(c)};q.appendChild(b)})}

  function open(){$('p').classList.add('open');if(!started){started=true;boot()};setTimeout(function(){$('in').focus()},50)}
  function close(){$('p').classList.remove('open')}
  $('b').onclick=function(){$('p').classList.contains('open')?close():open()};$('x').onclick=close;

  function boot(){
    api('/api/embed/chat/start',{page_url:location.href}).then(function(d){
      if(d&&d.enabled===false){add('Chat is currently offline. Please email us and we will get right back to you.','bot');return}
      if(!d||!d.session){add('Sorry, chat is unavailable right now.','bot');return}
      session=d.session; accent=d.accent||accent; botName=d.name||'Assistant';
      $('av').textContent=(botName[0]||'A').toUpperCase(); $('nm').textContent=botName;
      root.querySelector('style').textContent=css();
      add(d.greeting||('Hi! I am '+botName+'. How can I help?'),'bot');
      chips(['Get a quote','What is your minimum?','How fast can you turn it around?']);
    }).catch(function(){add('Sorry, chat is unavailable right now.','bot')});
  }
  function sendMsg(text){
    text=(text||'').trim(); if(!text||busy||!session)return;
    add(text,'me'); $('in').value=''; chips([]); busy=true; typing(true);
    api('/api/embed/chat/message',{session:session,text:text}).then(function(d){
      typing(false); busy=false;
      if(d&&d.reply)add(d.reply,'bot'); else add('Hmm, I did not catch that. Try again?','bot');
      if(d&&d.quick)chips(d.quick);
    }).catch(function(){typing(false);busy=false;add('Connection hiccup — say that again?','bot')});
  }
  $('send').onclick=function(){sendMsg($('in').value)};
  $('in').addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();sendMsg($('in').value)}});
})();`

/** Public config for the chat bubble — never leaks anything the widget shouldn't show. */
app.get('/api/embed/agent/config', (req, res) => embedRun(req, res, () => {
  const c = getBotConfig()
  res.json({ enabled: !!c.enabled, name: c.name, greeting: c.greeting, accent: c.accent, shop: c.shop_name,
    quick: ['Get a quote', 'What is your minimum?', 'How fast can you turn it around?'] })
}))

/** Open a chat session (one per visitor tab). */
app.post('/api/embed/chat/start', embedLimit(12, 'Too many chats from this connection. Try again shortly.'), (req, res) => embedRun(req, res, () => {
  const c = getBotConfig()
  if (!c.enabled) return res.json({ enabled: false })
  // 'web' is not a hint from the caller — it IS what this route is. captureLead() decides from
  // this value whether a visitor may WRITE on a customer it matched them to, so taking it from
  // the request body handed that decision to the visitor: {"channel":"sms"} on this very call
  // turned the guard off, and a stranger with only the shop's published embed key overwrote a
  // real customer's blank phone with their own number and drafted a numbered estimate on that
  // customer's account. The widget has never sent this field — it posts {page_url} and nothing else.
  const s = startSession({ channel: 'web', page_url: req.body?.page_url || '' })
  res.json({ enabled: true, session: s.public_id, greeting: c.greeting, name: c.name, accent: c.accent })
}))

/** A visitor sent a message. Runs the engine, notifies the shop's staff on captured leads. */
app.post('/api/embed/chat/message', embedLimit(60, 'You are sending messages very quickly — give it a moment.'), (req, res) => embedRun(req, res, async () => {
  const s = sessionByPublicId(String(req.body?.session || ''))
  // …and the session has to be one THIS route opened. /start was hardened to stamp 'web' rather
  // than take the channel from the request body, because captureLead() reads it as proof the shop
  // originated the conversation — but the check was only ever on the way in. POST /api/agent/preview
  // mints a session stamped 'preview' and hands its public_id straight back in the response body,
  // which is a value the owner's own Settings screen puts in a browser every time they test their
  // bot. Replayed here with NO cookie at all it arrived pre-trusted: measured on a scratch install,
  // a stranger holding only the shop's published embed key overwrote a real customer's blank phone
  // with their own number, burned EST-1002 onto that customer's file, and opened a 'qualified'
  // opportunity with none of the UNVERIFIED marking the same conversation gets on a 'web' session.
  // Same attack the comment on /start describes, through the second door.
  if (!s || s.channel !== 'web') return res.status(404).json({ error: 'Session expired' })
  const cfg = getBotConfig()
  // /start refuses to open a session when the bot is off; this route never checked, so every
  // widget already on a visitor's screen kept being answered by a receptionist the shop had
  // switched off. respond() enforces the same rule, but say it here too so the widget gets a
  // clean `enabled:false` rather than a reply that looks like the bot is still working.
  if (!cfg.enabled) return res.json({ reply: OFFLINE_REPLY, quick: [], enabled: false })
  // A real chat message is not four thousand characters. This is the public, unauthenticated
  // endpoint a shop pastes onto its own website, and whatever arrives here is STORED and then
  // replayed into every later model prompt on the shop's own API key — so the cost of one
  // oversize message was paid again on every subsequent turn. Refuse it rather than truncate:
  // silently dropping half of what someone typed is its own kind of wrong answer.
  const text = String(req.body?.text || '')
  if (text.length > MESSAGE_CAP) {
    return res.json({ reply: 'That message is a bit long for me — could you send the short version?', quick: [], enabled: true })
  }
  const out = await respond(s, text, cfg)
  for (const ev of out.events) {
    rtBroadcast('notify', {
      kind: ev.type,
      title: ev.type === 'handoff' ? 'A visitor wants to talk to a person' : 'New lead from the website chat',
      body: `${ev.name} — ${ev.summary}${ev.value ? ` (~${shopFormat().money0(ev.value)})` : ''}`,
      contact_id: ev.contact_id, session: ev.session_public,
    })
  }
  res.json({ reply: out.reply, quick: out.quick })
}))

/** The drop-in widget loader. A shop pastes one script tag with their key; this injects the bubble. */
app.get('/embed/chat.js', (_req, res) => {
  // AGPL §13 again: the widget is the app talking to a stranger on a shop's own website, so the
  // offer of Corresponding Source rides along in its footer. Resolved here rather than baked into
  // the string, because PSC_SOURCE_URL is what a modified install has to be able to point at.
  res.type('application/javascript').send(CHAT_WIDGET_JS.replaceAll('__PSC_SOURCE_URL__', htmlEscape(SOURCE_URL)))
})

/** A blank demo page so a shop can try the real widget exactly as a visitor would. */
app.get('/embed/chatdemo', (req, res) => {
  const key = String(req.query.shop || '').replace(/[^A-Za-z0-9_-]/g, '')
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex"><title>Receptionist demo</title>
    <style>body{margin:0;font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#0b0f0d;color:#cfe;display:grid;place-items:center;height:100vh;text-align:center}
    .b{max-width:440px;padding:24px}h1{font-size:20px}p{color:#7fa;line-height:1.6;font-size:14px}</style></head>
    <body><div class="b"><h1>Your website (demo)</h1><p>This is a blank page standing in for your site. The chat bubble in the bottom-right is your live AI receptionist — click it and have a conversation as a customer would.</p></div>
    <style>${SOURCE_FOOT_CSS}</style>${sourceFooterHtml()}
    <script src="/embed/chat.js?shop=${key}" defer></` + `script></body></html>`)
})

/* ================= CUSTOMER-FACING PAGES ================= */

/**
 * Customer documents carry the deployment's brand colour. public.css defaults to the pro green, so
 * without this a Print Shop Control shop sent invoices with a green accent while its whole app was
 * blue — the one place brand consistency matters most, since it's what the customer sees.
 */
const docAccentCss = () => {
  if (EDITION !== 'lite') return ''
  const a = BRAND_ACCENT || '#2563eb'
  return `<style>:root{--doc-accent:${a};--doc-accent-ink:#ffffff;--doc-accent-glow:rgba(37,99,235,.15)}`
    + `.btn:hover{background:#1d4ed8}</style>`
}

// Every customer-facing document goes through here, so the AGPL §13 offer does too — see
// sourceFooterHtml(). It is appended unconditionally, exactly like the app shell's.
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title}</title><link rel="stylesheet" href="/css/public.css"><style>${SOURCE_FOOT_CSS}</style>${docAccentCss()}</head><body>${body}${sourceFooterHtml()}</body></html>`

/**
 * The shop's logo for a customer-facing document, or nothing when none is set.
 *
 * The stored filename ends in an extension taken from the uploader's own filename, so a name like
 * `logo.png"onerror=…` would yield an extension that breaks straight out of the src attribute. Some
 * callers pass raw settings and some pass an escaped view, so rather than depend on the caller this
 * validates the whole filename against a strict whitelist and renders nothing if it doesn't match.
 */
/**
 * "Billed to" for an invoice, including the customer's own PO reference and the due date. An AP
 * department needs its PO quoted back before it will pay, and the due date belongs on the document
 * rather than only in the shop's own screen.
 */
const documentAddresses = doc => ['billing_address', 'shipping_address'].filter(key => doc[key]).map(key =>
  `<div class="to"><strong>${key === 'billing_address' ? 'Billing address' : 'Ship to'}</strong><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(doc[key])}</div></div>`).join('')
const savedDocumentContact = (doc,c,type) => {
  const saved=recipientSnapshot(doc),recipient=documentRecipient(doc,type)
  return {...c,name:saved.buyer_name,email:recipient.email,attention:type==='invoice' && saved.billing_mode==='custom'?recipient.name:''}
}
const billedTo = (inv, c) => `<div class="to">Billed to <strong>${esc(recipientSnapshot(inv).buyer_name)}</strong>${c?.company ? ` · ${esc(c.company)}` : ''}`
  + `${inv.po_number ? ` · PO ${esc(inv.po_number)}` : ''}${inv.due_date ? ` · due ${esc(inv.due_date)}` : ''}</div>` + documentAddresses(inv)

/**
 * The invoice's line items. Invoices carry no items of their own — they inherit the estimate they
 * were converted from — so this reads them back through that link. Empty (no estimate, e.g. an
 * Autopilot invoice) renders nothing rather than a misleading placeholder line.
 */
function itemsTable(inv) {
  if (!inv.estimate_id) return ''
  const e = get('SELECT items FROM estimates WHERE id = ?', inv.estimate_id)
  const items = parse(e?.items, [])
  if (!items.length) return ''
  const up = getUpcharges()
  const rows = items.map((i) => {
    const extra = lineUpcharge(i, up)
    return `<tr><td><strong>${esc(i.description || '')}</strong>`
      + `${i.detail ? `<div class="detail">${esc(i.detail)}</div>` : ''}`
      + `${i.sizes && sizeTotal(i.sizes) > 0 ? `<div class="detail">${esc(sizeSummary(i.sizes))}</div>` : ''}</td>`
      + `<td class="num">${esc(lineQty(i) || '')}</td>`
      + `<td class="num">${money(i.unit_price)}${extra ? `<div class="detail">+${money(extra)} sizes</div>` : ''}</td>`
      + `<td class="num">${money(lineAmount(i, up))}</td></tr>`
  }).join('')
  return `<table><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead><tbody>${rows}</tbody></table>`
}

/**
 * The totals block for the customer-facing invoice pages.
 *
 * itemsTable() above prints the estimate's lines, and those lines sum to the SUBTOTAL. The page
 * then asked for `amount_due`, which is subtotal + tax — so on an $798.00 order carrying $50.22 of
 * tax the customer read a table totalling $798.00 and a demand for $848.22, with nothing anywhere
 * on the page accounting for the $50.22. This is the document customers actually pay from; the PDF
 * and /p/estimate have always broken it out correctly.
 *
 * The breakdown is only printed when subtotal + tax genuinely reconciles to amount_due. An invoice
 * whose amount_due came from somewhere else — an imported invoice, an Autopilot invoice with no
 * estimate behind it — keeps the single-line form, because a breakdown that does not add up is a
 * worse lie than no breakdown at all.
 */
function invoiceTotals(inv, balance, s, c) {
  const e = inv.estimate_id ? get('SELECT subtotal, tax, tax_rate FROM estimates WHERE id = ?', inv.estimate_id) : null
  const sub = Number(e?.subtotal)
  const tax = Number(e?.tax) || 0
  const reconciles = !!e && Number.isFinite(sub)
    && Math.abs(round2(sub + tax) - (Number(inv.amount_due) || 0)) <= 0.005
  const credit=invoiceCreditSummary(inv)
  const head = reconciles
    ? `<div><span>Subtotal</span><span>${money(sub)}</span></div>`
      + (Math.abs(tax) > 0.005
        ? `<div><span>Tax (${esc(e.tax_rate ?? s.tax_rate)}%)</span><span>${money(tax)}</span></div>`
        : `<div><span>Tax</span><span>${c?.tax_exempt ? 'Exempt (resale)' : money(0)}</span></div>`)
    : ''
  return `<div class="totals">${head}${credit.credit_base ? `<div><span>Original invoice</span><span>${money(credit.credit_base.amount_due)}</span></div>${credit.credits.filter(c=>!c.cancelled_at).map(c=>`<div><span>Credit: ${esc(c.reason)}${c.tax_cents ? ` (includes ${money(c.tax_cents/100)} tax)` : ''}</span><span>-${money((c.subtotal_cents+c.tax_cents)/100)}</span></div>`).join('')}` : ''}<div><span>Invoice total</span><span>${money(inv.amount_due)}</span></div>`
    + `${inv.amount_paid > 0 ? `<div><span>Already paid</span><span>${money(inv.amount_paid)}</span></div>` : ''}`
    + `<div class="grand"><span>Balance due</span><span>${money(balance)}</span></div></div>`
}

const SAFE_UPLOAD_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/
const logoImg = (s) => {
  const f = String(s?.shop_logo || '')
  if (!f || !SAFE_UPLOAD_NAME.test(f) || f.includes('..')) return ''
  return `<img class="shop-logo" src="${esc(uploadUrl(f))}" alt="">`
}

/**
 * An escaped view of the settings object for pages that build raw HTML.
 *
 * shop_name is written by the PUBLIC signup endpoint, so anyone who can create a shop controls it.
 * Interpolating it unescaped is stored XSS on this app's own origin, aimed at whoever opens the
 * link. Returning a proxy that escapes every string property makes `${s.shop_name}` safe by
 * construction — including at call sites added later. Only use it on handlers that don't already
 * call esc() on these fields, or the output double-escapes.
 */
const escView = (o) => new Proxy(o || {}, { get: (t, k) => (typeof t[k] === 'string' ? esc(t[k]) : t[k]) })

/** Join document footer parts, dropping blanks — a new shop has no phone yet and " ·  · " on a
 *  customer-facing invoice looks broken. Takes already-escaped values. */
const joinDot = (...parts) => parts.map((p) => String(p ?? '').trim()).filter(Boolean).join(' · ')
/** The shop's name, phone and email for the foot of a customer page — phone and email tappable. */
const shopFoot = () => {
  const s = getSettings()
  const tel = String(s.shop_phone || '').replace(/[^\d+]/g, '')
  const mail = String(s.shop_email || '').trim()
  return joinDot(esc(s.shop_name),
    s.shop_phone ? (tel.length >= 7 ? `<a href="tel:${esc(tel)}">${esc(s.shop_phone)}</a>` : esc(s.shop_phone)) : '',
    mail ? (/^[^\s@<>"]+@[^\s@<>"]+$/.test(mail) ? `<a href="mailto:${esc(mail)}">${esc(mail)}</a>` : esc(mail)) : '')
}
/** Deposit as a fraction of the invoice: the shop's own setting, 1–100%, 50% when unset or unusable. */
const depositRate = (s) => { const n = Number(s?.deposit_percent); return Number.isFinite(n) && n >= 1 && n <= 100 ? n / 100 : 0.5 }
const depositLabel = (s) => `${Math.round(depositRate(s) * 100)}%`
/** The amount owed, first, with when it is due — what a customer opens a pay link to find out. */
const dueHero = (inv, balance) => {
  const today = todayIso(), due = inv.due_date
  const late = due && due < today ? Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 864e5) : 0
  const when = !due ? '' : late > 0 ? `Was due ${sayDate(due)} · ${late} day${late === 1 ? '' : 's'} late` : due === today ? 'Due today' : `Due ${sayDate(due)}`
  return `<div class="due-hero${late > 0 ? ' late' : ''}"><div class="due-label">Balance due</div><div class="due-amt">${money(balance)}</div>${when ? `<div class="due-when">${esc(when)}</div>` : ''}</div>`
}

// Customer share links carry the shop slug (?s=) so they resolve to the right shop's database.
const sQ = (req) => (req.query.s ? `&s=${encodeURIComponent(req.query.s)}` : '')
const pPage = (fn) => (req, res) => {
  const go = () => { try { return fn(req, res) } catch (e) { console.error('p-page:', e); if (!res.headersSent) res.status(500).send('Error') } }
  if (!AUTH_ENABLED || !req.query.s) return go()   // authed staff are already in tenant context via the gate
  const t = getTenantBySlug(String(req.query.s))
  // Same rule as the embed routes: a suspended shop's public documents close with it. A pay button
  // on one of them would route money into an account the operator has just cut off.
  if (!tenantOpen(t)) return res.status(404).send('Unknown shop')
  // So trustedOrigin() uses the origin this shop's owner signed in on, not whatever Host header a
  // stranger holding a pay link chose — that header became the checkout's return URL.
  if (!req.tenant) req.tenant = t
  return withTenant(t.slug, go)
}

// One customer-portal link per customer, indexing the /p/ links below — see lib/portal-routes.mjs.
const portal = registerPortalRoutes(app,{pPage,page,esc,logoImg,joinDot,token,shareUrl,paymentsReady:(s)=>paymentsReady(s),proofIsCurrent,publicOrigin,wrap})
// Team stores can take payment at checkout (1.40). Everything they need from the payment core is
// handed in, so the store never builds a second money path of its own.
const merchStores = registerMerchRoutes(app,{pPage,page,esc,logoImg,joinDot,publicOrigin,wrap,requireRole,orderLimit:ipLimit(60),authEnabled:AUTH_ENABLED,syncPipeline,
  payments:{ready:(s)=>paymentsReady(s),providerName:(s)=>providerName(s),startCheckout:(s,args)=>startCheckout(s,args),token,checkToken,collectionError,
    notify:(n)=>rtBroadcast('notify',n),invoicePaid:(id,effects)=>{announceInvoicePaid(id,effects);enqueueQbo(id)}}})
registerReportRoutes(app,{requireRole,wrap})
registerQuickbooksRoutes(app,{requireRole,hasRole,wrap,publicOrigin,processQboQueue:(...a)=>processQboQueue(...a),qboConnected:()=>qboConnected(),csvCell:(v)=>csvCell(v),logActivity})

app.get('/p/estimate/:id', pPage((req, res) => {
  const id = +req.params.id
  if (!checkToken('estimate', id, req.query.k)) return res.status(403).send(page('Not found', '<div class="card"><h1>Link expired</h1><p>Ask the shop to resend this estimate.</p></div>'))
  const e = get('SELECT * FROM estimates WHERE id = ?', id)
  if (!e) return res.status(404).send(page('Not found', '<div class="card"><h1>Not found</h1></div>'))
  const c = get('SELECT * FROM contacts WHERE id = ?', e.contact_id)
  const s = getSettings()
  const items = parse(e.items, [])
  // Garment lines carry a `sizes` grid and no `qty`, so the old `(i.qty || 0) * i.unit_price` here
  // rendered every real line as blank Qty / $0.00 while the totals below showed the true amount —
  // the customer got a quote whose line items contradicted its own total. Use the same shared
  // helpers the PDF and the estimate editor use, so all three documents agree.
  const up = getUpcharges()
  const rows = items.map((i) => {
    const extra = lineUpcharge(i, up)
    return `<tr><td><strong>${esc(plainPrintSpec(i.description || ''))}</strong>${i.detail ? `<div class="detail">${esc(plainPrintSpec(i.detail))}</div>` : ''}${i.sizes && sizeTotal(i.sizes) > 0 ? `<div class="detail">${esc(sizeSummary(i.sizes))}</div>` : ''}</td>
    <td class="num">${esc(lineQty(i) || '')}</td><td class="num">${money(i.unit_price)}${extra ? `<div class="detail">+${money(extra)} sizes</div>` : ''}</td><td class="num">${money(lineAmount(i, up))}</td></tr>`
  }).join('')
  const done = e.status === 'approved' || e.status === 'invoiced'
  res.send(page(`Estimate ${esc(e.estimate_number)}`, `<div class="wrap">
    <div class="card">
      <div class="head"><div>${logoImg(s)}<div class="shop">${esc(s.shop_name)}</div><div class="tag">${esc(s.shop_tagline)}</div></div>
        <div class="right"><div class="doc">ESTIMATE</div><div class="num2">${esc(e.estimate_number)}</div></div></div>
      <div class="to">Prepared for <strong>${esc(recipientSnapshot(e).buyer_name)}</strong>${c?.company ? ` · ${esc(c.company)}` : ''}${e.sent_at || e.created_at ? ` · ${esc(sayDate(localDateOf(e.sent_at || e.created_at)))}` : ''}</div>
      ${documentAddresses(e)}
      <table><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="totals"><div><span>Subtotal</span><span>${money(e.subtotal)}</span></div>
        ${Math.abs(Number(e.tax) || 0) > 0.005
          ? `<div><span>Tax (${esc(e.tax_rate ?? s.tax_rate)}%)</span><span>${money(e.tax)}</span></div>`
          : `<div><span>Tax</span><span>${c?.tax_exempt ? 'Exempt (resale)' : money(0)}</span></div>`}
        <div class="grand"><span>Total</span><span>${money(e.total)}</span></div></div>
      ${e.notes ? `<div class="notes"><strong>Notes</strong><p>${esc(e.notes)}</p></div>` : ''}
      <div class="terms">${esc(e.terms_snapshot)}</div>
      ${done ? '<div class="ok">✓ Approved — thank you! The shop has been notified.</div>'
        : `<form method="POST" action="/p/estimate/${id}/approve?k=${req.query.k}${sQ(req)}">
             <button class="btn">Approve this estimate</button>
             <button type="button" class="btn ghost" onclick="window.print()">Print / Save PDF</button>
           </form>
           ${req.query.asked ? '<div class="ok">✓ Sent. The shop has your message and will get back to you.</div>'
             : `<details class="ask"><summary>Question, or need something changed?</summary>
             <form method="POST" action="/p/estimate/${id}/question?k=${req.query.k}${sQ(req)}">
               <label for="ask-msg">Tell ${esc(s.shop_name)} what you need — sizes, quantities, colors, dates.</label>
               <textarea id="ask-msg" name="message" required maxlength="2000" rows="4"></textarea>
               <button class="btn ghost">Send to the shop</button>
             </form></details>`}`}
    </div><div class="foot">${shopFoot()}</div>${portal.allOrdersLink(e.contact_id)}</div>`))
}))

/**
 * "Request changes" for a quote. The page had exactly one thing a customer could do — approve —
 * so anyone who needed 60 instead of 48, or a different delivery date, had to find the shop's
 * email somewhere else and start a thread the quote knew nothing about. This lands their words on
 * the customer's own conversation, unread, where the shop already answers messages.
 */
app.post('/p/estimate/:id/question', ipLimit(10, 'That is a lot of messages. Please call or email the shop instead.'), express.urlencoded({ extended: false, limit: '16kb' }), pPage((req, res) => {
  const id = +req.params.id
  if (!checkToken('estimate', id, req.query.k)) return res.status(403).send('Forbidden')
  const e = get('SELECT * FROM estimates WHERE id = ?', id)
  if (!e) return res.status(404).send('Not found')
  const text = String(req.body?.message || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, 2000)
  const back = `/p/estimate/${id}?k=${req.query.k}${sQ(req)}`
  if (!text) return res.redirect(back)
  const c = get('SELECT name FROM contacts WHERE id = ?', e.contact_id)
  recordMessage({ contact_id: e.contact_id, direction: 'in', channel: 'email', subject: `Question about ${e.estimate_number}`, body: text, kind: 'estimate_question' })
  logActivity('estimate', `${c?.name || 'Customer'} asked about ${e.estimate_number}: ${text.slice(0, 140)}`, { contact_id: e.contact_id })
  fireAuto('conversation.received', { contact: get('SELECT * FROM contacts WHERE id = ?', e.contact_id), estimate: e, message: text })
  res.redirect(`${back}&asked=1`)
}))

app.post('/p/estimate/:id/approve', express.urlencoded({ extended: false }), pPage((req, res) => {
  const id = +req.params.id
  if (!checkToken('estimate', id, req.query.k)) return res.status(403).send('Forbidden')
  const e = get('SELECT * FROM estimates WHERE id = ?', id)
  if (!e) return res.status(404).send('Not found')
  // Approve once. Its sibling /p/art/:id/decide has had exactly this guard, for exactly this
  // reason, since it was written — and this route did not. An estimate link gets forwarded around
  // a purchasing department and re-opened for weeks, and without a guard every re-POST re-stamped
  // approved_at, wrote another "APPROVED" line on the customer's timeline, and re-fired
  // estimate.approved: 50 unauthenticated POSTs in 277ms produced 50 real customer emails out of
  // the shop's own SMTP and 50 webhook deliveries. Event-triggered automations have no dedupe of
  // their own — only the timed path does — so this was the whole brake.
  if (e.status === 'approved' || e.status === 'invoiced') return res.redirect(`/p/estimate/${id}?k=${req.query.k}${sQ(req)}`)
  tx(() => {
    run(`UPDATE estimates SET status='approved', approved_at=? WHERE id=?`, now(), id)
    recordEstimateApproval(get('SELECT * FROM estimates WHERE id=?',id), { source: 'customer_link', actor: get('SELECT name FROM contacts WHERE id=?',e.contact_id)?.name })
  })
  const c = get('SELECT name FROM contacts WHERE id = ?', e.contact_id)
  logActivity('estimate', `Estimate ${e.estimate_number} APPROVED by ${c?.name || 'customer'} online`, { contact_id: e.contact_id })
  fireAuto('estimate.approved', { estimate: get('SELECT * FROM estimates WHERE id = ?', id), contact: get('SELECT * FROM contacts WHERE id = ?', e.contact_id), total: e.total })
  syncPipeline(get('SELECT * FROM estimates WHERE id = ?', id), 'approved')
  res.redirect(`/p/estimate/${id}?k=${req.query.k}${sQ(req)}`)
}))

/* ---- online payment: deposit or balance, on the SHOP's own Stripe ---- */

const reversalInFlight=new Map()
function reconcileReversal(provider,id) {
  const key=`${curSlug()}:${provider}:${id}`,prior=reversalInFlight.get(key) || Promise.resolve()
  const task=prior.catch(()=>{}).then(()=>reconcileReversalInner(provider,id))
  reversalInFlight.set(key,task)
  return task.finally(()=>{if(reversalInFlight.get(key)===task)reversalInFlight.delete(key)})
}
async function reconcileReversalInner(provider,id) {
  const settings=getSettings()
  let data,session,attempt,parentId
  if(provider==='stripe') {
    data=await retrieveStripeRefund({settings,id})
    if(data.unrelated)return {ignored:true}
    session=data.session;parentId=session.id
    if(String(session.metadata?.slug ?? "")!==curSlug())return {ignored:true}
    if(!session.paid || data.currency!==session.currency)throw new Error('Refund cannot be matched to a paid checkout in the same currency')
    attempt=session.metadata.checkout_ref?paymentAttempt(session.metadata.checkout_ref):attemptBySession('stripe',parentId)
    if(!attempt) {
      // Legacy shop payments predate persisted attempts. Verify the provider's original invoice
      // metadata and create a local mapping; never match by a browser-supplied invoice number.
      const inv=get('SELECT * FROM invoices WHERE id=?',Number(session.metadata.invoice)||0)
      if(!inv)return {ignored:true}
      if(session.metadata.checkout_ref)throw new Error('Original checkout record is missing')
      const reference='legacy-'+crypto.createHash('sha256').update(parentId).digest('hex').slice(0,32)
      run('INSERT OR IGNORE INTO payment_attempts(reference,provider,invoice_id,amount_cents,currency,kind,session_id,is_test,created_at) VALUES (?,?,?,?,?,?,?,?,?)',reference,'stripe',inv.id,session.amountCents,session.currency,session.metadata.kind||'balance',parentId,session.test?1:0,now())
      attempt=paymentAttempt(reference)
    }
  } else if(provider==='authorize_net') {
    const r=await retrieveAuthorizeTransaction({settings,transactionId:id})
    const refund=r.transactionType==='refundTransaction'
    if(!refund && !(r.status==='voided' && ['authCaptureTransaction','priorAuthCaptureTransaction','captureOnlyTransaction'].includes(r.transactionType))) throw new Error('Transaction is not a refund or captured-payment void')
    const parent=refund?await retrieveAuthorizeTransaction({settings,transactionId:r.originalTransactionId}):r
    parentId=parent.transactionId;session=parent
    attempt=paymentAttempt(parent.reference)
    if(!attempt)return {ignored:true}
    const states=refund?['refundPendingSettlement','refundSettledSuccessfully','voided','declined','settlementError']:['voided']
    if(!states.includes(r.status))throw new Error('Refund state needs manual reconciliation')
    if(refund && !parent.paid)throw new Error('Original refund payment cannot be verified')
    const applied=refund?['refundPendingSettlement','refundSettledSuccessfully'].includes(r.status):true
    data={id,kind:refund?'refund':'void',amountCents:r.amountCents,status:r.status,appliedCents:applied?r.amountCents:0,currency:r.currency}
  } else throw new Error('Unknown payment provider')
  if(attempt.provider!==provider || session.currency!==attempt.currency || data.currency!==attempt.currency || currencyCode(settings.currency)!==attempt.currency || session.amountCents!==attempt.amount_cents || !!session.test!==!!attempt.is_test) throw new Error('Payment amount, currency, provider or test mode differs from the original checkout')
  if(provider==='stripe' && (attempt.session_id!==parentId || (session.metadata.checkout_ref && session.metadata.checkout_ref!==attempt.reference)))throw new Error('Refund belongs to another checkout')
  if(provider==='authorize_net' && (session.reference!==attempt.reference || (attempt.transaction_id && attempt.transaction_id!==parentId)))throw new Error('Refund belongs to another transaction')
  return tx(()=>{
    attempt=paymentAttempt(attempt.reference)
    const previous=get('SELECT * FROM payment_reversals WHERE provider=? AND provider_id=?',provider,id)
    if(previous && previous.attempt_ref===attempt.reference && previous.kind===data.kind && previous.amount_cents===data.amountCents && previous.status===data.status && previous.applied_cents===(attempt.is_test?0:data.appliedCents)) return {ok:true,duplicate:true,test:!!attempt.is_test,invoice_id:attempt.invoice_id}
    // A refund of a team-store payment that has not reached an invoice yet flags the order and
    // its store. Once the prepayment is posted the attempt carries invoice_id and the ordinary
    // path below applies.
    if(!attempt.is_test && attempt.store_order_id && !attempt.invoice_id)
      return {ok:true,...merchStores.orderReversal({provider,id,kind:data.kind,attempt,amountCents:data.amountCents,status:data.status,appliedCents:data.appliedCents})}
    if(!attempt.is_test) {
      const inv=invoiceForAttempt(attempt)
      attempt={...attempt,invoice_id:inv.id}
      run('UPDATE invoices SET payment_review=? WHERE id=?','Payment reversal received; review required.',inv.id)
      const ledgerId=provider==='stripe'?parentId:`anet_${parentId}`
      recordStripePayment(inv,{...session,provider:provider==='stripe'?'Stripe':'Authorize.net'},ledgerId,attempt.kind,[])
      completeAttempt(attempt.reference,parentId,inv.id)
    }
    const result=recordReversal({provider,id,kind:data.kind,attempt,amountCents:data.amountCents,status:data.status,appliedCents:data.appliedCents})
    return {ok:true,...result}
  })
}

function runPaymentEffects(effects) {
  for (const effect of effects) { try { effect() } catch(e) { console.error('payment follow-up:',e.message) } }
}
/**
 * A customer who pays for an order online has said yes to it. Until 1.39 the invoice this creates
 * from a website (gang-sheet) order was the ONLY thing it created: the estimate stayed 'sent', no
 * job reached the board, the deal sat in the open forecast, and Convert then refused with "Already
 * invoiced" — a paid order with no route into production. Creating the invoice here now does what
 * Convert does, in the caller's transaction: approve the estimate, date the invoice, open (or
 * adopt) the job. Announcements go on `effects`, which run after the transaction commits.
 */
function openJobForPaidEstimate(e, invId) {
  const prior = get("SELECT * FROM jobs WHERE estimate_id = ? AND invoice_id IS NULL ORDER BY (status = 'active') DESC, id LIMIT 1", e.id)
  if (prior) { run('UPDATE jobs SET invoice_id=?, updated_at=? WHERE id=?', invId, now(), prior.id); return prior.id }
  if (get('SELECT id FROM jobs WHERE estimate_id=? AND invoice_id=?', e.id, invId)) return null
  const items = parse(e.items, [])
  const sizes = rollupSizes(items), lines = garmentLines(items)
  const qty = items.reduce((s, i) => s + lineQty(i), 0)
  const sched = jobScheduleFromEstimate(e, {})
  const decoLine = items.find((i) => i.sizes && (i.decoration || i.matrix?.name)) || items.find((i) => i.decoration || i.matrix?.name)
  const garmentText = (items.find((i) => i.sizes)?.description || items[0]?.description || '').split('—')[0].trim()
  const title = items[0]?.description || `Order for ${get('SELECT name FROM contacts WHERE id=?', e.contact_id)?.name || 'customer'}`
  return Number(run('INSERT INTO jobs (contact_id, estimate_id, invoice_id, job_number, title, status, stage, decoration, garment, sizes, line_sizes, quantities, due_date, turnaround_days, rush, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    e.contact_id, e.id, invId, nextJobNumber(), title, 'active', 'new', decoLine?.decoration || decoLine?.matrix?.name || 'Screen Print', garmentText || null,
    JSON.stringify(sizes), JSON.stringify(lines), sizeSummary(sizes) || `${qty} pcs`,
    sched.due_date, sched.turnaround_days, sched.rush, e.notes || '', now(), now()).lastInsertRowid)
}
function invoiceForAttempt(attempt, effects) {
  let inv=attempt.invoice_id ? get('SELECT * FROM invoices WHERE id=?',attempt.invoice_id) : null
  if(!inv && attempt.estimate_id) {
    const e=get('SELECT * FROM estimates WHERE id=?',attempt.estimate_id)
    if(!e) throw new Error('Original estimate is unavailable; reconcile this payment manually')
    inv=get("SELECT * FROM invoices WHERE estimate_id=? ORDER BY (status='void'),id DESC LIMIT 1",e.id)
    if(!inv) {
    const id=Number(run('INSERT INTO invoices (estimate_id,contact_id,invoice_number,status,amount_due,due_date,created_at) VALUES (?,?,?,?,?,?,?)',e.id,e.contact_id,nextInvoiceNumber(),'unpaid',e.total,todayIso(),now()).lastInsertRowid)
    syncInvoiceStatus(id) // derived, like every invoice status: a $0 order is not 'unpaid'
    inv=get('SELECT * FROM invoices WHERE id=?',id)
    const wasApproved = e.status === 'approved' || e.status === 'invoiced'
    run(`UPDATE estimates SET status='approved', approved_at=COALESCE(approved_at,?), sent_at=COALESCE(sent_at,?) WHERE id=?`, now(), now(), e.id)
    recordEstimateApproval(get('SELECT * FROM estimates WHERE id=?',e.id), { source: wasApproved ? 'legacy_record' : 'customer_payment', actor: get('SELECT name FROM contacts WHERE id=?',e.contact_id)?.name })
    const jobId = openJobForPaidEstimate(e, id)
    // If this estimate is a team store's, its members' prepaid orders belong on the invoice too.
    try { merchStores.applyPrepayments(id, Array.isArray(effects) ? effects : []) } catch (err) { console.error('store prepayments:', err.message) }
    if (Array.isArray(effects)) effects.push(() => {
      const fresh = get('SELECT * FROM estimates WHERE id=?', e.id)
      logActivity('invoice', `Estimate ${e.estimate_number} paid online — invoice ${inv.invoice_number}${jobId ? ', job opened on the board' : ''}`, { contact_id: e.contact_id, job_id: jobId || undefined })
      if (!wasApproved) fireAuto('estimate.approved', { estimate: fresh, contact: get('SELECT * FROM contacts WHERE id = ?', e.contact_id), total: e.total })
      syncPipeline(fresh, 'approved')
    })
    }
  }
  if(!inv) throw new Error('Invoice unavailable; reconcile this payment manually')
  return inv
}

function reconcileCheckout(attempt,session,transactionId,account) {
  if (!session.paid) return {pending:true}
  const c=paymentCollection(attempt.reference)
  // Account, tenant, reference and environment must belong here before storing any receipt.
  if(c && (c.account_id!==account?.account_id || !!c.is_test!==!!account?.is_test || (c.destination||null)!==(account?.destination||null))) throw collectionError('collection_account')
  if(attempt.provider!=='authorize_net' && (String(session.metadata?.slug ?? "")!==curSlug() || (session.metadata?.checkout_ref && session.metadata.checkout_ref!==attempt.reference))) throw collectionError('collection_account')
  if(attempt.provider==='authorize_net' && session.reference!==attempt.reference) throw collectionError('collection_account')
  if(!!session.test!==!!attempt.is_test) throw collectionError('collection_account')
  const receipt=account?receiveCollectionPayment({attempt,provider:attempt.provider,account,session,transactionId}):null
  const effects=[]
  try {
    const result=tx(() => {
      attempt=paymentAttempt(attempt.reference)
      if(!attempt) throw collectionError('collection_review')
      verifyCollectionPayment(attempt,session,account)
      if(attempt.provider!=='authorize_net' && !attempt.session_id) run('UPDATE payment_attempts SET session_id=? WHERE reference=?',transactionId,attempt.reference)
      if(session.currency!==attempt.currency || currencyCode(getSettings().currency)!==attempt.currency || session.amountCents!==attempt.amount_cents) throw collectionError('collection_review')
      if(attempt.provider!=='authorize_net' && attempt.session_id && attempt.session_id!==transactionId) throw collectionError('collection_account')
      if(receipt && ['applied','applied_review','reviewed','test'].includes(get('SELECT state FROM payment_collection_receipts WHERE id=?',receipt.id)?.state)) return {duplicate:true,test:!!attempt.is_test}
      const alreadyPaid=['paid','test_paid'].includes(attempt.status),extra=alreadyPaid && attempt.transaction_id!==transactionId
      if(alreadyPaid && !extra) {
        if(receipt) markCollectionReceipt(receipt.id,{invoiceId:attempt.invoice_id,state:attempt.is_test?'test':'applied'})
        finishCollection(attempt.reference,attempt.is_test?'test_paid':'paid')
        return {duplicate:true,test:!!attempt.is_test}
      }
      if(attempt.is_test) {
        if(!extra) completeAttempt(attempt.reference,transactionId,attempt.invoice_id,true)
        finishCollection(attempt.reference,'test_paid')
        if(receipt) markCollectionReceipt(receipt.id,{invoiceId:attempt.invoice_id,state:'test'})
        return {test:true}
      }
      // A team-store order: there is no invoice to post to yet. The order is marked paid and the
      // money waits on it until the store's single invoice is raised (merchStores.applyPrepayments)
      // — unless that invoice already exists, in which case it is posted now. No job is opened
      // per member; production starts from the store's one estimate.
      if(attempt.store_order_id && !attempt.invoice_id) {
        const done=merchStores.orderPaid({attempt,session,transactionId,extra,effects})
        if(!extra) completeAttempt(attempt.reference,transactionId,null)
        finishCollection(attempt.reference)
        if(done.invoice_id && !extra) merchStores.applyPrepayments(done.invoice_id,effects)
        if(receipt) markCollectionReceipt(receipt.id,{invoiceId:done.invoice_id,state:done.review?'applied_review':'applied',reason:done.review})
        return {store_order:done.order_id,review:!!done.review}
      }
      let changed=false
      if(c) {
        const snapshot=JSON.parse(c.snapshot)
        if(!attempt.invoice_id) {
          const current=get('SELECT * FROM estimates WHERE id=?',attempt.estimate_id)
          if(!current || current.commercial_revision!==snapshot.estimate?.commercial_revision || current.total!==snapshot.estimate?.total || current.contact_id!==snapshot.estimate?.contact_id) throw collectionError('collection_changed')
        } else changed=c.snapshot!==JSON.stringify(collectionSnapshot({invoiceId:attempt.invoice_id,estimateId:attempt.estimate_id,currency:attempt.currency}))
      }
      const inv=invoiceForAttempt(attempt,effects)
      const review=extra || changed || inv.status==='void' || session.amountCents>Math.round(roundMoney(inv.amount_due-inv.amount_paid)*100)
      if(review) {
        run('UPDATE invoices SET payment_review=? WHERE id=?','Verified money arrived after the invoice or checkout changed. Review all receipts and the remaining balance before collecting again.',inv.id)
        run('UPDATE email_log SET payment_stale=1 WHERE invoice_id=? AND delivered=0',inv.id)
      }
      // Close the reservation in the same transaction before amount_paid changes. A manual
      // payment while it remains open instead triggers the durable collection-review hold.
      if(!extra) completeAttempt(attempt.reference,transactionId,inv.id)
      finishCollection(attempt.reference)
      const id=attempt.provider==='authorize_net'?`anet_${transactionId}`:transactionId
      const updated=recordStripePayment(get('SELECT * FROM invoices WHERE id=?',inv.id),{...session,provider:attempt.provider==='authorize_net'?'Authorize.net':'Stripe'},id,attempt.kind,effects)
      if(receipt) markCollectionReceipt(receipt.id,{invoiceId:inv.id,state:review?'applied_review':'applied',reason:review?'Full verified amount was recorded. Review the additional or changed payment before resuming collections.':null})
      return {invoice:updated,review}
    })
    runPaymentEffects(effects)
    return result
  } catch(error) {
    if(receipt) holdCollectionReceipt(receipt)
    throw error
  }
}

function collectionClient(settings,provider) {
  const p=provider || (isLite?'stripe_connect':paymentProvider(settings))
  return p==='authorize_net'?createAuthorizeCollectionClient(settings):p==='stripe_connect'?createConnectedCollectionClient(settings):createStripeCollectionClient(settings)
}
async function paymentEvidence(provider,transactionId) {
  const client=collectionClient(getSettings(),provider),account=await client.account()
  const session=provider==='authorize_net'?await client.retrieveTransaction(transactionId):await client.retrieve(transactionId)
  if(!client.matchesSettings(getSettings())) throw collectionError('collection_account')
  return {session,account}
}
function acceptPaymentEvidence(provider,session,account,transactionId) {
  const ref=provider==='authorize_net'?session.reference:session.metadata?.checkout_ref
  if(provider!=='authorize_net' && String(session.metadata?.slug ?? "")!==curSlug()) throw collectionError('collection_account')
  const a=ref?paymentAttempt(ref):attemptBySession(provider,transactionId)
  if(a) {
    if(a.provider!==provider) throw collectionError('collection_account')
    return reconcileCheckout(a,session,transactionId,account)
  }
  if(ref || session.metadata?.collection_version) {
    if(session.paid) {
      const iid=provider==='authorize_net'?null:Number(session.metadata?.invoice)||null
      const inv=iid?get('SELECT id FROM invoices WHERE id=?',iid):null
      const r=receiveCollectionPayment({attempt:inv?{reference:ref,invoice_id:inv.id}:null,reference:ref,provider,account,session,transactionId})
      holdCollectionReceipt(r,'A verified payment has no matching checkout record. The shop must reconcile it before collecting again.')
    }
    throw collectionError('collection_review')
  }
  // A genuine pre-receipt Stripe session retains the historical metadata path. A modern
  // checkout reference can never fall through here simply because its local row is missing.
  if(provider!=='authorize_net' && session.paid && !session.test && session.currency===currencyCode(getSettings().currency)) {
    const inv=get('SELECT * FROM invoices WHERE id=?',Number(session.metadata?.invoice)||0)
    if(inv) return {invoice:recordStripePayment(inv,session,transactionId,session.metadata.kind)}
  }
  return {pending:true}
}

/** Record a confirmed Stripe payment against an invoice, idempotently (session id can't double-post). */
function recordStripePayment(inv, session, sessionId, kind, effects=null) {
  if (session.test) return inv
  if (!effects) {
    const followups=[]
    const result=tx(() => recordStripePayment(inv,session,sessionId,kind,followups))
    runPaymentEffects(followups)
    return result
  }
  inv=get('SELECT * FROM invoices WHERE id=?',inv.id)
  if(!inv) throw new Error('Invoice unavailable')
  if(!Number.isSafeInteger(session.amountCents) || session.amountCents<=0) throw new Error('Invalid payment amount')
  const gateway=session.provider || 'Stripe'
  const existing=get('SELECT invoice_id FROM payments WHERE stripe_session = ?',sessionId)
  if(existing && existing.invoice_id!==inv.id) throw new Error('Payment is already recorded on another invoice')
  if(existing) return syncInvoiceStatus(inv.id)
  // The pay page and the checkout route both refuse a voided invoice now, so the only way to land
  // here is a session that was already open when the shop voided it. That money is real and sitting
  // at Stripe: record it so it is visible, keep the invoice void, and say plainly that it needs
  // refunding. Swallowing it silently is how a customer ends up out of pocket with nothing on file.
  const live = get('SELECT status FROM invoices WHERE id = ?', inv.id)
  if (live?.status === 'void') {
    const arrived = round2((Number(session.amountCents) || 0) / 100)
    run('INSERT INTO payments (invoice_id, amount, method, note, stripe_session, created_at) VALUES (?,?,?,?,?,?)',
      inv.id, arrived, 'card', `Payment arrived AFTER ${inv.invoice_number} was voided — refund at ${gateway}`, sessionId, now())
    enqueueQbo(inv.id)
    logActivity('payment', `${money(arrived)} arrived by card on VOIDED ${inv.invoice_number} — refund it at ${gateway}`, { contact_id: inv.contact_id })
    return syncInvoiceStatus(inv.id)
  }
  const paid = round2((Number(session.amountCents) || 0) / 100)
  const fresh = get('SELECT amount_due, amount_paid FROM invoices WHERE id = ?', inv.id)
  const bal = roundMoney((fresh?.amount_due || 0) - (fresh?.amount_paid || 0))
  // This used to clamp to the remaining balance and DROP the difference: `Math.min(paid, bal)`,
  // then `if (!(amount > 0)) return` — so a customer with the deposit link open in one tab and the
  // balance link in another paid $9,450 on a $6,300 invoice, the shop recorded $6,300, and the
  // remaining $3,150 existed nowhere but at Stripe. At an already-zero balance the whole payment
  // vanished: no payment row, no activity, no notification, and the customer was shown
  // "your payment went through / Balance $0.00". The card really was charged.
  //
  // Record what ARRIVED. The void branch a dozen lines above already takes exactly this position:
  // money that reached Stripe is real, and the shop cannot refund what it was never told about.
  // The invoice going past 100% paid is a true state the shop has to resolve, not one to hide —
  // A/R aging filters on a positive balance so an overpaid invoice drops out of it cleanly.
  if (!(paid > 0)) return syncInvoiceStatus(inv.id)
  const over = Math.max(0, round2(paid - Math.max(0, bal)))
  const label = `Online ${kind === 'deposit' ? 'deposit' : 'payment'} (${gateway})`
  run('INSERT INTO payments (invoice_id, amount, method, note, stripe_session, created_at) VALUES (?,?,?,?,?,?)',
    inv.id, paid, 'card', over > 0.005 ? `${label} — ${money(over)} MORE than the balance owed; refund the difference at ${gateway}` : label, sessionId, now())
  const amount = paid
  const updated = syncInvoiceStatus(inv.id)
  logActivity('payment', `Online ${money(amount)} on ${inv.invoice_number} (card)`, { contact_id: inv.contact_id })
  if (over > 0.005) {
    // Loud, and on the customer's own timeline, because the shop has to act on it at Stripe.
    logActivity('payment', `${money(over)} OVERPAID on ${inv.invoice_number} — refund the difference at ${gateway}`, { contact_id: inv.contact_id })
    effects.push(() => rtBroadcast('notify', { title: 'Overpayment — refund needed', body: `${money(over)} more than owed on ${inv.invoice_number}` }))
  }
  announceInvoicePaid(inv.id, effects)
  enqueueQbo(inv.id) // online money in — queue the books update alongside the manual path
  effects.push(() => rtBroadcast('notify', { title: 'Payment received', body: `${money(amount)} on ${inv.invoice_number}` }))
  return updated
}

app.get('/p/checkout/:reference', pPage((req,res) => {
  const a=paymentAttempt(req.params.reference)
  if(!a || a.provider!=='authorize_net' || !a.checkout_token || a.status!=='pending' || Date.now()-Date.parse(a.created_at+'Z') > 14*60*1000) return res.status(410).send(page('Checkout expired','<div class="wrap"><div class="card"><h1>Checkout expired</h1><p>Return to your invoice for a new payment link.</p></div></div>'))
  const c=paymentCollection(a.reference)
  if(c && c.snapshot!==JSON.stringify(collectionSnapshot({invoiceId:a.invoice_id,estimateId:a.estimate_id,storeOrderId:a.store_order_id,currency:currencyCode(getSettings().currency)}))) return res.status(409).send(page('Payment under review','<div class="wrap"><div class="card"><h1>Payment under review</h1><p>The invoice changed. Do not open another payment form; ask the shop to check this checkout.</p></div></div>'))
  if(!['https://accept.authorize.net/payment/payment','https://test.authorize.net/payment/payment'].includes(a.checkout_url)) return res.status(500).send('Invalid checkout destination')
  res.setHeader('Content-Security-Policy',String(res.getHeader('Content-Security-Policy')).replace("form-action 'self'", "form-action 'self' https://accept.authorize.net https://test.authorize.net"))
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer')
  res.send(page('Secure checkout',`<div class="wrap"><div class="card"><h1>Continue to secure payment</h1><p>Your card details are entered on Authorize.net.</p><form id="gateway-form" method="POST" action="${a.checkout_url}"><input type="hidden" name="token" value="${esc(a.checkout_token)}"><button class="btn">Continue to Authorize.net</button></form></div></div><script>document.getElementById('gateway-form').submit()</script>`))
}))
app.get('/p/checkout/:reference/return', pPage(async (req,res) => {
  const a=paymentAttempt(req.params.reference)
  if(!a) return res.status(404).send('Checkout not found')
  if(req.query.session_id && ['stripe','stripe_connect'].includes(a.provider)) {
    try {
      const {session,account}=await paymentEvidence(a.provider,String(req.query.session_id))
      if(session.metadata?.checkout_ref!==a.reference) throw collectionError('collection_account')
      acceptPaymentEvidence(a.provider,session,account,String(req.query.session_id))
    } catch(e) { failAttempt(a.reference,e.message) }
  }
  const fresh=paymentAttempt(a.reference), paid=fresh.status==='paid'
  res.setHeader('Cache-Control','no-store')
  // A team-store order has its own page, which says paid / not finished / refunded for itself.
  if(fresh.store_order_id) { const back=merchStores.orderReturnPath(fresh.store_order_id); if(back) return res.redirect(303,back) }
  if(get('SELECT 1 FROM payment_reversals WHERE attempt_ref=? AND is_test=0',a.reference)) return res.send(page('Payment updated','<div class="wrap"><div class="card"><h1>Payment updated</h1><p>A refund or payment change has been recorded. Do not pay again from this checkout. Contact the shop for your current invoice and refund status.</p></div></div>'))
  if(fresh.status==='test_paid') return res.type('html').send(page('Test payment complete','<div class="wrap"><div class="card"><h1>Test payment complete</h1><p>No real money was collected. The invoice balance and production status have not changed.</p></div></div>'))
  res.setHeader('Cache-Control','no-store')
  res.send(page(paid ? 'Payment received' : 'Payment confirmation',`<div class="wrap"><div class="card"><h1>${paid ? 'Payment received' : 'Waiting for payment confirmation'}</h1><p>${paid ? 'Your payment has been recorded. Thank you.' : 'We are checking with your payment provider. If your card was charged, do not pay again. Refresh this page in a moment or contact the shop.'}</p>${!paid ? '<button class="btn" onclick="location.reload()">Check again</button>' : ''}</div></div>`))
}))

function paymentChoice(inv,settings) {
  const data=Buffer.from(JSON.stringify({id:inv.id,slug:curSlug(),hash:collectionSnapshotHash(collectionSnapshot({invoiceId:inv.id,currency:currencyCode(settings.currency)})),expires:Date.now()+30*60000})).toString('base64url')
  return data+'.'+crypto.createHmac('sha256',SECRET).update('invoice-choice:'+data).digest('hex')
}
function validPaymentChoice(token,inv,settings) {
  if(typeof token!=='string' || token.length>1000)return false
  const [data,sig,...rest]=token.split('.')
  if(rest.length || !/^[a-f0-9]{64}$/.test(sig||''))return false
  const expected=crypto.createHmac('sha256',SECRET).update('invoice-choice:'+data).digest()
  if(!crypto.timingSafeEqual(expected,Buffer.from(sig,'hex')))return false
  try {
    const value=JSON.parse(Buffer.from(data,'base64url').toString())
    return value.id===inv.id && value.slug===curSlug() && Number.isSafeInteger(value.expires) && value.expires>Date.now()
      && value.hash===collectionSnapshotHash(collectionSnapshot({invoiceId:inv.id,currency:currencyCode(settings.currency)}))
  } catch {return false}
}

app.get('/p/pay/:id', pPage(async (req, res) => {
  const id = +req.params.id
  if (!checkToken('pay', id, req.query.k)) return res.status(403).send(page('Link expired', '<div class="wrap"><div class="card"><h1>Link expired</h1><p>Ask the shop to resend your payment link.</p></div></div>'))
  const inv = get('SELECT * FROM invoices WHERE id = ?', id)
  if (!inv) return res.status(404).send(page('Not found', '<div class="wrap"><div class="card"><h1>Not found</h1></div></div>'))
  if(inv.payment_review) return res.status(409).send(page('Payment under review','<div class="wrap"><div class="card"><h1>Payment under review</h1><p>The shop is reviewing a refund or payment change. Do not pay again; contact the shop for the updated invoice.</p></div></div>'))
  const s = escView(getSettings())
  const c = get('SELECT * FROM contacts WHERE id = ?', inv.contact_id)

  // The customer may still be holding a payment link that was emailed before the shop voided the
  // invoice. Without this the page cheerfully showed the old balance and a Pay button, and every
  // click opened a NEW Stripe session — so the same cancelled invoice could be paid over and over,
  // each charge real and none of them visible on the invoice.
  if (inv.status === 'void') {
    return res.send(page('Invoice cancelled', `<div class="wrap"><div class="card">
      <div class="head"><div>${logoImg(s)}<div class="shop">${s.shop_name}</div><div class="tag">${s.shop_tagline}</div></div><div class="right"><div class="doc">CANCELLED</div><div class="num2">${esc(inv.invoice_number)}</div></div></div>
      <h1>This invoice was cancelled</h1>
      <p>Nothing is owed on ${esc(inv.invoice_number)} and it can no longer be paid. If you were expecting to pay for this order, please contact us and we will send you a current invoice.</p>
    </div><div class="foot">${joinDot(s.shop_name, s.shop_phone, s.shop_email)}</div></div>`))
  }

  // Returning from Stripe → confirm the session actually paid, then record it (idempotent).
  //
  // The confirm used to be wrapped in a bare try/catch and the success page rendered regardless, so
  // a thrown confirm — a rejected key, a network blip, Stripe being slow — printed "✓ Thank you,
  // your payment went through" to a customer whose card HAD been charged (Stripe only redirects
  // here after charging) while amount_paid never moved. It then offered a "Pay the remaining"
  // button, which is how the same balance gets paid twice. Say which of the three things happened.
  if (req.query.session_id) {
    let outcome = 'unconfirmed'
    try {
      const gateway=isLite?'stripe_connect':'stripe'
      const {session,account}=await paymentEvidence(gateway,String(req.query.session_id))
      // The session has to belong to THIS shop, and metadata.invoice is not enough to say so.
      //
      // In lite edition every shop is a Connect Express account on ONE platform Stripe key, so
      // confirmSession() drops the shop's settings entirely and calls retrieveConnectedSession —
      // a platform-level GET that hands back ANY session on the install, whoever created it. And
      // invoice ids are per-tenant ROWIDs, so `metadata.invoice === '7'` is true at seven
      // different shops. Anyone holding a paid session id could open another shop's pay link with
      // it and have that shop's invoice marked paid in full: a real payments row, the invoice
      // flipped, the order advanced, invoice.paid fired, the books queued and "Payment received"
      // broadcast to the floor — for money that went somewhere else.
      //
      // startCheckout has stamped `slug: curSlug()` into the metadata since 1.0.0. Read it back.
      // Nothing about what we send to Stripe or infer from it changes; this is our own field.
      const forThisShop = String(session.metadata?.slug ?? '') === curSlug()
      if (session.paid && !session.test && forThisShop && String(session.metadata?.invoice) === String(id) && session.currency===currencyCode(s.currency)) {
        const verified=acceptPaymentEvidence(gateway,session,account,String(req.query.session_id))
        outcome = verified.invoice || verified.duplicate ? 'paid' : 'unconfirmed'
      } else if (session.paid && (!forThisShop || String(session.metadata?.invoice)!==String(id) || session.test || session.currency!==currencyCode(s.currency))) {
        // Deliberately NOT 'not_paid': that branch tells the customer nothing was charged and
        // offers them a Pay again button. This session really did pay something, somewhere else.
        console.error('pay-confirm: session belongs to another shop', String(session.metadata?.slug || '(none)'), '≠', curSlug())
        logActivity('payment', `A payment link for ${inv.invoice_number} was opened with a Stripe session belonging to another shop — nothing was recorded`, { contact_id: inv.contact_id })
      } else {
        outcome = 'not_paid'
      }
    } catch (e) {
      console.error('pay-confirm:', e.message)
      // Loud, because the money may be real and only the shop can reconcile it.
      logActivity('payment', `Could not confirm a card payment on ${inv.invoice_number} — check Stripe for session ${String(req.query.session_id).slice(0, 40)}`, { contact_id: inv.contact_id })
    }
    const fresh = get('SELECT * FROM invoices WHERE id = ?', id)
    const bal = roundMoney(fresh.amount_due - fresh.amount_paid)
    const headline = outcome === 'paid'
      ? '<div class="ok">✓ Thank you — your payment went through.</div>'
      : outcome === 'not_paid'
        ? `<div class="ok">This payment was not completed. Nothing has been charged — you can try again below.</div>`
        : `<div class="ok">We could not confirm this payment just yet. <strong>Do not pay again.</strong> If your card was charged, the shop must verify the payment before applying it to ${esc(fresh.invoice_number)}; ${esc(s.shop_name)} has been notified and will be in touch.</div>`
    // Only invite another payment when we KNOW the first one did not happen. Offering it after a
    // failed confirm is exactly how a customer pays the same balance twice.
    const offerPay = bal > 0 && outcome === 'not_paid'
    return res.send(page(outcome === 'paid' ? 'Payment received' : 'Payment status', `<div class="wrap"><div class="card">
      <div class="head"><div>${logoImg(s)}<div class="shop">${s.shop_name}</div><div class="tag">${s.shop_tagline}</div></div><div class="right"><div class="doc">${outcome === 'paid' ? 'RECEIPT' : 'INVOICE'}</div><div class="num2">${fresh.invoice_number}</div></div></div>
      ${headline}
      <div class="totals"><div><span>Invoice total</span><span>${money(fresh.amount_due)}</span></div>
        <div><span>Paid</span><span>${money(fresh.amount_paid)}</span></div>
        <div class="grand"><span>${bal > 0 ? 'Remaining balance' : 'Balance'}</span><span>${money(bal)}</span></div></div>
      ${offerPay ? `<form method="GET" action="/p/pay/${id}"><input type="hidden" name="k" value="${req.query.k}">${req.query.s ? `<input type="hidden" name="s" value="${esc(req.query.s)}">` : ''}<button class="btn">Pay the remaining ${money(bal)}</button></form>` : ''}
    </div><div class="foot">${joinDot(s.shop_name, s.shop_phone, s.shop_email)}</div></div>`))
  }

  const balance = roundMoney(inv.amount_due - inv.amount_paid)
  if (balance <= 0) return res.send(page('Paid', `<div class="wrap"><div class="card"><div class="head"><div>${logoImg(s)}<div class="shop">${s.shop_name}</div></div><div class="right"><div class="doc">RECEIPT</div><div class="num2">${inv.invoice_number}</div></div></div><div class="ok">${inv.credit_base ? 'This invoice is settled, including credit adjustments.' : '✓ This invoice is paid in full. Thank you!'}</div>${invoiceTotals(inv,balance,s,c)}</div>${portal.allOrdersLink(inv.contact_id)}</div>`))

  if (!paymentsReady(s)) {
    // Until the shop connects Stripe this IS the invoice its customers receive, so it has to be a
    // real document — itemized, with totals, terms and how to pay. It used to be one sentence
    // ("online payment isn't set up yet") over a bare header, which reads like a broken link.
    return res.send(page(`Invoice ${inv.invoice_number}`, `<div class="wrap"><div class="card">
      <div class="head"><div>${logoImg(s)}<div class="shop">${s.shop_name}</div><div class="tag">${s.shop_tagline}</div></div>
        <div class="right"><div class="doc">INVOICE</div><div class="num2">${inv.invoice_number}</div></div></div>
      ${dueHero(inv, balance)}
      <div class="notes"><strong>How to pay</strong><p>To pay this invoice, contact ${shopFoot()}. Card payment online isn't switched on for this shop yet.</p></div>
      ${billedTo(inv, c)}
      ${itemsTable(inv)}
      ${invoiceTotals(inv, balance, s, c)}
      <div class="terms">${esc(getSettings().invoice_terms || '')}</div>
      <div class="foot">${shopFoot()}</div></div>${portal.allOrdersLink(inv.contact_id)}</div>`))
  }

  // Half of ¥16,109 is ¥8,054.5, which no card gateway can charge — round the deposit to the
  // currency's minor unit, the same way the checkout below does.
  const deposit = roundMoney(Math.min(balance, Math.max(0, inv.amount_due * depositRate(s) - inv.amount_paid)))
  const depositBtn = (deposit > 0 && deposit < balance)
    ? `<button class="btn" name="kind" value="deposit">Pay ${inv.amount_paid > 0 ? 'remaining ' : ''}${depositLabel(s)} deposit — ${money(deposit)}</button>`
    : ''
  res.send(page(`Pay ${inv.invoice_number}`, `<div class="wrap"><div class="card">
    <div class="head"><div>${logoImg(s)}<div class="shop">${s.shop_name}</div><div class="tag">${s.shop_tagline}</div></div><div class="right"><div class="doc">INVOICE</div><div class="num2">${inv.invoice_number}</div></div></div>
    ${dueHero(inv, balance)}
    <form method="POST" action="/p/pay/${id}/checkout?k=${req.query.k}${sQ(req)}" style="display:flex;flex-direction:column;gap:10px;margin:14px 0 22px">
      <input type="hidden" name="choice" value="${paymentChoice(inv,getSettings())}">
      ${depositBtn}
      <button class="btn ${depositBtn ? 'ghost' : ''}" name="kind" value="balance">Pay ${inv.amount_paid > 0 ? 'the balance' : 'in full'} — ${money(balance)}</button>
    </form>
    ${billedTo(inv, c)}
    ${itemsTable(inv)}
    ${invoiceTotals(inv, balance, s, c)}
    <div class="qr-pay" style="text-align:center;margin-top:16px">${qrSvg(publicOrigin(req) + shareUrl('pay', id), { size: 112, label: 'Scan to pay on your phone' })}<div class="tag">Scan to pay on your phone</div></div>
    <div class="terms">Secure payment through ${s.shop_name}'s ${providerName(s)} account. Your card details go directly to the payment provider.</div>
    <div class="foot">${shopFoot()}</div></div>${portal.allOrdersLink(inv.contact_id)}</div>`))
}))

app.post('/p/pay/:id/checkout', express.urlencoded({ extended: false }), pPage(async (req, res) => {
  const id = +req.params.id
  if (!checkToken('pay', id, req.query.k)) return res.status(403).send('Forbidden')
  const inv = get('SELECT * FROM invoices WHERE id = ?', id)
  if (!inv) return res.status(404).send('Not found')
  // Never open a Stripe session for a cancelled invoice — see the note on GET /p/pay/:id.
  if (inv.status === 'void') return res.redirect(`/p/pay/${id}?k=${req.query.k}${sQ(req)}`)
  if(inv.payment_review) return res.status(409).send(page('Payment under review','<div class="wrap"><div class="card"><h1>Payment under review</h1><p>The shop is reviewing a refund or payment change. Do not pay again; contact the shop for the updated invoice.</p></div></div>'))
  if(!validPaymentChoice(req.body?.choice,inv,getSettings())) return res.status(409).send(page('Payment changed','<div class="wrap"><div class="card"><h1>Refresh this invoice</h1><p>The amount or checkout details changed. Reopen the invoice and confirm its current amount before paying.</p></div></div>'))
  const s = getSettings()
  const balance = roundMoney(inv.amount_due - inv.amount_paid)
  if (balance <= 0) return res.redirect(`/p/pay/${id}?k=${req.query.k}${sQ(req)}`)
  const kind = req.body?.kind === 'deposit' ? 'deposit' : 'balance'
  const amount = kind === 'deposit' ? roundMoney(Math.min(balance, Math.max(0, inv.amount_due * depositRate(s) - inv.amount_paid))) : balance
  if (!(amount > 0)) return res.redirect(`/p/pay/${id}?k=${req.query.k}${sQ(req)}`)
  const c = get('SELECT * FROM contacts WHERE id = ?', inv.contact_id)
  const origin = trustedOrigin(req)
  const back = `${origin}/p/pay/${id}?k=${req.query.k}${sQ(req)}`
  try {
    const { url } = await startCheckout(s, {
      lineItems: [{ name: `${inv.invoice_number} — ${kind === 'deposit' ? 'deposit' : 'balance'} (${s.shop_name})`, amountCents: Math.round(amount * 100), qty: 1 }],
      successUrl: `${back}&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: back,
      customerEmail: documentRecipient(inv).email || undefined,
      metadata: { invoice: String(id), kind },
    })
    res.redirect(303, url)
  } catch (e) {
    console.error('pay-checkout:', e.message)
    /**
     * The shop is told, and the customer is given something they can act on.
     *
     * A console line on a box nobody has a shell to was the ONLY record: no timeline note, no
     * outbox row, nothing on any screen. So a customer who clicked Pay off an invoice email and
     * could not, and then gave up, was invisible — the invoice just went on being unpaid. The
     * failed-confirm path a hundred lines up already writes to the timeline; this one did not.
     *
     * And the page printed e.message verbatim, which for an HTML body from Stripe's edge meant
     * the customer read "Unexpected token '<' … is not valid JSON" under "Couldn't start
     * checkout". Give them the shop's own contact details instead — the page already knows them.
     */
    try {
      logActivity('note', `A customer could not start card checkout on ${inv.invoice_number} — ${String(e.message).slice(0, 140)}`, { contact_id: inv.contact_id })
    } catch { /* the customer's page must not depend on the note landing */ }
    const reach = [s.shop_phone, s.shop_email].filter(Boolean).join(' · ')
    res.status(e.collectionSafe?e.status:502).send(page('Payment error', `<div class="wrap"><div class="card"><h1>Couldn't start checkout</h1>
      <p>We could not confirm that checkout opened. If you already submitted a payment, do not pay again until its status is verified.</p>
      <p>Contact ${esc(s.shop_name || 'the shop')} to check the payment${reach ? ` — ${esc(reach)}` : ''}.</p>
      <p><a href="${back}">Go back</a></p></div></div>`))
  }
}))

/**
 * Work ticket — the sheet that rides with the garments. Deliberately internal (costs,
 * assignments, notes) and not token-gated: it is never sent to a customer.
 */
app.get('/p/ticket/:id', pPage((req, res) => {
  const id = +req.params.id
  // The work ticket carries costs, staff notes, phone, and the ink/screen recipe — internal only.
  // It lives on the public /p/ namespace for one-click staff printing, so it MUST be token-gated
  // exactly like the other /p/ pages; the HMAC binds to the shop, closing the cross-tenant hole too.
  if (!checkToken('ticket', id, req.query.k)) return res.status(403).send('Forbidden')
  const j = get(`SELECT j.*, c.name AS contact_name, c.company, c.phone, i.invoice_number, e.estimate_number, e.items AS est_items
    FROM jobs j LEFT JOIN contacts c ON c.id=j.contact_id LEFT JOIN invoices i ON i.id=j.invoice_id
    LEFT JOIN estimates e ON e.id=j.estimate_id WHERE j.id=?`, +req.params.id)
  if (!j) return res.status(404).send('Not found')
  const s = getSettings()
  const grid = parse(j.sizes, {})
  // The imprint the press actually runs, pulled from the quote. A formal separation exists on
  // almost no real job, so the ticket used to show nothing about colours or placement unless one
  // had been entered by hand — leaving the operator to guess. The quote already states it in the
  // trade's shorthand ("Gildan 5000 — 3/0 Front + 1/0 Back"); surface that. Each garment line
  // becomes a placement row with its colour count.
  const estItems = parse(j.est_items, [])
  const imprintLines = estItems
    .filter((it) => it && it.sizes && !/screen|setup|digitiz/i.test(String(it.description || '')))
    .map((it) => {
      const desc = String(it.description || '')
      const afterDash = desc.includes('—') ? desc.split('—').slice(1).join('—').trim() : desc
      // Split "3/0 Front + 1/0 Back" into placements with their colour counts.
      const placements = afterDash.split('+').map((p) => p.trim()).filter(Boolean)
      return { garment: desc.split('—')[0].trim(), placements: placements.length ? placements : [afterDash || 'Print'] }
    })
  const sizes = Object.entries(grid).filter(([, n]) => Number(n) > 0)
  const total = sizes.reduce((t, [, n]) => t + Number(n), 0)
  // The ticket used to name both garments in the Imprint block and then print ONE merged size
  // table below it — the same page contradicting itself. Render a table per garment instead.
  const tkLines = jobLines(j)
  const sizeTables = tkLines
    .map((l) => ({ garment: l.description || l.garment || '', cells: Object.entries(l.sizes || {}).filter(([, n]) => Number(n) > 0) }))
    .filter((b) => b.cells.length)
  const grandTotal = sizeTables.reduce((t, b) => t + b.cells.reduce((s, [, n]) => s + Number(n), 0), 0)
  const current = latestProof({job_id:j.id})
  const approved = j.art_approved_at && current?.status === 'approved' ? current : null
  const technical = artProduction.getArtProduction(j.id)

  // AGPL §13 covers "all users interacting with it remotely through a computer network", and this
  // is a complete, styled, self-contained page fetched over the network by a press operator on a
  // floor tablet, with no session at all — it authenticates on an HMAC in the query string. It is
  // the one /p/ route that builds its own document instead of going through pPage's renderer,
  // which appends the offer for every other one, so it never got it. Same miss as /docs-api.html,
  // and invisible for the same reason: no __SOURCE_LINK__ placeholder for the gate to find.
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(j.job_number)} — Work Ticket</title>
    <link rel="stylesheet" href="/css/ticket.css"><style>${SOURCE_FOOT_CSS}</style></head><body>
    <button class="printbtn" onclick="window.print()">🖨 Print this ticket</button>
    <div class="tk">
      <div class="tk-h">
        <div><div class="jn">${esc(j.job_number)}</div><h1>${esc(j.title)}</h1>
          <div class="cust">${esc(j.contact_name || '')}${j.company ? ` · ${esc(j.company)}` : ''}${j.phone ? ` · ${esc(j.phone)}` : ''}</div></div>
        <div class="tk-r">${j.rush ? '<div class="rush">RUSH</div>' : ''}
          <div class="due"><span>DUE</span><strong>${esc(j.due_date || '—')}</strong></div>
          <div class="tk-bc">${code128Svg(j.job_number, { height: 44, module: 1.6 })}<div class="tk-bc-num">${esc(j.job_number)} — scan to advance</div></div>
          <div class="tk-qr">${qrSvg(`${publicOrigin(req)}/#/jobs/${j.id}`, { size: 84, label: 'Open this job' })}<div class="tk-bc-num">Scan to open the job (staff sign-in)</div></div></div>
      </div>
      <div class="tk-meta">
        ${[['Decoration', j.decoration], ['Garment', sizeTables.map((b) => b.garment.split('—')[0].trim()).filter(Boolean).join(' + ') || j.garment], ['Stage', String(j.stage || '').replace('_', ' ')],
           ['Assigned', j.assigned_to || '—'], ['Invoice', j.invoice_number || '—'], ['Estimate', j.estimate_number || '—']]
          .map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v || '—')}</strong></div>`).join('')}
      </div>
      <h2>Size Breakdown</h2>
      ${sizeTables.length
        ? sizeTables.map((b) => `${sizeTables.length > 1 ? `<div class="tk-gname">${esc(b.garment || '—')}</div>` : ''}
        <table class="tk-sz"><tr>${b.cells.map(([sz]) => `<th>${esc(sz)}</th>`).join('')}<th class="t">TOTAL</th></tr>
          <tr>${b.cells.map(([, n]) => `<td>${esc(n)}</td>`).join('')}<td class="t">${b.cells.reduce((s, [, n]) => s + Number(n), 0)}</td></tr></table>`).join('')
          + (sizeTables.length > 1 ? `<div class="tk-gtotal">All garments — ${grandTotal} pieces</div>` : '')
        : `<table class="tk-sz"><tr>${sizes.map(([sz]) => `<th>${esc(sz)}</th>`).join('')}<th class="t">TOTAL</th></tr>
        <tr>${sizes.map(([, n]) => `<td>${esc(n)}</td>`).join('')}<td class="t">${total}</td></tr></table>`}
      ${(() => {
        const sep = parse(j.separation, null)
        if (sep) {
          const chips = [...(sep.inks || []).map((i) => ({ name: i.name, hex: i.hex })), ...(sep.dark ? [{ name: 'Underbase', hex: '#f5f5f5' }] : [])]
          return `<h2>Screens — ${sep.screens} · ${sep.mode === 'process' ? 'sim process' : 'spot color'}</h2>
            <div class="tk-screens">${chips.map((c, i) => `<div class="tk-scr"><span class="dot" style="background:${esc(c.hex)}"></span>${i + 1}. ${esc(c.name)}</div>`).join('')}</div>`
        }
        // No formal separation: show the imprint from the quote so the operator knows what prints
        // where, and give labelled BLANKS for the specs the system doesn't capture — the operator
        // fills them at the press rather than the ticket pretending they don't matter.
        if (!imprintLines.length) return ''
        return `<h2>Imprint</h2>
          <table class="tk-imp">
            ${imprintLines.map((l) => `<tr><td class="g">${esc(l.garment)}</td><td>${l.placements.map((p) => `<span class="tk-pl">${esc(p)}</span>`).join('')}</td></tr>`).join('')}
          </table>
          <div class="tk-specs">
            ${['Ink colors / PMS', 'Ink type', 'Mesh', 'Squeegee', 'Flash / cure', 'Platen'].map((k) => `<div><span>${esc(k)}</span><div class="ln"></div></div>`).join('')}
          </div>`
      })()}
      <div class="tk-cols">
        <div><h2>Notes</h2><div class="tk-notes">${esc(j.notes || 'None.')}</div></div>
        <div><h2>Current appearance proof</h2>
          ${approved ? `<div class="tk-art"><img src="${esc(proofSrc(approved))}" alt="v${esc(approved.version)}">
            <div class="cap">v${esc(approved.version)} — approved ${esc((approved.decided_at || '').slice(0, 10))} by ${esc(approved.decided_by || '')}</div></div>`
            : '<div class="warnbox">No current approved proof. Do not use an older version.</div>'}
          <p class="cap">${technical.technical_ready ? `Technical release recorded by ${esc(technical.release.reviewed_by)} on ${esc(String(technical.release.reviewed_at || '').slice(0,10))}. Open the job while signed in to download the reviewed production files.` : technical.required ? 'Technical production release required before production.' : 'Technical review not recorded. A customer proof is not a prepared production file.'}</p>
        </div>
      </div>
      <div class="tk-sign">
        <div><span>Printed by</span><div class="ln"></div></div>
        <div><span>Count checked</span><div class="ln"></div></div>
        <div><span>QC pass</span><div class="ln"></div></div>
        <div><span>Date</span><div class="ln"></div></div>
      </div>
      <div class="tk-f">${esc(s.shop_name)} · ${esc(j.job_number)} · printed ${todayIso()}</div>
    </div>${sourceFooterHtml()}</body></html>`)
}))

app.get('/p/art/:id', pPage((req, res) => {
  const id = +req.params.id
  if (!checkToken('art', id, req.query.k)) return res.status(403).send(page('Not found', '<div class="card"><h1>Link expired</h1></div>'))
  const a = get('SELECT * FROM art_versions WHERE id = ?', id)
  if (!a) return res.status(404).send(page('Not found', '<div class="card"><h1>Not found</h1></div>'))
  const j = a.job_id ? get('SELECT * FROM jobs WHERE id = ?', a.job_id) : null
  // Estimate-attached mockups (lite) have no job, so the subject line comes from the quote instead.
  const e = !j && a.estimate_id ? get('SELECT * FROM estimates WHERE id = ?', a.estimate_id) : null
  if (!j && !e) return res.status(404).send(page('Not found', '<div class="card"><h1>Not found</h1></div>'))
  const ec = e ? get('SELECT name, company FROM contacts WHERE id = ?', e.contact_id) : null
  const s = getSettings()
  const isImg = (a.mime || '').startsWith('image/')
  const superseded=!proofIsCurrent(a)
  const decided = a.status === 'approved' || a.status === 'rejected'
  const subject = j
    ? `<strong>${esc(j.title)}</strong> · ${esc(j.job_number)} · ${esc(j.decoration || '')}`
    : `<strong>${esc(ec?.name || 'Your order')}</strong>${ec?.company ? ` · ${esc(ec.company)}` : ''} · ${esc(e.estimate_number)}`
  res.send(page(`Proof v${esc(a.version)}`, `<div class="wrap"><div class="card">
    <div class="head"><div>${logoImg(s)}<div class="shop">${esc(s.shop_name)}</div><div class="tag">Artwork for approval</div></div>
      <div class="right"><div class="doc">PROOF</div><div class="num2">v${esc(a.version)}</div></div></div>
    <div class="to">${subject}</div>
    ${superseded ? '<div class="warn">This proof has been replaced by a newer version. It is shown for reference only. Ask the shop for the current proof link.</div>' : ''}
    <div class="proof">${isImg ? `<img src="${esc(proofSrc(a))}" alt="Proof v${esc(a.version)}">`
      : `<a class="btn ghost" href="${esc(proofSrc(a))}" target="_blank">Open ${esc(a.original_name)}</a>`}</div>
    ${superseded ? '' : '<div class="check"><strong>Check before approving:</strong> spelling, placement, size, colors, and garment. Once approved, this is exactly what we print.</div>'}
    ${superseded ? '' : decided ? `<div class="${a.status === 'approved' ? 'ok' : 'warn'}">${a.status === 'approved'
        // "Moving this to production" is only true when a job exists. On an estimate-attached mockup
        // there is no production floor yet, so promising one would be a lie to the customer.
        ? (j ? '✓ Approved — thank you! We are moving this to production.' : '✓ Approved — thank you! The shop has your sign-off and will take it from here.')
        : '↺ Changes requested. The shop is on it — a new proof is coming.'}</div>`
      : `<form method="POST" action="/p/art/${id}/decide?k=${req.query.k}${sQ(req)}">
          <textarea name="notes" placeholder="Changes needed? Tell us here (optional if approving)"></textarea>
          <div class="row"><button class="btn" name="decision" value="approved">Approve proof</button>
          <button class="btn ghost" name="decision" value="rejected">Request changes</button></div></form>`}
  </div><div class="foot">${joinDot(esc(s.shop_name), esc(s.shop_phone))}</div>${portal.allOrdersLink(j ? j.contact_id : e.contact_id)}</div>`))
}))

app.post('/p/art/:id/decide', express.urlencoded({ extended: false }), pPage((req, res) => {
  const id = +req.params.id
  if (!checkToken('art', id, req.query.k)) return res.status(403).send('Forbidden')
  const a = get('SELECT * FROM art_versions WHERE id = ?', id)
  if (!a) return res.status(404).send('Not found')
  if(!proofIsCurrent(a))return res.status(409).send('This proof has been replaced. Ask the shop for the current proof link.')
  // A proof link gets forwarded around a purchasing department and re-opened weeks later. Decide
  // once: a second POST would otherwise drag a job that is already printing back to prepress,
  // push its due date out by a full turnaround, and re-send the customer the automation email.
  if (a.status === 'approved' || a.status === 'rejected') return res.redirect(`/p/art/${id}?k=${req.query.k}${sQ(req)}`)
  // The proof's owner is a job in pro and an estimate in lite. Reading j.contact_id unconditionally
  // threw on an estimate-attached mockup, so the customer's Approve click 500'd.
  const owner = a.job_id
    ? get('SELECT contact_id FROM jobs WHERE id = ?', a.job_id)
    : get('SELECT contact_id FROM estimates WHERE id = ?', a.estimate_id)
  const c = owner ? get('SELECT name FROM contacts WHERE id = ?', owner.contact_id) : null
  // Only an explicit decision counts. Anything else is a 400 — never default a proof to
  // "rejected" because a caller used an unexpected field name. (approved=1 accepted as alias.)
  let choice
  try { choice = publicProofDecision(req.body) }
  catch (error) { return res.status(400).send(error.message) }
  decideArt(a, choice.approved, choice.notes, c?.name || 'customer')
  res.redirect(`/p/art/${id}?k=${req.query.k}${sQ(req)}`)
}))

/* ================= STATIC + SPA ================= */

const PUBLIC = join(ROOT, 'public')

/**
 * /uploads/* — the one path in the app that serves another person's private property.
 *
 * express.static below serves everything under public/, and the auth gate ends with
 * `return next()` for every non-/api path, so this directory answered with no session and no
 * tenant check at all. Reproduced on two shops sharing one process: shop B's signed-in owner
 * fetched shop A's proof, 200, full bytes; so did a caller with no cookie. Filenames are random,
 * but "hard to guess" is a different promise from "tenant isolation is absolute", and it is not
 * the one the product makes.
 *
 * Now the caller is resolved the same way every other route resolves one: a signed-in member of
 * the shop that owns the file, or a customer holding a token this shop minted for this filename.
 * Ownership is re-read on every request, so DELETE on a proof revokes the artwork too.
 *
 * It must NEVER call next(): falling through would hand the request to express.static, which is
 * the thing being fixed. Every path out of here ends the response.
 */
app.get('/uploads/:file', (req, res) => {
  const f = String(req.params.file || '')
  if (!SAFE_UPLOAD_NAME.test(f) || f.includes('..')) return res.status(404).end()
  // Does THIS shop's database claim the file? Proof/mockup art, or the shop's own logo (which is
  // branding on the customer's invoice, not a secret, but still belongs to exactly one shop).
  const ownedHere = () => {
    try {
      if (get('SELECT 1 AS x FROM art_versions WHERE filename = ? LIMIT 1', f)) return true
      return String(getSettings()?.shop_logo || '') === f
    } catch { return false }
  }
  // Two ways to satisfy one question, not two mutually exclusive branches.
  //
  // These were written as `if (!AUTH_ENABLED || req.tenant) … else <token path>`, so holding ANY
  // session disabled the capability branch entirely. On a multi-tenant install that is the
  // ordinary case rather than an exotic one: contract printing, a shop buying blanks or transfers
  // from another shop on the same platform, an owner running two shops, the operator's own tenant.
  // Shop A emails a proof for approval, the recipient is at their desk signed in to their own
  // shop, they click the link — the approval page loads at 200 and every image on it 404s. The
  // artwork they are being asked to approve and the shop's letterhead, both broken, with no
  // message and nothing they can do about it. Same for the logo on /p/pay and /p/estimate.
  //
  // A token is a capability the shop minted and handed out; holding an unrelated session is not a
  // reason to refuse it. Nothing is widened: each branch still proves ownership on its own terms,
  // and the bare path with no token remains closed to everyone but the owning shop.
  let ok = false
  if (!AUTH_ENABLED || req.tenant) {
    // Single-tenant (no login anywhere in the product), or a signed-in member: the gate already
    // put us in that shop's database, so this asks "is it yours?" and nothing else.
    ok = ownedHere()
  }
  if (!ok) {
    const slug = String(req.query.s || '')
    const want = Buffer.from(fileToken(f, slug))
    const got = Buffer.from(String(req.query.t || ''))
    if (slug && want.length === got.length && crypto.timingSafeEqual(want, got)) {
      // tenantOpen, not merely "the row exists". This was the one public-by-key surface that
      // never asked whether the shop was still open: pPage, embedRun, slackRun, getSession and
      // getTenantByApiKey all filter on status. So after Suspend the owner could not sign in, the
      // REST API was dead, /p/ 404'd and the embed 404'd — and every file the shop had ever
      // uploaded was still served in full, off the platform's own domain, to anyone holding a link
      // the shop itself handed out. Suspend is the operator's lever against a shop defrauding
      // people, and artwork is most of what a print shop hands out; the only thing that actually
      // took the bytes down was the irreversible Delete.
      const t = getTenantBySlug(slug)
      if (tenantOpen(t)) { try { ok = withTenant(t.slug, ownedHere) } catch { ok = false } }
    }
  }
  // 404, not 403: a 403 would confirm the file exists to a caller who should not learn that.
  if (!ok) return res.status(404).end()
  // Uploaded art is attacker-supplied and served from the app origin. Neutralize active content —
  // an uploaded SVG with an inline <script> would otherwise run as us. Carried over verbatim from
  // the express.static mount these files used to come from.
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox")
  // private: a shared proxy must not cache one shop's artwork and hand it to the next caller.
  res.setHeader('Cache-Control', 'private, max-age=86400')
  // Deny hidden names relative to the upload directory. An absolute path also classifies
  // a legitimate parent such as ~/.local or ~/.openclaw as a hidden upload and returns 404.
  res.sendFile(f, { root: UPLOADS, dotfiles: 'deny' }, (err) => {
    if (err && !res.headersSent) res.status(404).end()
  })
})

/**
 * AGPL §13 — the two templated pages must never be served off disk.
 *
 * `index: false` on the static mount below only suppresses the DIRECTORY index, so `GET /` fell
 * through to the SPA catch-all and got shellHtml(). An explicit `GET /index.html` or
 * `GET /auth.html` matches a real file, and express.static answered it straight from disk —
 * bypassing shellHtml()/authHtml(), the only two places `__SOURCE_LINK__` is ever replaced.
 * Measured: `GET /` carried one `source-link`; `GET /index.html` and `GET /auth.html` carried
 * zero, and shipped the literal placeholder instead. Both raw pages load /css and /js by absolute
 * path, so they are a fully working copy of the app served to an anonymous caller with no offer of
 * the Corresponding Source. That is a licence breach, not a cosmetic one — and it is exactly the
 * "no off switch" this file's §13 note claims. Anything under public/ carrying a placeholder has
 * to come through its renderer; the gate holds that no response body ever contains one.
 */
app.get(['/index.html', '/auth.html'], (req, res) => {
  res.set('Cache-Control', 'no-cache').type('html').send(req.path === '/auth.html' ? authHtml() : shellHtml())
})

/**
 * …and the third page, which was missed because it carries no placeholder to notice.
 *
 * /docs-api.html is the public API reference. It is a complete, hand-written page under public/,
 * so express.static answered it off disk — anonymously, no session, linked from the 401 body of
 * every unauthenticated /api/v1 call and from GET /api/v1/me. §13 is about "all users interacting
 * with it remotely through a computer network", and the integrator reading this page over the
 * network is exactly that. It had zero `source-link` anywhere in it and never had one.
 *
 * The two pages above were caught because they ship `__SOURCE_LINK__` and the gate holds that no
 * response body may contain an unrendered placeholder. This one has no placeholder to leave
 * behind, so nothing saw it. It gets the same footer the public /p/ pages get, appended
 * unconditionally — the offer is a licence obligation, not a style choice.
 */
let DOCS_API_HTML = null
const docsApiHtml = () => {
  if (DOCS_API_HTML) return DOCS_API_HTML
  const raw = readFileSync(join(PUBLIC, 'docs-api.html'), 'utf8')
  const foot = `<style>${SOURCE_FOOT_CSS}</style>${sourceFooterHtml()}`
  DOCS_API_HTML = raw.includes('</body>') ? raw.replace('</body>', `${foot}</body>`) : raw + foot
  return DOCS_API_HTML
}
app.get('/docs-api.html', (_req, res) => {
  res.set('Cache-Control', 'no-cache').type('html').send(docsApiHtml())
})

/**
 * Nothing under public/ that has its own handler may be reachable through the static mount, in
 * ANY spelling.
 *
 * `case sensitive routing` is on (deliberately — it is what stops `/API/contacts` matching a
 * route and bypassing auth), but express.static resolves through the FILESYSTEM, and APFS and
 * NTFS are case-insensitive. So `/UPLOADS/f.svg` misses the `/uploads/:file` ownership guard
 * above entirely and is served straight off disk: another shop's customer artwork, 200, full
 * bytes, with no session at all. Reproduced anonymously on macOS against a two-shop instance
 * where the canonical `/uploads/f.svg` correctly 404s.
 *
 * Three things go wrong in that one response, not one: the tenant check never runs; the header
 * block loses `Cache-Control: private` for `public, max-age=86400`, so a shared proxy caches one
 * shop's art and hands it to the next caller; and the sandbox CSP below is matched on a
 * case-sensitive path regex too, so the response inherits the app's own
 * `script-src 'self' 'unsafe-inline'` — an uploaded SVG (an allowed ART_MIME) then executes as
 * script on the app's own origin.
 *
 * `/Index.html` and `/Auth.html` are the same bug with a licence attached: they answer off disk
 * with the literal `__SOURCE_LINK__` still in the body, so an anonymous caller gets a fully
 * working copy of the app with no offer of the Corresponding Source. AGPL §13 is not optional and
 * shellHtml()/authHtml() are the only two places that placeholder is ever replaced.
 *
 * Same family as the seven spellings closed in 4c65f35 (`//uploads`, `/./`, `%2f`, …); case is
 * the eighth. Refuse rather than rewrite, exactly as that guard does: the canonical spellings are
 * answered by their own handlers ABOVE this line and never reach it, so only the shadow spellings
 * die here.
 */
const SHADOWED_BY_A_ROUTE = /^\/(uploads(\/|$)|index\.html$|auth\.html$|docs-api\.html$)/i
app.use((req, res, next) => (SHADOWED_BY_A_ROUTE.test(req.path) ? res.status(404).end() : next()))

app.use(express.static(PUBLIC, {
  index: false,
  setHeaders: (res, p) => {
    // The SPA imports its view modules by fixed path (no build hashing), so a stale cached module
    // would silently break new features after a deploy. Force JS/CSS/HTML to always revalidate
    // (a 304 when unchanged keeps it fast); let images/fonts cache for a day.
    //
    // The exception is a request carrying the shell's own ?v=<content hash> stamp (index.html's
    // stylesheets and app.js). That URL names exactly one version of the file — assetVersion()
    // hashes every file stamped that way — so it can be cached for good and a warm load makes no
    // revalidation round trips for it. Only the exact current stamp qualifies: a stale or made-up
    // ?v= still revalidates. Views that app.js imports carry no query and stay on no-cache.
    const v = res.req?.query?.v
    const stamped = typeof v === 'string' && v === assetVersion() && /\.(js|css)$/.test(p) && !/[\\/]uploads[\\/]/.test(p)
    if (stamped) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    else if (/\.(js|mjs|css|html)$/.test(p)) res.setHeader('Cache-Control', 'no-cache')
    else res.setHeader('Cache-Control', 'public, max-age=86400')
    // Uploaded art (customer/attacker-supplied) is served from the app origin. Neutralize any
    // active content — an uploaded SVG with an inline <script> would otherwise run as us.
    if (/[\\/]uploads[\\/]/.test(p)) {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox")
    }
  },
}))

/**
 * The SPA shell, with a cache-busting version stamped into the CSS/JS URLs. The version is a hash
 * of the CONTENT of every file index.html stamps with ?v=__ASSET_V__ (all its stylesheets and
 * app.js), so a deploy that changes any of them forces every browser to fetch the new file instead
 * of serving a stale cached copy (the "unstyled page" failure). It used to be the newest mtime of
 * app.css and app.js alone, which was fine while those URLs were revalidated on every load; now
 * that a stamped URL is cached as immutable, a change to calendar.css that left app.css alone
 * would have been stale for a year. Computed once per process; a manual edit + restart re-reads it.
 */
let ASSET_VERSION = null
const assetVersion = () => {
  if (ASSET_VERSION) return ASSET_VERSION
  try {
    const shell = readFileSync(join(PUBLIC, 'index.html'), 'utf8')
    const files = [...new Set([...shell.matchAll(/["']\/([^"'?]+)\?v=__ASSET_V__/g)].map((m) => m[1]))].sort()
    const h = crypto.createHash('sha1')
    for (const f of files) { h.update(f); try { h.update(readFileSync(join(PUBLIC, f))) } catch { h.update('missing') } }
    ASSET_VERSION = h.digest('hex').slice(0, 12)
  } catch { ASSET_VERSION = '1' }
  return ASSET_VERSION
}
// Edition: the same codebase ships as 'pro' (full) or 'lite' (a stripped, separately-branded
// invoice-only product). Everything below is env-driven, so pro is untouched when PSC_EDITION is
// unset, and a second deployment becomes a different-looking product with one env block.
const EDITION = process.env.PSC_EDITION === 'lite' ? 'lite' : 'pro'
const BRAND_NAME = process.env.PSC_BRAND_NAME || (EDITION === 'lite' ? 'InkVoice' : 'PrintShopCRM')
const BRAND_TAG = process.env.PSC_BRAND_TAG || (EDITION === 'lite'
  ? 'Estimates & invoices for print shops — no fuss.'
  : "The print shop management system that doesn't need a separate CRM")
const BRAND_ACCENT = process.env.PSC_BRAND_ACCENT || (EDITION === 'lite' ? '#2563eb' : '')
// A rounded-square favicon in the brand accent with the brand's first initial.
const faviconFor = (accent, letter) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='${accent}'/><text x='16' y='23' font-size='18' font-family='sans-serif' font-weight='bold' text-anchor='middle' fill='#fff'>${letter}</text></svg>`)}`
// Lite is light-first with a blue accent (a clean, FunnelCtrl-style look). Overriding the CSS var
// re-skins every accented element — buttons, links, the brand dot — in one place.
const editionCss = () => {
  if (EDITION !== 'lite') return ''
  const a = BRAND_ACCENT, a2 = '#3b82f6'
  return `:root[data-theme="light"]{--accent:${a};--accent-2:${a2};--accent-dim:${a};--accent-text:${a};--accent-glow:rgba(37,99,235,.12);--accent-ink:#ffffff}`
    + `:root[data-theme="dark"]{--accent:${a2};--accent-2:#60a5fa;--accent-text:#93c5fd;--accent-glow:rgba(59,130,246,.16)}`
}
/**
 * Optional "hosted by" credit in the sidebar, for operators who run this for other people.
 *
 * Off unless PSC_HOST_BADGE_TEXT is set, so a self-hosted install shows nothing and carries no
 * third-party branding. Set both vars to credit whoever runs the box:
 *   PSC_HOST_BADGE_TEXT="Hosted by MerchTroop"
 *   PSC_HOST_BADGE_URL="https://printshopcrm.com/hosting"
 */
const htmlEscape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
// Only http(s) — an operator-supplied javascript: or data: URL would be a stored XSS vector.
const safeHttpUrl = (u) => (/^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '')

const HOST_BADGE_TEXT = String(process.env.PSC_HOST_BADGE_TEXT || '').trim()
const HOST_BADGE_URL = String(process.env.PSC_HOST_BADGE_URL || '').trim()
const hostBadgeHtml = () => {
  if (!HOST_BADGE_TEXT) return ''
  const safeUrl = safeHttpUrl(HOST_BADGE_URL)
  const label = htmlEscape(HOST_BADGE_TEXT)
  return safeUrl
    ? `<a class="host-badge" href="${htmlEscape(safeUrl)}" target="_blank" rel="noopener noreferrer">${label}</a>`
    : `<div class="host-badge">${label}</div>`
}

/**
 * AGPL §13 — Remote Network Interaction.
 *
 * This app is licensed under the AGPL and is used over a network, so every user interacting with
 * it remotely must be offered the Corresponding Source of the version actually running. That is a
 * licence obligation, not a courtesy, and it is why this link is always rendered and has no "off"
 * switch — only a way to point it somewhere truthful.
 *
 * IF YOU MODIFY THIS SOFTWARE AND RUN IT FOR OTHER PEOPLE, set PSC_SOURCE_URL to a public
 * repository containing YOUR modified source. Leaving it pointing at upstream while running
 * patched code does not satisfy §13.
 */
const SOURCE_URL = safeHttpUrl(process.env.PSC_SOURCE_URL) || 'https://github.com/ColeLundstrom/printshopcrm'
const sourceLinkHtml = () =>
  `<a class="source-link" href="${htmlEscape(SOURCE_URL)}" target="_blank" rel="noopener noreferrer"
      title="This software is free and open source (AGPL-3.0). Click for the source code.">Source · AGPL-3.0</a>`

/**
 * The same offer, on the pages that are NOT the app shell.
 *
 * §13 is about "all users interacting with it remotely through a computer network", and the
 * customer opening /p/estimate/:id to approve a quote, /p/pay/:id to pay an invoice or
 * /p/art/:id to sign off a proof is doing exactly that — as is the visitor using the gang-sheet
 * builder or the chat widget on a shop's own website. Those users are, on any real install, far
 * more numerous than the staff who see the app shell. The offer was rendered on two pages out of
 * eleven, and the gate wrote the gap down as deliberate.
 *
 * Styled inline because these pages load public.css / embed.css, neither of which has ever
 * carried a .source-link rule — the class alone would have rendered an unstyled link that reads
 * as a mistake, which is not "prominently offer".
 */
const sourceFooterHtml = () =>
  `<div style="text-align:center;padding:18px 12px;font-size:11px;opacity:.55;line-height:1.6">${sourceLinkHtml()}</div>`
// The class carries no styling on these pages, so give the anchor its own.
const SOURCE_FOOT_CSS = '.source-link{color:inherit;text-decoration:none;border-bottom:1px dotted currentColor}'

let SHELL_HTML = null
const shellHtml = () => {
  if (SHELL_HTML) return SHELL_HTML
  const raw = readFileSync(join(PUBLIC, 'index.html'), 'utf8')
  SHELL_HTML = raw
    .replaceAll('__ASSET_V__', assetVersion())
    .replaceAll('__EDITION__', EDITION)
    .replaceAll('__HOST_BADGE__', hostBadgeHtml())
    .replaceAll('__SOURCE_LINK__', sourceLinkHtml())
    .replaceAll('__BRAND_NAME__', BRAND_NAME)
    .replaceAll('__BRAND_TAG__', BRAND_TAG)
    .replaceAll('__THEME_FORCE__', EDITION === 'lite' ? 'light' : '')
    .replaceAll('__EDITION_CSS__', editionCss())
    .replaceAll('__FAVICON__', faviconFor(BRAND_ACCENT || '#10d39a', (BRAND_NAME[0] || 'P').toUpperCase()))
  return SHELL_HTML
}
// The login/signup page (auth.html) is served on its own, so it gets the same brand + a light/blue
// skin in lite. Pro leaves __AUTH_SKIN__ empty, so it renders exactly as before.
const AUTH_SKIN = EDITION === 'lite'
  ? `:root{--bg:#eef2f7;--panel:#ffffff;--line:#e2e8f0;--txt:#1a2233;--dim:#64748b;--accent:${BRAND_ACCENT};--accent2:#3b82f6}`
    + `body{background:radial-gradient(1200px 600px at 70% -10%,#e8eefb 0%,var(--bg) 55%)!important}`
    + `.card{box-shadow:0 20px 60px rgba(37,99,235,.12)}.tabs{background:#f1f5f9}input{background:#f8fafc}.tabs button.on,.btn{color:#fff}`
  : ''
let AUTH_HTML = null
const authHtml = () => {
  if (AUTH_HTML) return AUTH_HTML
  AUTH_HTML = readFileSync(join(PUBLIC, 'auth.html'), 'utf8')
    .replaceAll('__BRAND_NAME__', BRAND_NAME)
    .replaceAll('__SOURCE_LINK__', sourceLinkHtml())
    .replaceAll('__AUTH_SKIN__', AUTH_SKIN)
  return AUTH_HTML
}

/* ================= Payments — edition-aware dispatch ================= */
// Pro shops bring their OWN Stripe key (direct charges, we take nothing). Lite shops (Print Shop
// Control) are onboarded onto our platform via Connect Express and pay a 4% fee on collected
// payments. Every payment call site routes through these three helpers so pro stays byte-identical.
const isLite = EDITION === 'lite'
const paymentProvider = s => s.payment_provider || 'stripe'
const providerName = s => paymentProvider(s) === 'authorize_net' ? 'Authorize.net' : 'Stripe'
const paymentsReady = (s) => isLite ? connectReady(s) : paymentProvider(s) === 'off' ? false : paymentProvider(s) === 'authorize_net' ? authorizeConfigured(s) : stripeConfigured(s) && /^whsec_/.test(s.stripe_webhook_secret || '')
const startCheckout = async (s, args) => {
  if(!paymentsReady(s)) throw collectionError('collection_changed')
  const client=collectionClient(s),currency=currencyCode(s.currency)
  const invoiceId=Number(args.metadata?.invoice)||null
  const estimateId=invoiceId?null:get('SELECT id FROM estimates WHERE estimate_number=?',args.metadata?.estimate||'')?.id
  // The random checkout reference remains the reconciliation identity. A separate, bounded
  // label gives the shop its invoice number in Stripe and Authorize.net payment records.
  const invoiceNumber=invoiceId?String(get('SELECT invoice_number FROM invoices WHERE id=?',invoiceId)?.invoice_number||'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,200):''
  const description=invoiceNumber?`Invoice ${invoiceNumber}`:undefined
  // A team-store order is paid before any invoice or estimate exists for it.
  const storeOrderId=!invoiceId && !estimateId ? Number(args.metadata?.store_order)||null : null
  const amountCents=args.lineItems.reduce((n,l)=>n+Math.round(l.amountCents)*(l.qty||1),0)
  const attempt=reserveCollection({client,invoiceId,estimateId,storeOrderId,amountCents,currency,kind:args.metadata?.kind||'balance',returnUrl:args.cancelUrl,
    buildRequest:a=>client.buildRequest({...args,amountCents,currency,reference:a.reference,description,
      successUrl:new URL(`/p/checkout/${a.reference}/return?s=${encodeURIComponent(curSlug())}`,args.successUrl).href+(client.provider==='authorize_net'?'':'&session_id={CHECKOUT_SESSION_ID}'),
      metadata:{...args.metadata,...(curSlug()?{slug:curSlug()}:{}),checkout_ref:a.reference,collection_version:'1',currency}})})
  const result=await resumeCollection({reference:attempt.reference,client})
  if(result.session.paid) {
    reconcileCheckout(paymentAttempt(attempt.reference),result.session,result.session.id,result.account)
    return {id:attempt.reference,url:new URL(`/p/checkout/${attempt.reference}/return?s=${encodeURIComponent(curSlug())}`,args.cancelUrl).href}
  }
  if(result.expired || result.session.status==='complete') throw collectionError('collection_review')
  return {id:attempt.reference,url:client.provider==='authorize_net'?new URL(`/p/checkout/${attempt.reference}?s=${encodeURIComponent(curSlug())}`,args.cancelUrl).href:result.url}
}
const confirmSession = (s, sessionId) => (isLite
  ? retrieveConnectedSession({ sessionId })
  : retrieveSession({ settings: s, sessionId }))

if (isLite) {
  // Start (or resume) Express onboarding. Creates the connected account on first call, then returns
  // a one-time Stripe-hosted onboarding link the shop follows. Owner-only. Explicit try/catch (not
  // wrap()) so a Stripe rejection returns 500 instead of crashing the process.
  app.post('/api/stripe/connect', requireRole('owner'), async (req, res) => {
    try {
      const s = getSettings()
      let acct = s.stripe_account_id
      if (!acct) {
        acct = await createExpressAccount({ email: s.shop_email, shopName: s.shop_name, slug: curSlug() })
        setSetting('stripe_account_id', acct)
      }
      const origin = `${req.protocol}://${req.get('host')}`
      const url = await createAccountLink({ accountId: acct, origin })
      res.json({ url })
    } catch (e) { console.error('stripe-connect:', e.message); res.status(500).json({ error: e.message }) }
  })

  // Poll the connected account and cache whether it can take charges yet. Owner-only.
  app.get('/api/stripe/connect/status', requireRole('owner'), async (_req, res) => {
    try {
      const s = getSettings()
      if (!s.stripe_account_id) return res.json({ connected: false, charges_enabled: false })
      const a = await getConnectAccount({ accountId: s.stripe_account_id })
      setSetting('stripe_charges_enabled', a.charges_enabled ? '1' : '')
      res.json({ connected: true, charges_enabled: a.charges_enabled, details_submitted: a.details_submitted, payouts_enabled: a.payouts_enabled })
    } catch (e) { console.error('stripe-status:', e.message); res.status(500).json({ error: e.message }) }
  })

  // Stripe redirects the shop's browser back here when onboarding finishes. Their session cookie is
  // present (they started from the app), so the gate has set tenantStore and getSettings() hits the
  // right shop db. Cache the charge state, then bounce into the settings screen.
  app.get('/stripe/connect/return', async (_req, res) => {
    try {
      const s = getSettings()
      if (s.stripe_account_id) {
        const a = await getConnectAccount({ accountId: s.stripe_account_id })
        setSetting('stripe_charges_enabled', a.charges_enabled ? '1' : '')
      }
    } catch (e) { console.error('connect-return:', e.message) }
    res.redirect('/#/settings?stripe=connected')
  })

  // Stripe sends the shop here if the onboarding link expired — bounce back to settings to retry.
  app.get('/stripe/connect/refresh', (_req, res) => res.redirect('/#/settings?stripe=refresh'))
}

// The lite edition is a product people have to be sold, so its root is a marketing page rather than
// a redirect to a login box. Signed-in shops still land in the app (the shell below); only anonymous
// visitors to "/" see the pitch. Pro has no landing page, so it is unaffected.
// Lives in templates/, NOT public/ — express.static would otherwise serve /landing.html raw, with
// every __BRAND_NAME__ placeholder visible to anyone (or any crawler) who requested it directly.
const LANDING_FILE = join(ROOT, 'templates', 'landing.html')
let LANDING_HTML = null
const landingHtml = () => {
  if (LANDING_HTML) return LANDING_HTML
  LANDING_HTML = readFileSync(LANDING_FILE, 'utf8')
    .replaceAll('__BRAND_NAME__', BRAND_NAME)
    .replaceAll('__BRAND_TAG__', BRAND_TAG)
    .replaceAll('__ACCENT__', BRAND_ACCENT || '#2563eb')
    .replaceAll('__FAVICON__', faviconFor(BRAND_ACCENT || '#2563eb', (BRAND_NAME[0] || 'P').toUpperCase()))
  return LANDING_HTML
}
const hasLanding = () => EDITION === 'lite' && existsSync(LANDING_FILE)

/**
 * An unknown /api path answers in JSON, whatever the method.
 *
 * The API 404 lived inside the GET-only SPA catch-all, so a PUT, POST, PATCH or DELETE to a path
 * that does not exist fell through to Express's finalhandler and came back as an HTML error page —
 * `Cannot PUT /api/v1/customers/1`, Content-Type text/html — while docs/API.md promises "all
 * responses are JSON". An integrator's JSON.parse throws on the one response shape it was never
 * told about, which reads as a network fault rather than a wrong URL. Seen for real in this repo's
 * own e2e output before the fix.
 */
app.use('/api', (req, res) => res.status(404).json({
  error: `No such endpoint: ${req.method} /api${req.path === '/' ? '' : req.path}`,
  code: 'unknown_endpoint',
  docs: '/docs-api.html',
}))

/**
 * robots.txt is a real file, not the app shell.
 *
 * It fell through to the catch-all below, so a crawler asking for /robots.txt got 21 kB of HTML
 * with a 200, which every parser treats as "no rules". Pro is an app behind a login with nothing
 * to index; lite has a landing page at "/" that wants to be found, and nothing else.
 */
app.get('/robots.txt', (_req, res) => res.set('Cache-Control', 'public, max-age=3600').type('text/plain')
  .send(hasLanding() ? 'User-agent: *\nAllow: /$\nDisallow: /\n' : 'User-agent: *\nDisallow: /\n'))

app.get('/{*any}', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Unknown endpoint', code: 'unknown_endpoint' })
  // A path that names a file (/.env, /backup.sql, /package.json) or a dot-directory (/.git/HEAD)
  // is not a screen. express.static has already declined it, so it does not exist: say 404
  // rather than the shell with a 200, which reads to a scanner as "found" and to a monitor as "up".
  if (/(^|\/)\.[^/]/.test(req.path) || /\.[a-z0-9]{1,8}$/i.test(req.path)) {
    return res.status(404).type('text/plain').send('Not found')
  }
  // Anonymous visitor to the lite root → the sales page. req.tenant is set by the auth gate above.
  if (req.path === '/' && !req.tenant && hasLanding()) {
    return res.set('Cache-Control', 'no-cache').type('html').send(landingHtml())
  }
  // The shell must never be cached itself, so a new deploy's version stamp is always seen.
  res.set('Cache-Control', 'no-cache').type('html').send(shellHtml())
})

if (!existsSync(join(ROOT, 'public', 'index.html'))) console.warn('! public/index.html missing')

// Has the HTTP server actually reached "listening"? This single flag decides whether a stray
// error is survivable or fatal, and the distinction matters more than it looks.
//
// AFTER startup: every tenant shares this one process, so a throw in an after-response callback
// (a delivery bookkeeping write, a timer) must not take the whole fleet down — log and keep serving.
//
// BEFORE startup: the opposite. A failure here means the app never bound a port, so there is no
// event loop work left and Node exits — *with status 0*, because the handler below "handled" it.
// A zero exit is a lie to every supervisor there is: Docker, Fly, Render and any systemd unit with
// Restart=on-failure all read it as "finished successfully" and do not restart or raise an alarm.
// The shop owner sees a container that exited cleanly, no error, and no app. So a startup failure
// exits 1, loudly, with something the operator can act on.
let httpUp = false
// What an operator should DO about it, keyed off the error code. A startup failure a shop owner
// cannot act on is the same as no message at all, and these two account for almost all of them.
// Node may deliver a bind failure either as a synchronous throw from listen() or as an 'error'
// event on the server, so the advice lives here, on the one path both of them reach.
const startupAdvice = (err, port) => {
  if (err?.code === 'EADDRINUSE') {
    return (
      `Port ${port} is already in use.\n` +
      `  Another copy of PrintShopCRM is probably still running — stop it, or start this one\n` +
      `  on a different port:  PORT=8081 npm start`
    )
  }
  if (err?.code === 'EACCES') {
    return (
      `Permission denied binding port ${port}.\n` +
      `  Ports below 1024 need root. Use PORT=8080 and put nginx in front of it.`
    )
  }
  if (err?.code === 'SQLITE_CANTOPEN' || /SQLITE_CANTOPEN|unable to open database/i.test(err?.message || '')) {
    return (
      `The database file could not be opened.\n` +
      `  Check that PSC_DB points somewhere this user can write, and that the directory exists.`
    )
  }
  if (err?.code === 'EROFS' || err?.code === 'EACCES_FS') return 'The data directory is read-only.'
  return null
}
const fatalStartup = (what, err) => {
  console.error(`\n  PrintShopCRM could not start — ${what}`)
  const advice = startupAdvice(err, PORT)
  if (advice) console.error(`\n  ${advice}\n`)
  console.error(`  ${(err && (err.stack || err.message)) || err}\n`)
  process.exit(1)
}
process.on('unhandledRejection', (reason) => {
  if (!httpUp) return fatalStartup('an unhandled rejection during startup', reason)
  console.error('unhandledRejection:', reason && (reason.stack || reason.message || reason))
})
process.on('uncaughtException', (err) => {
  if (!httpUp) return fatalStartup('an uncaught exception during startup', err)
  console.error('uncaughtException:', err && (err.stack || err.message || err))
})
// Graceful shutdown so a deploy drains in-flight work instead of hard-killing it.
let shuttingDown = false
const shutdown = (sig) => {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`\n  ${sig} — draining…`)
  // Stop accepting, then hang up the live sockets. server.close() waits for EVERY connection to
  // end and an upgraded WebSocket never ends on its own, so a single open browser tab used to
  // carry every deploy all the way to the hard exit below — 8016ms measured, versus 14ms with no
  // tab open — and that hard exit is what severs an in-flight request. The graceful path only
  // existed on paper until the live layer was taught to let go.
  server.close(() => { shutdownImportCheckpoints().finally(() => process.exit(0)) })
  closeRealtime()
  setTimeout(() => process.exit(0), 8000).unref() // never hang a deploy
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

const server = createServer(app)
initRealtime(server, { authEnabled: AUTH_ENABLED, getSessionTenant })
// WS server + HTTP server error listeners, so a socket-level error can't become an uncaught throw.
// A bind failure is not a socket hiccup though — it means we are not serving anyone, so say which
// port and what to do about it, and exit non-zero so the supervisor treats it as the failure it is.
server.on('error', (e) => {
  if (!httpUp) return fatalStartup(`the HTTP server could not start on port ${PORT}`, e)
  console.error('http server error:', e && e.message)
})
// Bound outbound-connection safety: cap how long a request can occupy the process.
server.requestTimeout = 30000
server.headersTimeout = 35000
/**
 * Terminal error handler. Without one, Express answers unexpected throws with its default HTML
 * page — which carries a full stack trace and absolute server paths straight to the browser.
 */
app.use((err, req, res, _next) => {
  // The stack, like the other three handlers in this file (fatalStartup, unhandledRejection,
  // uncaughtException) — this was the only one that dropped it, and it is the one that catches
  // every unexpected throw out of every route, so every 500 in production was a single
  // unattributable line. err.code too, because this handler branches on it eleven lines down.
  // Nothing leaves the process: the response body is still the generic text built below.
  // A stack for what is actually unexpected. An 'Order not found' the route threw on purpose (a
  // status below 500) printed one too, and a page of those buries the real 500 beside it.
  { const st = Number(err?.status || err?.statusCode) || 500; console.error('unhandled:', req.method, req.path, err?.code || '', (err && ((st >= 500 ? err.stack : '') || err.message)) || err) }
  // A route that throws AFTER it has started writing cannot be given a status any more — but it
  // must still be finished. This returned without res.end(), so the socket stayed open with no FIN
  // and no terminating chunk until the client gave up (measured at 75s on the export path), and
  // every retry leaked another socket, response object and open SQLite cursor. Ending the response
  // is the least a half-written reply is owed; a route that wants to say more about the failure
  // has to do it before this point, as /api/export/all.json now does.
  if (res.headersSent) { try { res.end() } catch { /* already gone */ } return }
  // multer throws a MulterError with a .code but no .status, so an over-size upload fell through to
  // the generic 500 "something went wrong" — when the real, actionable answer is "that file is too
  // big". Map its limit codes to the right status and a message the uploader can act on.
  if (err?.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'That file is too large.' })
    return res.status(400).json({ error: 'That upload was rejected — check the file and try again.' })
  }
  // …and the failures busboy raises as PLAIN Errors, which had no name and no code to branch on and
  // so fell through to the generic 500 below. A body that stops early or arrives malformed is the
  // CLIENT's half of the upload failing — a dropped wifi connection halfway through a 40 MB proof
  // is the commonest upload failure a print shop has. Answering "Something went wrong on our end."
  // sends the shop to support instead of to Retry, and logs a stack that buries real 500s.
  if (/^(Unexpected end of form|Request aborted|Request closed|Multipart: Boundary not found)$/.test(String(err?.message || ''))) {
    return res.status(400).json({
      code: 'upload_incomplete',
      error: 'That upload did not finish — it was cut off before the whole file arrived. Check your connection and try again.',
    })
  }
  // A shop whose database file has gone missing is not "something went wrong on our end" — it is
  // one specific thing, with one specific fix, and the person reading it is the owner of the shop
  // that is down. Say which failure it is and name the tool, the same way the startup banner does.
  if (err?.code === 'tenant_db_missing') {
    return res.status(503).json({
      code: 'tenant_db_missing',
      error: 'This shop\'s database is not on disk. Nothing has been overwritten — restore it from a snapshot with `npm run restore`, then reload.',
    })
  }
  // The three write failures that stop a shop saving ANYTHING are each one specific thing with one
  // specific fix, and the person reading the message is the owner of the shop that is down. /health
  // and canWrite() have named all three for releases; every route answered "Something went wrong on
  // our end.", which names nothing and offers nothing. Same rule as tenant_db_missing above.
  //
  // Reads keep working through all three, so nothing looks wrong until someone saves: the board
  // paints, the dashboard paints, sign-in works, and then an estimate will not save and a recorded
  // cheque disappears. node:sqlite reports these as ERR_SQLITE_ERROR carrying an errcode — 13
  // SQLITE_FULL, 8 SQLITE_READONLY, 5 SQLITE_BUSY — and multer's disk storage and every fs write
  // report ENOSPC / EACCES / EROFS directly. 503 rather than 500: it is the server's condition,
  // and it is expected to change once the operator acts.
  const status0 = Number(err?.status || err?.statusCode) || 500
  const m = String(err?.message || '')
  // Only for an UNEXPECTED failure. A deliberate 4xx carries its own actionable message, and
  // EACCES in particular has many sources that are not this — gating on 5xx keeps the mapping to
  // the case it was written for: a write that threw where nothing expected one to.
  if (status0 >= 500) {
    if (err?.errcode === 13 || err?.code === 'ENOSPC' || /disk is full|database or disk is full|no space/i.test(m)) {
      return res.status(503).json({ code: 'disk_full', error: 'The disk holding this shop\u2019s data is full, so this change could not be saved. Free space on the server \u2014 old files under data/backups are the usual cause \u2014 then try again.' })
    }
    if (err?.errcode === 8 || err?.code === 'EROFS' || err?.code === 'EACCES' || /readonly database|read-only file system/i.test(m)) {
      return res.status(503).json({ code: 'db_readonly', error: 'This shop\u2019s data directory is read-only, so this change could not be saved. Check that it still belongs to the account the service runs as, then try again.' })
    }
    if (err?.errcode === 5 || /database is locked|database is busy/i.test(m)) {
      return res.status(503).json({ code: 'db_busy', error: 'The database was busy and this change was not saved. Try again in a moment \u2014 if it keeps happening, another process is holding it open.' })
    }
    // SQLITE_CANTOPEN (14) and the process-wide descriptor limits. The app holds four descriptors
    // per shop for the life of the process and opens every shop at boot, so a box with enough
    // shops on it simply runs out — and the shop that happens to be opened after the limit is hit
    // is 100% dark, with its owner logging in fine and every screen answering "Something went
    // wrong on our end." The three branches above name what the operator must do; this one did
    // not exist, so the one failure whose fix is a single config line read as a bug in the app.
    if (err?.errcode === 14 || err?.code === 'EMFILE' || err?.code === 'ENFILE' || /unable to open database file/i.test(m)) {
      return res.status(503).json({ code: 'db_unopenable', error: 'This shop\u2019s database could not be opened \u2014 the server has run out of file handles. Raise LimitNOFILE on the service (the shipped unit sets 524288) and restart it; nothing was lost.' })
    }
    // SQLITE_CORRUPT (11) and SQLITE_NOTADB (26): the file opened, and its pages are damaged. This
    // is the one failure in the family that the operator cannot fix by changing a setting — the
    // answer is a restore — and it was the only one with no branch. A shop with a damaged database
    // signs in perfectly well and then every screen, including the app shell, answers 500
    // "Something went wrong on our end.", which names nothing and offers nothing, while the branch
    // immediately above for a MISSING file names `npm run restore`. Same shop, same remedy, two
    // completely different experiences depending on whether the file was deleted or damaged.
    if (err?.errcode === 11 || err?.errcode === 26 || /disk image is malformed|file is not a database|file is encrypted or is not a database/i.test(m)) {
      return res.status(503).json({ code: 'db_corrupt', error: 'This shop\u2019s database is damaged and cannot be read. Nothing has been overwritten \u2014 restore it from a snapshot with `npm run restore`, then reload. If you have no snapshot, stop the service before doing anything else.' })
    }
  }
  const status = status0
  // Deliberate 4xx errors carry a message the caller needs to act on ("url must be http(s)",
  // "unknown event"). Only 5xx gets the generic text — those can leak internals.
  if (status < 500 && err?.expose && err.message) return res.status(status).json({ error: String(err.message).slice(0, 300) })
  res.status(status).json({ error: status === 413 ? 'That upload is too large.' : 'Something went wrong on our end.' })
})

server.listen(...(HOST ? [PORT, HOST] : [PORT]), () => {
  httpUp = true // from here on, a stray throw is survivable — see the note by fatalStartup
  const s = getSettings()
  console.log(`\n  ${s.brand_name} — ${s.brand_tagline}`)
  console.log(`  → http://${HOST || 'localhost'}:${PORT}   (ws /ws live${HOST ? `, bound to ${HOST} only` : ''})\n`)

  // Every link this server emails has to name a host, and without PSC_PUBLIC_URL that host comes
  // from somewhere less trustworthy.
  //
  // This warning used to say all of them come from the request's Host header. That stopped being
  // true when reset and welcome moved to trustedOrigin(), which prefers the origin an owner has
  // actually signed in on — so the account-takeover this warning was written for is closed either
  // way. Saying it anyway trains an operator to discount the warning, and the links it is STILL
  // right about are the ones going to customers. Name those.
  // Rate limiting only works if the client IP is real, and with trust-proxy on it comes from an
  // X-Forwarded-For header the CLIENT can set. That is correct behind nginx, Caddy, Fly or Render,
  // which overwrite it — and it is a hole with nothing in front, because a rotating forged header
  // gives an attacker one fresh bucket per fake IP on signup, password reset, lead capture and the
  // embed chat that spends the shop's own model credit.
  //
  // The default stays 1: flipping it would break https link-building on every existing proxied
  // install that has not set PSC_PUBLIC_URL. So say it instead, and only to the operator who never
  // chose — the documented proxied deployments (fly.toml, render.yaml, the INSTALL .env) all set
  // it explicitly now, so this stays quiet for them and means something when it does appear.
  if (AUTH_ENABLED && app.get('trust proxy') && !String(process.env.PSC_TRUST_PROXY || '').trim()) {
    console.warn('  ⚠ PSC_TRUST_PROXY is on by default, so the client IP is read from the')
    console.warn('     X-Forwarded-For header. If this port is published straight to the internet')
    console.warn('     with nothing in front of it, a caller sets that header themselves and walks')
    console.warn('     past every signup, password-reset, lead-capture and embed-chat rate limit.')
    console.warn('     Behind nginx/Caddy/Fly/Render: set PSC_TRUST_PROXY=1 to silence this.')
    console.warn('     Exposed directly:              set PSC_TRUST_PROXY=0.\n')
  }

  if (AUTH_ENABLED && !String(process.env.PSC_PUBLIC_URL || '').trim()) {
    console.warn('  ⚠ PSC_PUBLIC_URL is not set. Proof-approval, pay and staff-invite links are built')
    console.warn('     from the request Host header, which is chosen by whoever sent the request.')
    console.warn('     (Password-reset and welcome links use the origin your owner signed in on.)')
    console.warn(`     Set it to this install's real address:  PSC_PUBLIC_URL=https://shop.example.com\n`)
  }

  // The fatal check above only fires when PSC_AUTH is set — and the commonest way to get here
  // wrongly is that NOTHING in the environment was read. `node server.mjs` does not load .env
  // (only the npm scripts pass --env-file-if-exists), so a self-hoster who wrote a .env and
  // started the app that way got: no login, the database inside the app directory, and this
  // in-repo secret — which is published on GitHub, so every estimate, pay, proof and work-ticket
  // link is forgeable by anyone who can count. Say both things out loud, every boot.
  if (SECRET === 'preview-secret-change-in-prod') {
    console.warn('  ⚠ PSC_SECRET is the built-in development value, which is public in the source.')
    console.warn('     Every customer link this install signs can be forged. Set PSC_SECRET before anyone real uses it.')
    if (!AUTH_ENABLED) console.warn('     (If you meant to load a .env, start with `npm start` — `node server.mjs` does not read it.)')
    console.warn('')
  }
  if (!AUTH_ENABLED) {
    console.warn('  ⚠ PSC_AUTH is not set, so there is NO LOGIN — anyone who can reach this port has full access,')
    console.warn('     including the whole API. That is fine on a private machine and nowhere else. Set PSC_AUTH=1.\n')
  }

  // Touch every shop's database once, now. A migration that throws on one shop's real data is
  // discovered HERE — at deploy time, where /health reports it and ship.sh can roll back —
  // instead of on that shop's first request tomorrow morning, invisibly. These are the same
  // handles the automation tick opens moments later, so it costs nothing extra. It must never be
  // fatal: one bad shop cannot be allowed to stop the process serving all the others.
  if (AUTH_ENABLED) {
    for (const slug of activeTenantSlugs()) {
      try { openTenantDb(slug) } catch (e) {
        console.error(`  ⚠ shop database unavailable: ${slug} — ${(e && e.message) || e}`)
      }
    }
    if (brokenTenants.size) {
      console.error(`  ⚠ ${brokenTenants.size} shop(s) cannot open their database. /health reports degraded, and /health?strict=1 — which deploy/ship.sh polls — is 503 until they can.\n`)
    }
  }

  // Time-based automations. Printavo sells these as a top-tier feature; here it's a loop.
  // Each timed trigger checks the run log before firing, so restarting won't re-nag anyone.
  const TICK_MS = Number(process.env.PSC_TICK_MS) || 5 * 60 * 1000

  // Housekeeping that belongs on a daily cadence rather than every tick. In-process only: a
  // restart just means the sweep runs once more than strictly needed, which is harmless.
  let lastDailySweep = 0
  const dueForDailySweep = () => Date.now() - lastDailySweep > 24 * 60 * 60 * 1000
  const markDailySweepDone = () => { lastDailySweep = Date.now() }
  const runTick = async () => {
    try {
      if (AUTH_ENABLED) purgeExpiredSessions() // keep control.db's sessions table from growing forever
      // In lite, automations ARE the $99 Print Shop Control Automation tier, so the tick runs only
      // for shops on that plan (plus live trials). Free and $40 shops keep a fully manual tool —
      // their seeded rules stay inert. Lite also skips the platform marketing drip below.
      if (AUTH_ENABLED) {
        // Multi-tenant: the tick must run INSIDE each shop's own database, or it hits the empty
        // default db and no shop's time-based automations ever fire. Iterate every eligible tenant.
        // node:sqlite is SYNCHRONOUS, so this loop used to hold the event loop for the SUM of
        // every shop's tick — nothing else in the process ran, for any tenant, until it finished.
        // Measured ~8ms per modest shop: 1000 shops froze the whole fleet for ~8s every 5 minutes,
        // and one shop that had just CSV-imported years of history pushed a single pass past 6
        // minutes. Yielding doesn't reduce total CPU; it converts one long outage into interleaved
        // work, so a request arriving mid-tick waits for ONE shop's tick instead of all of them.
        let total = 0
        let qboPushed = 0
        let pruned = 0
        // Decide ONCE, before the loop. Two bugs lived in asking per-shop and marking after:
        // markDailySweepDone() below sat OUTSIDE the `if`, so it reset the clock on EVERY 5-minute
        // tick and dueForDailySweep() was therefore only ever true on the first tick after boot —
        // the retention sweep ran once per process lifetime and then never again, on the
        // multi-tenant path that every real install runs. And re-evaluating it per shop meant a
        // pass that crossed the 24h boundary swept some shops and not others.
        const sweepDue = dueForDailySweep()
        for (const slug of automationTenantSlugs({ lite: EDITION === 'lite' })) {
          try { total += withTenant(slug, () => tick(autoDeps)).length }
          catch (e) { console.error(`  tick failed for ${slug}:`, e.message) }
          // Webhook history retention. Once a day, not every tick — it's housekeeping, and on a
          // large fleet running it every 5 minutes is a lot of scanning for nothing.
          if (sweepDue) {
            try { pruned += withTenant(slug, () => pruneWebhookDeliveries()) }
            catch (e) { console.error(`  webhook prune failed for ${slug}:`, e.message) }
          }
          // QBO reconciliation queue: retries are network-bound and awaited, so they don't
          // extend the synchronous per-shop tick — the event loop stays free during each push.
          try { qboPushed += await withTenant(slug, () => processQboQueue()) }
          catch (e) { console.error(`  qbo queue failed for ${slug}:`, e.message) }
          // Durable webhook retries: re-attempt any delivery whose backoff has elapsed. A retry
          // used to be an in-process timer that a deploy dropped; now it survives a restart.
          try { withTenant(slug, () => retryDueWebhooks()) }
          catch (e) { console.error(`  webhook retry failed for ${slug}:`, e.message) }
          await new Promise((r) => setImmediate(r)) // hand the event loop back between shops
        }
        if (total) console.log(`  automations: ${total} fired across tenants`)
        if (qboPushed) console.log(`  qbo: ${qboPushed} invoice(s) synced`)
        if (pruned) console.log(`  webhook history: ${pruned} old deliver{y,ies} pruned`)
        if (sweepDue) markDailySweepDone() // only when it actually swept
      } else if (EDITION !== 'lite') {
        const fired = tick(autoDeps)
        if (fired.length) console.log(`  automations: ${fired.length} fired — ${fired.slice(0, 4).join(', ')}`)
        await processQboQueue().catch((e) => console.error('  qbo queue failed:', e.message))
        try { retryDueWebhooks() } catch (e) { console.error('  webhook retry failed:', e.message) }
        if (dueForDailySweep()) {
          const n = pruneWebhookDeliveries()
          if (n) console.log(`  webhook history: ${n} old deliveries pruned`)
          markDailySweepDone()
        }
      }
      // Platform-level: fire any due marketing nurture emails (approved by Cole 2026-07-27; re-enabled
      // 2026-07-28 after a review pause). Not a per-tenant concern, so it runs once per tick. This is
      // the pro funnel's drip — lite is a separate product with its own list, so it stays out.
      if (AUTH_ENABLED && EDITION !== 'lite') runNurtureDrip().then((r) => { if (r.sent) console.log(`  nurture: ${r.sent} drip email(s) sent`) }).catch((e) => console.error('  nurture drip failed:', e.message))
    } catch (e) { console.error('  automation tick failed:', e.message) }
  }
  // The tick now yields, so a slow pass can still be running when the next interval fires. Without
  // this guard the passes would overlap and pile up on exactly the fleets that are already slow.
  let tickRunning = false
  const runTickGuarded = async () => {
    if (tickRunning) { console.log('  automation tick still running — skipping this interval'); return }
    tickRunning = true
    try { await runTick() } finally { tickRunning = false }
  }
  setTimeout(runTickGuarded, 4000).unref?.()
  setInterval(runTickGuarded, TICK_MS).unref?.()

  // Warm the AI availability check off the request path, so Autopilot's first run doesn't
  // pay the model-probe latency (and stays instant when the model is offline).
  aiStatus(true).catch(() => {})
})

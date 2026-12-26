import { initPaymentCollectionSchema } from './payment-collection-schema.mjs'
import { API_RETRY_SCHEMA } from './api-retries.mjs'
import { initAddressSchema } from './addresses.mjs'
import { initPaymentTermsSchema } from './payment-terms.mjs'
import { initBillingRecipientSchema } from './billing-recipient-schema.mjs'
import { initShippingSchema } from './shipping-schema.mjs'
import { initEstimateApprovalSchema, DEFAULT_ESTIMATE_TERMS } from './estimate-approval-schema.mjs'
import { initEstimateCopySchema } from './estimate-copy-schema.mjs'
import { initSlackOperator } from './slack-operator-schema.mjs'
import { initCostingSchema } from './costing-schema.mjs'
import { initProductionSchema } from './production-schema.mjs'
import { isoInZone, addDaysIso, requestZoneHint, utcStampOfLocalMidnight } from './shop-time.mjs'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, existsSync, statSync, openSync, readSync, closeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AsyncLocalStorage } from 'node:async_hooks'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const DB_PATH = process.env.PSC_DB || join(ROOT, 'data', 'printshop.db')

// This runs at import, before any error handling in server.mjs is installed, so a bad PSC_DB
// surfaced as a raw Node stack trace ending in mkdirSync — nothing a shop owner could act on,
// and it is the single most likely way a first self-hosted start fails: a path that does not
// exist, or a Docker/Fly volume that was not mounted where the config says it is.
try {
  mkdirSync(dirname(DB_PATH), { recursive: true })
} catch (err) {
  const why =
    err?.code === 'EACCES' || err?.code === 'EPERM'
      ? 'this user does not have permission to write there'
      : err?.code === 'EROFS'
        ? 'that location is read-only — on Docker, Fly or Render it usually means the persistent volume is not mounted'
        : err?.code === 'ENOTDIR'
          ? 'part of that path is a file, not a directory'
          : err?.message || String(err)
  console.error(`\n  PrintShopCRM could not create its data directory:\n    ${dirname(DB_PATH)}\n`)
  console.error(`  ${why}.\n`)
  console.error(`  PSC_DB is currently ${process.env.PSC_DB ? `set to ${DB_PATH}` : `unset, so it defaults to ${DB_PATH}`}.`)
  console.error(`  Point it somewhere writable, for example:  PSC_DB=./data/printshop.db npm start\n`)
  process.exit(1)
}

/**
 * Is this file actually a database?
 *
 * Sixteen bytes off the front. Every SQLite file on earth begins with the same header string.
 *
 * This lived in lib/tenants.mjs, private to it, and guarded control.db and every per-shop
 * database — but not the default handle opened below, which in a single-shop install IS the whole
 * shop. tenants.mjs imports from this file, so it could never have imported back. A rule every
 * opener owes belongs where every opener can reach it, which is the same reason statusForStage
 * and stampShipDate live here.
 */
export const isSqliteFile = (path) => {
  let fd
  try {
    if (statSync(path).size === 0) return false
    fd = openSync(path, 'r')
    const b = Buffer.alloc(16)
    return readSync(fd, b, 0, 16, 0) === 16 && b.toString('latin1') === 'SQLite format 3\0'
  } catch { return false } finally { try { if (fd !== undefined) closeSync(fd) } catch { /* nothing to close */ } }
}

/* ---------- multi-tenant DB routing ----------
 * Each shop gets its own SQLite database (complete data + config isolation — "every shop
 * a unique system"). A request runs inside tenantStore.run({ db }), and the query helpers
 * below resolve the current tenant's handle from it. Outside any tenant context (dev, seed,
 * one-off scripts) they fall back to the default db. */
export const tenantStore = new AsyncLocalStorage()
let defaultDb = null
export const getDb = () => tenantStore.getStore()?.db || defaultDb
export const setDefaultDb = (d) => { defaultDb = d }

export const SCHEMA = API_RETRY_SCHEMA + `
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  company TEXT,
  notes TEXT,
  tags TEXT DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS estimates (
  id INTEGER PRIMARY KEY,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  estimate_number TEXT UNIQUE,
  status TEXT DEFAULT 'draft',
  items TEXT DEFAULT '[]',
  subtotal REAL DEFAULT 0,
  tax REAL DEFAULT 0,
  total REAL DEFAULT 0,
  notes TEXT,
  sent_at DATETIME,
  approved_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY,
  estimate_id INTEGER REFERENCES estimates(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  invoice_number TEXT UNIQUE,
  status TEXT DEFAULT 'unpaid',
  amount_due REAL DEFAULT 0,
  amount_paid REAL DEFAULT 0,
  due_date DATE,
  paid_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER REFERENCES invoices(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  method TEXT DEFAULT 'other',
  note TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  estimate_id INTEGER REFERENCES estimates(id) ON DELETE SET NULL,
  invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  job_number TEXT UNIQUE,
  title TEXT,
  status TEXT DEFAULT 'active',
  stage TEXT DEFAULT 'new',
  decoration TEXT,
  art_files TEXT DEFAULT '[]',
  sizes TEXT DEFAULT '{}',
  quantities TEXT,
  due_date DATE,
  notes TEXT,
  assigned_to TEXT,
  rush INTEGER DEFAULT 0,
  sort_order REAL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS art_versions (
  id INTEGER PRIMARY KEY,
  job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  filename TEXT,
  original_name TEXT,
  mime TEXT,
  size INTEGER,
  status TEXT DEFAULT 'draft',
  notes TEXT,
  sent_at DATETIME,
  decided_at DATETIME,
  decided_by TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Source artwork and machine handoff files are independent of customer-facing proof versions.
-- A technical release records staff review, not a claim that a machine has validated the file.
CREATE TABLE IF NOT EXISTS art_assets (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('source','production')),
  filename TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size > 0),
  sha256 TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_by_id INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_art_assets_job ON art_assets(job_id,id);
CREATE TRIGGER IF NOT EXISTS trg_art_assets_immutable BEFORE UPDATE ON art_assets
  BEGIN SELECT RAISE(ABORT,'Artwork asset metadata is immutable; upload a new file'); END;

CREATE TABLE IF NOT EXISTS art_releases (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  art_revision INTEGER NOT NULL,
  proof_id INTEGER REFERENCES art_versions(id) ON DELETE SET NULL,
  proof_snapshot TEXT NOT NULL,
  source_manifest TEXT NOT NULL,
  production_manifest TEXT NOT NULL,
  specs TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL,
  reviewed_by_id INTEGER,
  reviewed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT,
  revoked_reason TEXT,
  revoked_by TEXT,
  revoked_by_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_art_releases_job ON art_releases(job_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_art_releases_active ON art_releases(job_id) WHERE revoked_at IS NULL;
CREATE TRIGGER IF NOT EXISTS trg_art_releases_immutable BEFORE UPDATE ON art_releases
  WHEN NEW.id IS NOT OLD.id OR NEW.job_id IS NOT OLD.job_id OR NEW.art_revision IS NOT OLD.art_revision
    OR (NEW.proof_id IS NOT OLD.proof_id AND NEW.proof_id IS NOT NULL)
    OR NEW.proof_snapshot IS NOT OLD.proof_snapshot OR NEW.source_manifest IS NOT OLD.source_manifest
    OR NEW.production_manifest IS NOT OLD.production_manifest OR NEW.specs IS NOT OLD.specs
    OR NEW.notes IS NOT OLD.notes OR NEW.reviewed_by IS NOT OLD.reviewed_by
    OR NEW.reviewed_by_id IS NOT OLD.reviewed_by_id OR NEW.reviewed_at IS NOT OLD.reviewed_at
    OR (OLD.revoked_at IS NOT NULL AND (NEW.revoked_at IS NOT OLD.revoked_at
      OR NEW.revoked_reason IS NOT OLD.revoked_reason OR NEW.revoked_by IS NOT OLD.revoked_by OR NEW.revoked_by_id IS NOT OLD.revoked_by_id))
  BEGIN SELECT RAISE(ABORT,'Artwork release snapshots are immutable'); END;
CREATE TRIGGER IF NOT EXISTS trg_art_release_proof_delete BEFORE DELETE ON art_versions
  BEGIN UPDATE art_releases SET revoked_at=CURRENT_TIMESTAMP,revoked_reason='Referenced customer proof deleted',revoked_by='System'
    WHERE proof_id=OLD.id AND revoked_at IS NULL; END;

-- A browser retry returns the existing draft instead of duplicating its files and proof.
-- Keep the receipt after proof deletion so a reused row id cannot adopt that request.
CREATE TABLE IF NOT EXISTS mockup_composition_receipts (
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  proof_id INTEGER REFERENCES art_versions(id) ON DELETE SET NULL,
  proof_filename TEXT NOT NULL,
  proof_sha256 TEXT NOT NULL,
  proof_version INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  composition_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(job_id,request_id)
);
CREATE INDEX IF NOT EXISTS idx_mockup_composition_proof ON mockup_composition_receipts(proof_id);
CREATE TRIGGER IF NOT EXISTS trg_mockup_composition_receipts_immutable BEFORE UPDATE ON mockup_composition_receipts
  WHEN NEW.job_id IS NOT OLD.job_id OR NEW.request_id IS NOT OLD.request_id OR NEW.request_hash IS NOT OLD.request_hash
    OR (NEW.proof_id IS NOT OLD.proof_id AND NEW.proof_id IS NOT NULL)
    OR NEW.proof_filename IS NOT OLD.proof_filename OR NEW.proof_sha256 IS NOT OLD.proof_sha256
    OR NEW.proof_version IS NOT OLD.proof_version OR NEW.revision IS NOT OLD.revision
    OR NEW.composition_json IS NOT OLD.composition_json OR NEW.created_at IS NOT OLD.created_at
  BEGIN SELECT RAISE(ABORT,'Mockup composition receipts are immutable'); END;

CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE,
  type TEXT,
  description TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- One-shot DATA restatements, latched so they run exactly once per database.
-- Schema migrations are idempotent by construction (a guarded ALTER, a CREATE ... IF NOT EXISTS).
-- Rewriting somebody's DATA is not: applyMigrations runs on every process start, so an UPDATE
-- guarded by "does this still look untouched?" re-fires forever, and any value a person later
-- types that happens to satisfy the predicate is silently rewritten again on the next restart.
CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY,
  contact_id INTEGER,
  to_email TEXT,
  subject TEXT,
  body TEXT,
  kind TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS opportunities (
  id INTEGER PRIMARY KEY,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  estimate_id INTEGER REFERENCES estimates(id) ON DELETE SET NULL,
  title TEXT,
  stage TEXT DEFAULT 'lead',
  value REAL DEFAULT 0,
  source TEXT DEFAULT 'manual',
  notes TEXT,
  sort_order REAL DEFAULT 0,
  won_at DATETIME,
  lost_at DATETIME,
  lost_reason TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
  direction TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'email',
  subject TEXT,
  body TEXT,
  kind TEXT,
  read INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Outbound webhook subscriptions (public API). events is a comma list of trigger names or '*'.
-- secret signs every delivery (X-PSC-Signature: sha256=…) so receivers can verify origin.
CREATE TABLE IF NOT EXISTS webhook_subscriptions (
  id INTEGER PRIMARY KEY,
  url TEXT NOT NULL,
  events TEXT DEFAULT '*',
  secret TEXT NOT NULL,
  active INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id INTEGER PRIMARY KEY,
  subscription_id INTEGER REFERENCES webhook_subscriptions(id) ON DELETE CASCADE,
  event TEXT,
  payload TEXT,
  status TEXT DEFAULT 'pending',
  attempts INTEGER DEFAULT 0,
  last_error TEXT,
  delivered_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- QuickBooks reconciliation queue: every push attempt is a row a human can see, retry, or fix.
-- The incumbents' QBO syncs fail silently and bookkeepers re-key by hand; this one keeps receipts.
CREATE TABLE IF NOT EXISTS qbo_sync (
  id INTEGER PRIMARY KEY,
  entity TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  action TEXT DEFAULT 'push',
  status TEXT DEFAULT 'pending',
  qbo_id TEXT,
  error TEXT,
  attempts INTEGER DEFAULT 0,
  next_attempt_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Shop-floor scan events. A scan is a timestamped stage transition made from a phone; the deltas
-- between production scans are the labor ACTUALS that turn ROI from an estimate into a measurement.
CREATE TABLE IF NOT EXISTS job_scans (
  id INTEGER PRIMARY KEY,
  job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE,
  from_stage TEXT,
  to_stage TEXT,
  actor TEXT,
  note TEXT,
  -- 'scan' = a physical scan on the floor (counts as a labor measurement) | 'board' = a kanban
  -- drag | 'api'. Only 'scan' feeds ROI actuals; see lib/roi.mjs laborActualMinutes.
  source TEXT DEFAULT 'board',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- The shop's own price sheets, in whatever shape its trade uses. A matrix has NO built-in meaning:
-- the row and column headers are free text ("11 oz mug", "Both sides", "1–11"), and the cells are
-- prices. This is what lets a shop that sells mug printing or laser engraving hold its real pricing
-- instead of bending it into a screen-printing calculator. See lib/matrices.mjs.
--
-- The grid is stored DENSE and POSITIONAL (cells[r][c]) rather than keyed by header text, so
-- renaming a column or reordering rows can never orphan a price.
CREATE TABLE IF NOT EXISTS price_matrices (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  row_label TEXT DEFAULT 'Quantity',      -- what the rows mean, in the shop's words
  col_label TEXT DEFAULT 'Option',        -- what the columns mean
  -- 'piece' = the cell is a per-piece price (line total = price × qty)
  -- 'flat'  = the cell is the whole charge for the line, whatever the quantity
  unit TEXT DEFAULT 'piece',
  grid_rows TEXT DEFAULT '[]',            -- JSON array of row header strings
  grid_cols TEXT DEFAULT '[]',            -- JSON array of column header strings
  cells TEXT DEFAULT '[]',                -- JSON 2-D array of numbers, null = no price set
  is_default INTEGER DEFAULT 0,           -- pre-selected on new quotes; at most one row has this
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_webhook_del_sub ON webhook_deliveries(subscription_id, created_at);
-- Retention sweep filters on created_at alone, which the composite index above can't serve.
CREATE INDEX IF NOT EXISTS idx_webhook_del_created ON webhook_deliveries(created_at);
CREATE INDEX IF NOT EXISTS idx_qbo_sync_status ON qbo_sync(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_job_scans_job ON job_scans(job_id, created_at);

CREATE INDEX IF NOT EXISTS idx_est_contact ON estimates(contact_id);
CREATE INDEX IF NOT EXISTS idx_inv_contact ON invoices(contact_id);
CREATE INDEX IF NOT EXISTS idx_jobs_stage ON jobs(stage);
CREATE INDEX IF NOT EXISTS idx_jobs_contact ON jobs(contact_id);
-- Profitability asks each run which other runs share its order. Without this that is a full scan
-- of jobs PER JOB, and /api/roi blocked the event loop for 18.7s on a five-year shop.
CREATE INDEX IF NOT EXISTS idx_jobs_estimate ON jobs(estimate_id);
CREATE INDEX IF NOT EXISTS idx_act_contact ON activities(contact_id);
-- The dashboard and the activity feed both ORDER BY created_at DESC, id DESC with no filter, and
-- job timelines filter by job_id — all full scans of a table that grows without bound (one prod
-- shop is past 100k rows). The recent-activity feed alone was ~160ms of blocked event loop on the
-- dashboard, which every shop hits on login; these take it to single-digit milliseconds.
CREATE INDEX IF NOT EXISTS idx_act_recent ON activities(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_act_job ON activities(job_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_art_job ON art_versions(job_id);
CREATE INDEX IF NOT EXISTS idx_pay_invoice ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_inv_status_due ON invoices(status, due_date);
CREATE INDEX IF NOT EXISTS idx_msg_contact_dir ON messages(contact_id, direction);
-- Contact lookup is by lower(email) and lower(name) in a dozen places — the CSV order import
-- matches every row that way, the receptionist and the assistant resolve a customer that way, and
-- the unauthenticated embed/quickquote paths hit it too. Without an index each is a full scan, so
-- a 3,000-row import ran 6,000 scans inside one synchronous transaction and froze the event loop
-- for the whole fleet for seconds to minutes. Expression indexes on the exact match expressions
-- used (measured 2,449ms → 14ms on the import loop).
CREATE INDEX IF NOT EXISTS idx_contacts_lower_email ON contacts(lower(email));
CREATE INDEX IF NOT EXISTS idx_contacts_lower_name ON contacts(lower(name));
`

/* ---------- query helpers (resolve the current tenant's db per request) ---------- */

/**
 * Guard against under-binding a statement.
 *
 * node:sqlite does NOT throw when fewer arguments are passed than there are `?` placeholders — it
 * binds the tail to NULL. An Autopilot INSERT shipped with 16 placeholders and 15 arguments, which
 * silently shifted every column after the tenth and corrupted every job it created for weeks. This
 * turns that failure mode into a loud one. Counts `?` outside string literals and comments; named
 * parameters and statements bound with a single object are left alone.
 */
const countPlaceholders = (sql) =>
  (String(sql)
    .replace(/'(?:[^']|'')*'/g, "''")      // strip single-quoted literals
    .replace(/"(?:[^"]|"")*"/g, '""')      // strip quoted identifiers
    .replace(/--[^\n]*/g, '')              // strip line comments
    .replace(/\/\*[\s\S]*?\*\//g, '')      // strip block comments
    .match(/\?/g) || []).length

const checkParams = (sql, p) => {
  if (p.length === 1 && p[0] !== null && typeof p[0] === 'object' && !Array.isArray(p[0])) return // named/object binding
  const want = countPlaceholders(sql)
  if (want !== p.length) {
    throw new Error(`SQL parameter mismatch: ${want} placeholder(s) but ${p.length} argument(s) — ${String(sql).replace(/\s+/g, ' ').trim().slice(0, 120)}`)
  }
}

export const all = (sql, ...p) => { checkParams(sql, p); return getDb().prepare(sql).all(...p) }
export const get = (sql, ...p) => { checkParams(sql, p); return getDb().prepare(sql).get(...p) }
export const run = (sql, ...p) => { checkParams(sql, p); return getDb().prepare(sql).run(...p) }
// Row-at-a-time iteration for large exports, so a full-shop dump never has to hold every row (or a
// giant pretty-printed string) in memory at once. Same param-safety check as the others.
export const iterate = (sql, ...p) => { checkParams(sql, p); return getDb().prepare(sql).iterate(...p) }

// A tiny contact-created signal so the AI paths (receptionist, quick-quote) can trigger the same
// automations the manual and API creation paths do. lib/agent.mjs and lib/quickquote.mjs cannot
// import server.mjs (that would be a cycle), and they create contacts directly — so the default
// "New lead nurture" rule never fired for a bot-captured lead. server.mjs registers the real
// dispatcher here at startup; until it does, emitting is a no-op. Never let a hook throw into a
// caller that is mid-insert.
let contactCreatedHook = null
export const onContactCreated = (fn) => { contactCreatedHook = fn }
export const emitContactCreated = (contact) => { try { contactCreatedHook?.(contact) } catch (e) { console.error('contact.created hook:', e && e.message) } }

// Same shape, same reason, for money arriving. POST /api/invoices/:id/payments does four things
// after the INSERT that lib/ cannot reach — advanceOrder, fireAuto('invoice.paid'), the webhook
// dispatch inside it, and enqueueQbo — because all four are module-private to server.mjs. So a
// payment recorded from the in-app assistant was invisible to QuickBooks, to the shipped "Thank
// the customer when they pay" rule, to every invoice.paid subscriber, and to the Orders board.
// `before` is the invoice's status BEFORE the payment, so the listener can fire invoice.paid
// exactly once, on the payment that actually settled it.
let paymentRecordedHook = null
export const onPaymentRecorded = (fn) => { paymentRecordedHook = fn }
export const emitPaymentRecorded = (p) => { try { paymentRecordedHook?.(p) } catch (e) { console.error('payment.recorded hook:', e && e.message) } }

// And a third, for the same reason, on the stage a deal lands in. `opportunity.won` and
// `opportunity.lost` are declared triggers, published webhook events and two of the eleven starter
// automations — and their only firing site was the hand-drag route in server.mjs. Deals are
// actually won by APPROVING THE QUOTE, which goes through lib/pipeline.mjs setStage(), where
// fireAuto is out of reach. So setStage emits and server.mjs listens, and there is one path again.
// `from` is the stage the deal was in before, so a listener can tell a real move from a no-op.
let opportunityStageHook = null
export const onOpportunityStage = (fn) => { opportunityStageHook = fn }
export const emitOpportunityStage = (e) => { try { opportunityStageHook?.(e) } catch (err) { console.error('opportunity.stage hook:', err && err.message) } }

// A fourth, for a job changing column. The board drag, POST /api/scan and the v1 API each write the
// job_scans timeline row, fire `job.stage` (automations + webhooks) and push the realtime board
// update — all module-private to server.mjs. The assistant's "move X to production" and workflow
// task completion (lib/production.mjs) move the stage from lib/ and did none of the three: the
// shop's "Tell the customer it shipped" rule never fired, the job's timeline had a gap and every
// other open board stayed stale. `source` tags the job_scans row (never 'scan' — only real scans
// feed the ROI labor measurement).
//
// Inside tx() the hook waits for the transaction to finish (a microtask runs after the synchronous
// COMMIT), and the listener re-reads the job, so a rolled-back move fires nothing.
let jobStageHook = null
export const onJobStage = (fn) => { jobStageHook = fn }
export function emitJobStage(e) {
  if (!e || e.from === e.to) return
  const fire = () => { try { jobStageHook?.(e) } catch (err) { console.error('job.stage hook:', err && err.message) } }
  if (inTransaction()) queueMicrotask(fire)
  else fire()
}

/**
 * Run a synchronous callback inside a single SQLite transaction on the current tenant's handle.
 *
 * node:sqlite is synchronous, so as long as `fn` contains no `await`, BEGIN IMMEDIATE … COMMIT
 * wraps every statement it runs atomically — a crash or a throw rolls the whole thing back instead
 * of leaving a half-written estimate→invoice→job or a tenant with no owner. The callback MUST stay
 * synchronous; an await inside would release the transaction to interleave with other requests,
 * which is exactly what this guards against. Returns whatever `fn` returns.
 */
// Node 22.13 has no DatabaseSync.isTransaction. Track transactions opened by this helper so
// mutation modules can enforce atomic participation without abandoning that supported runtime.
const activeTransactions = new WeakSet()
export const inTransaction = (dbh = getDb()) => typeof dbh.isTransaction === 'boolean' ? dbh.isTransaction : activeTransactions.has(dbh)
let savepointSeq = 0
export function tx(fn) {
  const db = getDb()
  // Nested: a SAVEPOINT inside the outer transaction, so a helper that is itself atomic (queueEmail
  // is) can be composed into a larger unit — "mark sent + queue the email" — without the inner
  // BEGIN throwing "cannot start a transaction within a transaction". The inner unit still rolls
  // back on its own; the outer COMMIT decides whether any of it lands.
  if (activeTransactions.has(db)) {
    const name = `psc_tx_${++savepointSeq}`
    db.exec(`SAVEPOINT ${name}`)
    try {
      const out = fn()
      db.exec(`RELEASE ${name}`)
      return out
    } catch (e) {
      try { db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`) } catch { /* already aborted */ }
      throw e
    }
  }
  db.exec('BEGIN IMMEDIATE')
  activeTransactions.add(db)
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (e) {
    try { db.exec('ROLLBACK') } catch { /* the failed statement may have already aborted the txn */ }
    throw e
  } finally {
    activeTransactions.delete(db)
  }
}

/* ---------- schema init + migrations ----------
 * initDb(dbh) is run against every database — the default one and each tenant's — so a new
 * shop gets the full, current schema. CREATE TABLE IF NOT EXISTS is a no-op on an existing
 * table, so new columns are added by addColumn. Additive only — an existing db keeps its data.
 */
function addColumn(dbh, table, col, decl) {
  const has = dbh.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)
  if (!has) dbh.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${decl}`)
}
/**
 * Run a one-shot data restatement exactly once per database, ever.
 *
 * See schema_migrations in SCHEMA for why a data rewrite cannot be left to re-run the way an
 * additive schema change can. Orphan sweeps are deliberately NOT wrapped in this: they are
 * genuinely idempotent safety nets with no judgement in them, and re-running one costs nothing.
 */
function once(dbh, name, fn) {
  if (dbh.prepare('SELECT 1 AS x FROM schema_migrations WHERE name = ?').get(name)) return
  fn()
  dbh.prepare('INSERT OR IGNORE INTO schema_migrations (name) VALUES (?)').run(name)
}

function applyMigrations(dbh) {
  // Do not enroll existing jobs or infer readiness from an old customer approval. Shops opt in
  // per job, and only a new staff release can authorize the separate production file manifest.
  addColumn(dbh, 'jobs', 'art_revision', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(dbh, 'jobs', 'art_release_required', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(dbh, 'art_versions', 'purpose', "TEXT NOT NULL DEFAULT 'legacy_proof'")
  addColumn(dbh, 'art_versions', 'source_asset_id', 'INTEGER REFERENCES art_assets(id) ON DELETE SET NULL')
  addColumn(dbh, 'art_versions', 'composition_json', 'TEXT')
  addColumn(dbh, 'price_matrices', 'customer_supplied', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(dbh, 'price_matrices', 'decoration', "TEXT NOT NULL DEFAULT ''")
  addColumn(dbh, 'jobs', 'sizes', "TEXT DEFAULT '{}'")
  addColumn(dbh, 'jobs', 'garment', 'TEXT')
  addColumn(dbh, 'jobs', 'ship_date', 'DATE')
  addColumn(dbh, 'estimates', 'quote_meta', "TEXT DEFAULT '{}'")
  // The editor has a per-estimate tax-rate field, but only the resulting tax DOLLARS were stored.
  // Documents then labelled the tax line with the shop's CURRENT setting, so a resale-exempt quote
  // printed "Tax (7.75%) $0.00", and changing the shop's rate retroactively relabelled every
  // historical estimate. Persist the rate that actually produced the dollars.
  addColumn(dbh, 'estimates', 'tax_rate', 'REAL')
  // A proof can hang off an ESTIMATE, not just a production job. The lite edition (Print Shop
  // Control) has no job board, so mockup approval attaches to the quote the customer is already
  // looking at. Nullable: job-based proofs keep working exactly as before.
  // Voiding an invoice: the only way to take back an invoice raised against the wrong customer
  // or for the wrong amount. Before this there was no delete route and no void, so a mistake
  // counted toward money owed and chased the wrong customer forever, escapable only with sqlite3.
  // Webhook retry state must live in the DB, not an in-process timer. A failed delivery's retry
  // was a setTimeout, so a deploy or crash during the 30s/5min wait dropped it forever and left
  // the row stuck 'retrying' with nobody to re-attempt it. next_attempt_at lets the tick drain
  // due retries — the same durable pattern qbo_sync already uses.
  addColumn(dbh, 'webhook_deliveries', 'next_attempt_at', 'DATETIME')
  addColumn(dbh, 'invoices', 'voided_at', 'DATETIME')
  addColumn(dbh, 'invoices', 'void_reason', 'TEXT')
  addColumn(dbh, 'invoices', 'payment_review', "TEXT DEFAULT ''")
  addColumn(dbh, 'invoices', 'credit_base', 'TEXT')
  // When invoice.paid was last announced for this invoice — set the moment it fires, cleared by
  // syncInvoiceStatus whenever the invoice stops being paid. It is what lets a payment review
  // being cleared announce a payment the review held back, exactly once, without announcing one
  // that already went out. Invoices paid before this column existed are taken as announced,
  // unless they are under review right now: those are the ones the review suppressed.
  addColumn(dbh, 'invoices', 'paid_notified_at', 'DATETIME')
  once(dbh, 'invoice_paid_notified_backfill', () => {
    dbh.exec("UPDATE invoices SET paid_notified_at = COALESCE(paid_at, created_at, CURRENT_TIMESTAMP) WHERE status = 'paid' AND COALESCE(payment_review, '') = ''")
  })
  // A shop's deliberate decision to tax an exempt buyer on one quote. Without it being stored, the
  // next edit that did not resend the flag (a note, a date) silently untaxed the quote again.
  addColumn(dbh, 'estimates', 'tax_exempt_override', 'INTEGER NOT NULL DEFAULT 0')
  addColumn(dbh, 'email_log', 'invoice_id', 'INTEGER')
  addColumn(dbh, 'email_log', 'payment_stale', 'INTEGER DEFAULT 0')
  dbh.exec(`CREATE TABLE IF NOT EXISTS invoice_credits (
    reference TEXT PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    subtotal_cents INTEGER NOT NULL, tax_cents INTEGER NOT NULL, reason TEXT NOT NULL,
    currency TEXT NOT NULL, created_at TEXT NOT NULL, cancelled_at TEXT, cancel_reason TEXT
  ); CREATE INDEX IF NOT EXISTS idx_credit_invoice ON invoice_credits(invoice_id);`)
  dbh.exec(`CREATE TABLE IF NOT EXISTS payment_reversals (
    provider TEXT NOT NULL, provider_id TEXT NOT NULL, kind TEXT NOT NULL, attempt_ref TEXT NOT NULL,
    invoice_id INTEGER REFERENCES invoices(id) ON DELETE RESTRICT, amount_cents INTEGER NOT NULL,
    status TEXT NOT NULL, applied_cents INTEGER NOT NULL DEFAULT 0, is_test INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY(provider,provider_id)
  ); CREATE INDEX IF NOT EXISTS idx_reversal_invoice ON payment_reversals(invoice_id);
     CREATE INDEX IF NOT EXISTS idx_reversal_attempt ON payment_reversals(attempt_ref);`)
  addColumn(dbh, 'art_versions', 'estimate_id', 'INTEGER')
  // ALTER TABLE cannot add a REFERENCES clause, so art_versions.estimate_id was the one parent
  // link in the schema with no foreign key — and the consequence is not a tidy orphan row.
  // estimates.id IS the rowid, and SQLite reuses max(rowid)+1 after a delete, so a mockup left
  // behind by a deleted estimate RE-ATTACHES to the next estimate created. The next customer's
  // quote then shows the previous customer's artwork, already marked approved, and the board
  // reports the proof as cleared — so the shop sends someone else's art to press.
  // A trigger is the FK we cannot declare. The DELETE first sweeps any orphan already sitting in
  // an existing database, including ones that have not collided yet.
  dbh.exec(`
    DELETE FROM art_versions WHERE estimate_id IS NOT NULL AND estimate_id NOT IN (SELECT id FROM estimates);
    CREATE TRIGGER IF NOT EXISTS trg_art_versions_estimate_delete AFTER DELETE ON estimates
      BEGIN DELETE FROM art_versions WHERE estimate_id = OLD.id; END;
  `)

  // Hot filters the dashboard, Today and Reports run on every load. `status NOT IN (…)` cannot use
  // idx_inv_status_due, so each was a full scan of invoices; and deleting a job walked every
  // production and costing event because the child side of those foreign keys had no index.
  dbh.exec(`
    CREATE INDEX IF NOT EXISTS idx_inv_open_due ON invoices(due_date) WHERE status NOT IN ('paid','void');
    CREATE INDEX IF NOT EXISTS idx_inv_created ON invoices(created_at);
  `)

  // The deal an estimate opened must not outlive the estimate either. opportunities.estimate_id is
  // ON DELETE SET NULL, not CASCADE, so deleting a quote left the deal behind with a null pointer:
  // still 'quoted', still carrying the dead quote's value in Open Pipeline and Weighted Forecast,
  // and no longer findable by oppForEstimate — so it could never be re-valued, and a re-created
  // quote for the same customer minted a SECOND deal beside it.
  // BEFORE DELETE, because the FK's SET NULL erases the pointer this matches on.
  // Only source='estimate' — the deals lib/pipeline.mjs opened. 'manual' is a deal a person typed
  // and 'ai-receptionist' is one the website agent opened; neither is ours to bin.
  // No retroactive sweep: an orphan already in the field still draws in the Quoted column and
  // DELETE /api/opportunities/:id exists, so a human can clear it — and a blanket
  // `estimate_id IS NULL AND source='estimate'` sweep on every boot would eat a deal an API
  // caller had legitimately posted with that source.
  dbh.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_opportunities_estimate_delete BEFORE DELETE ON estimates
      BEGIN DELETE FROM opportunities WHERE estimate_id = OLD.id AND source = 'estimate'; END;
  `)

  // email_log.contact_id is the other pointer with no foreign key behind it, and its failure mode
  // is the Outbox button. activities.contact_id DOES have one (ON DELETE CASCADE) and foreign keys
  // are on, so once a customer was deleted, every message they had left in the Outbox answered
  // "Send it" with FOREIGN KEY constraint failed → HTTP 500, forever, with no way to clear the row
  // from any screen. On a shop with SMTP configured the mail really went out first and the shop was
  // told the send had failed. Sweep the pointers that are already dangling; the delete route nulls
  // them from here on.
  dbh.exec('UPDATE email_log SET contact_id = NULL WHERE contact_id IS NOT NULL AND contact_id NOT IN (SELECT id FROM contacts)')

  // qbo_sync.entity_id was the LAST parent pointer in the schema with no foreign key behind it,
  // and it is polymorphic ('invoice' + a rowid), so it cannot have one. Same rowid-reuse shape the
  // art_versions trigger above fixes, with a worse ending.
  //
  // invoices.contact_id cascades, and DELETE /api/contacts/:id lets a customer go when their only
  // invoice is VOIDED — which is the supported way to retract one raised in error. That deletes
  // the invoice and leaves its qbo_sync row pointing at a rowid SQLite hands straight to the next
  // invoice the shop raises. Three things then go wrong at once, all silent:
  //   - the QuickBooks queue screen LEFT JOINs invoices on entity_id, so the old failure is
  //     relabelled with the NEXT customer's invoice number and amount;
  //   - "Retry" on that row pushes an invoice nobody asked to push;
  //   - worst, enqueueQbo() returns early when a row for the id is already 'pending'/'retrying'/
  //     'syncing', so the new invoice is NEVER queued. The money moves, QuickBooks never hears
  //     about it, and the books diverge with no error anywhere — the exact silent gap the whole
  //     reconciliation queue exists to prevent.
  // A dead invoice's push receipt is not a receipt, it is a live landmine. Sweep the orphans an
  // existing database is already carrying, then let the trigger be the foreign key we cannot write.
  dbh.exec(`
    DELETE FROM qbo_sync WHERE entity = 'invoice' AND entity_id NOT IN (SELECT id FROM invoices);
    CREATE TRIGGER IF NOT EXISTS trg_qbo_sync_invoice_delete AFTER DELETE ON invoices
      BEGIN DELETE FROM qbo_sync WHERE entity = 'invoice' AND entity_id = OLD.id; END;
  `)

  // Restate deal values that were written as the estimate's TAX-INCLUSIVE total.
  //
  // syncFromEstimate stored `estimate.total`, so every forecast number in the product — the board
  // columns, open/weighted/won value, and the dashboard's "open estimates" KPI — carried sales tax
  // as revenue the shop was going to keep. Only rows that STILL match the total they were written
  // from are touched: a deal whose value a person has since typed by hand (PUT /api/pipeline/:id,
  // or the agent) no longer matches, and that number is theirs, not ours to correct.
  //
  // ONCE. The "still matches the total" predicate is not a latch, because a person is perfectly
  // entitled to type the tax-inclusive figure — that is what the customer is going to pay, and it
  // is the number on the quote in front of them. Unlatched, applyMigrations runs on every process
  // start, so their $2,931.45 was rewritten to $2,726.00 at the next restart, and again at the one
  // after they retyped it, forever, from no screen and with nothing to show why.
  // Rescue deals filed under a stage that does not exist.
  //
  // The website receptionist wrote stage 'qualified' on its happy path, and 'qualified' is in no
  // STAGE_KEYS. pipelineBoard() builds its columns from STAGES, so the card was drawn in NO column
  // at all: it could not be opened, edited, dragged or corrected from any screen in the product —
  // a state a human cannot get out of. Meanwhile the board's own header counted its value and the
  // Dashboard's KPI did not, so two screens reported different open pipeline out of one table.
  //
  // 'lead' is the honest landing place: it understates rather than overstates the forecast, and it
  // is a real column the shop can drag the card out of. Latched, because a stage a person has
  // since typed is theirs — and the fix upstream means nothing writes an unknown one again.
  once(dbh, 'opportunity_stage_is_a_real_stage', () => {
    dbh.exec("UPDATE opportunities SET stage = 'lead' WHERE stage NOT IN ('lead','quoted','sent','negotiation','won','lost')")
  })

  once(dbh, 'opportunity_value_excludes_tax', () => {
    dbh.exec(`UPDATE opportunities SET value = (SELECT round(e.subtotal, 2) FROM estimates e WHERE e.id = opportunities.estimate_id)
      WHERE estimate_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM estimates e WHERE e.id = opportunities.estimate_id
                      AND e.subtotal IS NOT NULL AND abs(opportunities.value - e.total) < 0.005 AND abs(e.total - e.subtotal) >= 0.005)`)
  })
  // The same reused rowid, one layer out: a customer-facing /p/ link is HMAC(kind:id:slug), a pure
  // function of the ROWID. Delete a cancelled quote and the next quote lands on that id — so the
  // link already sitting in the first customer's inbox opens the SECOND customer's order, priced,
  // named, with a working Approve button, and approving it stamps the record and mails the shop.
  // Unauthenticated, from a link the shop itself sent, and invisible afterwards: the timeline names
  // the wrong-but-plausible customer. No screen in the product can revoke or rotate a link.
  //
  // Every shareable row now carries its own random key, mixed into the HMAC. A row that pre-dates
  // this migration keeps share_key NULL, which reproduces the LEGACY token exactly — so links
  // already in customers' inboxes keep working. Everything created from here on has a key, so a
  // reused id can never mint an old token again. A trigger rather than a dozen INSERT sites across
  // four files: missing one would leave the hole open.
  for (const t of ['estimates', 'invoices', 'jobs', 'art_versions']) {
    addColumn(dbh, t, 'share_key', 'TEXT')
    dbh.exec(`CREATE TRIGGER IF NOT EXISTS trg_${t}_share_key AFTER INSERT ON ${t}
      BEGIN UPDATE ${t} SET share_key = lower(hex(randomblob(8))) WHERE id = NEW.id AND share_key IS NULL; END;`)
  }
  // Art can live in the shop's Google Drive instead of on our disk — store the file id + view link.
  addColumn(dbh, 'art_versions', 'drive_file_id', 'TEXT')
  addColumn(dbh, 'art_versions', 'drive_link', 'TEXT')
  // Customer's own PO reference. Schools, teams and any AP department that issues one will not pay
  // an invoice that doesn't quote it back, so it belongs on the document the customer receives.
  addColumn(dbh, 'invoices', 'po_number', "TEXT DEFAULT ''")
  // The lite edition's order board. One estimate = one order card, moved by hand between five
  // stages. Kept on `estimates` because that is the record the whole chain hangs off (the invoice,
  // the mockups and the payments all point back to it), so a card survives every step.
  addColumn(dbh, 'estimates', 'board_stage', "TEXT DEFAULT 'quote'")
  addColumn(dbh, 'estimates', 'tracking_number', "TEXT DEFAULT ''")
  addColumn(dbh, 'estimates', 'carrier', "TEXT DEFAULT ''")
  addColumn(dbh, 'estimates', 'stage_moved_at', 'DATETIME')
  // Wholesale/resale accounts don't get charged sales tax. Flagging the CUSTOMER (rather than
  // remembering to zero the rate on each quote) is what shops actually want: every estimate for a
  // wholesale account comes out untaxed by default, and the resale cert lives with the account.
  addColumn(dbh, 'contacts', 'tax_exempt', 'INTEGER DEFAULT 0')
  addColumn(dbh, 'contacts', 'tax_exempt_id', 'TEXT DEFAULT \'\'')
  // Approval-gated scheduling: every shop's terms say "N days from art approval", but the
  // due date is typed at intake and never moves. These let the schedule tell the truth.
  addColumn(dbh, 'jobs', 'turnaround_days', 'INTEGER DEFAULT 10')
  // The rush the PRICE was built from, carried on the document that charged for it.
  //
  // v1.18.0 and v1.19.0 taught every automated quoting path to charge the shop's published rush
  // tier — +50% on a 3-day, double on next-day. Not one of them was taught to PRODUCE a rush. The
  // job that came out of a rush quote carried `rush 0` and the default 10-day turnaround, so the
  // board's Rush filter was permanently empty, the work ticket had no RUSH banner, Floor Mode
  // showed no pill, and lib/capacity.mjs's rush tiebreak could never fire. On a 300-piece order
  // billed $4,280.00 instead of $2,870.00 for a 3-day turnaround, the job was promised 2026-09-02,
  // projected 2026-09-11 the moment it was created, and rewritten to 2026-09-14 at proof approval.
  // Eight working days past the date the customer paid extra for. 0 means standard.
  addColumn(dbh, 'estimates', 'rush_days', 'INTEGER DEFAULT 0')
  addColumn(dbh, 'estimates', 'edit_revision', 'INTEGER DEFAULT 0') // bumped by every save; the editor's lost-update guard
  addColumn(dbh, 'jobs', 'date_promised', 'DATE')      // what we first told the customer
  addColumn(dbh, 'jobs', 'approval_gated', 'INTEGER DEFAULT 1')
  addColumn(dbh, 'jobs', 'art_approved_at', 'DATETIME')
  addColumn(dbh, 'jobs', 'spec', "TEXT DEFAULT '{}'")  // reorder spec sheet
  addColumn(dbh, 'jobs', 'separation', "TEXT")          // screens/inks recorded before the separation tool was removed;
                                                       // still read by capacity + costing, no longer written
  // Real delivery status on every outbound message (email/SMS). 'logged' means recorded but not
  // sent (no credentials or no recipient); 'smtp'/'twilio' means it actually left the building.
  addColumn(dbh, 'email_log', 'delivered', 'INTEGER DEFAULT 0')
  addColumn(dbh, 'email_log', 'via', "TEXT DEFAULT 'logged'")
  addColumn(dbh, 'email_log', 'delivery_error', 'TEXT')
  // POST /api/outbox/:id/send read `delivered`, then awaited SMTP, then wrote — so two Send
  // clicks (a double-click, a retried tap on a slow phone, two staff on the same queue) both
  // passed the already-sent check and the customer got the message twice from one email_log row.
  // This column is the claim the sibling drains all have: qbo_sync goes 'syncing', webhooks move
  // next_attempt_at, POs go 'submitting'. Time-stamped rather than a flag, so a process killed
  // mid-send releases the row instead of stranding it — nothing else can clear it.
  addColumn(dbh, 'email_log', 'sending_at', 'DATETIME')
  // Online deposit/balance collection through the shop's own Stripe: the Checkout Session id is
  // stored on the payment so a return trip (or a refresh) can never double-record the same charge.
  addColumn(dbh, 'payments', 'stripe_session', 'TEXT')

  // QuickBooks entity mappings. Without a persisted qbo_id a re-sync can only create duplicates
  // and a payment can never follow its invoice across — the exact incumbent failure bookkeepers
  // complain about ("invoice amounts not matching for reconciliation").
  addColumn(dbh, 'contacts', 'qbo_id', 'TEXT')
  addColumn(dbh, 'invoices', 'qbo_id', 'TEXT')
  addColumn(dbh, 'payments', 'qbo_id', 'TEXT')
  // QBO rotates a SyncToken on every write; an update without the CURRENT one is rejected (5010).
  addColumn(dbh, 'invoices', 'qbo_sync_token', 'TEXT')

  // Where an imported record came from. `source_ref` is the old system's order number and is the
  // idempotency key for re-importing an export (it replaced a substring LIKE over the notes text,
  // which silently swallowed any order number that was a prefix of another). `imported_at` marks
  // history so the timed automations never email a customer about a 2024 invoice from the tool
  // the shop just left.
  addColumn(dbh, 'job_scans', 'source', "TEXT DEFAULT 'board'")
  addColumn(dbh, 'estimates', 'source_ref', 'TEXT')
  addColumn(dbh, 'estimates', 'imported_at', 'DATETIME')
  addColumn(dbh, 'invoices', 'imported_at', 'DATETIME')
  addColumn(dbh, 'jobs', 'imported_at', 'DATETIME')
  // Per-garment size grids: [{ description, garment, sizes }], one entry per sized quote line.
  // jobs.sizes stays the ROLLED-UP total — capacity and every piece count read it, and changing
  // its shape would break them — so this is purely additive. Jobs written before this column
  // existed read '[]' and fall back to the estimate's items, then to the flat grid; see
  // jobLines() in server.mjs. Nothing needs backfilling.
  addColumn(dbh, 'jobs', 'line_sizes', "TEXT DEFAULT '[]'")

  // ── Performance indexes ────────────────────────────────────────────────────
  // These MUST live here, not in SCHEMA: several reference columns that addColumn creates above
  // (jobs.approval_gated, jobs.art_approved_at). SCHEMA runs BEFORE this function, so a partial
  // index on a migrated column there throws "no such column" inside initDb — which means every
  // tenant database fails to OPEN. Learned the hard way.
  //
  // Why these matter beyond one shop: node:sqlite is synchronous, so a slow query blocks the event
  // loop for EVERY tenant, not just the one that asked.
  dbh.exec(`
    -- That query also ran a correlated subquery per row to find each job's latest sent proof.
    CREATE INDEX IF NOT EXISTS idx_art_job_status_ver ON art_versions(job_id, status, version DESC);
    -- Outstanding-balance sums, covering so the sum never touches the table.
    CREATE INDEX IF NOT EXISTS idx_inv_outstanding ON invoices(status, amount_due, amount_paid);
    -- Open-quote totals on the dashboard and follow-ups.
    CREATE INDEX IF NOT EXISTS idx_est_status_total ON estimates(status, total);
    -- Board and job lists order by due date within a status.
    CREATE INDEX IF NOT EXISTS idx_jobs_status_due ON jobs(status, due_date);
    -- /api/orders ran a correlated subquery for each estimate's latest proof and each estimate's
    -- invoice. estimate_id on both tables is created by addColumn above, so these are the FIRST
    -- indexes that GENUINELY require this placement — a full 30k-row scan per row (measured 35-61s,
    -- a fleet-wide freeze) collapses to 69ms with them.
    CREATE INDEX IF NOT EXISTS idx_art_estimate_ver ON art_versions(estimate_id, version DESC);
    -- Every GET /uploads/:file asks "is this filename ours?" — v1.19.0's tenant scoping, on the
    -- one route that serves bytes. Without this it is a full SCAN of art_versions, and on a
    -- default self-host (PSC_AUTH unset) that route is reachable with no session and no rate
    -- limit. Measured on 39,906 rows: 2.35ms -> 0.005ms per lookup, and the Art & Prepress page
    -- (which renders one <img> per version) 1.36ms -> 0.14ms per thumbnail.
    CREATE INDEX IF NOT EXISTS idx_art_filename ON art_versions(filename);
    CREATE INDEX IF NOT EXISTS idx_inv_estimate ON invoices(estimate_id);
    -- jobs.invoice_id was the one foreign key in the schema with no index behind it. invoices
    -- CASCADE from contacts, so deleting a customer runs its ON DELETE SET NULL over the WHOLE
    -- jobs table once per invoice, and POST /api/invoices/:id/void scans it on every void. Same
    -- reason idx_jobs_estimate and idx_opp_contact exist. node:sqlite is synchronous and every
    -- shop on the box shares the process, so that scan blocks the event loop for all of them.
    CREATE INDEX IF NOT EXISTS idx_jobs_invoice ON jobs(invoice_id);
    -- Import idempotency: one row per source order number. Partial so the many non-imported
    -- estimates (source_ref NULL) don't collide with each other.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_est_source_ref ON estimates(source_ref) WHERE source_ref IS NOT NULL;

    -- Revenue MTD on /api/dashboard, the first screen after login. Its WHERE was
    -- date(p.created_at) >= ?, and wrapping the column in a function makes any index on it
    -- unusable — so the KPI scanned every payment the shop had ever taken. The query now compares
    -- the stored 'YYYY-MM-DD HH:MM:SS' text directly, which orders identically, and this seeks.
    CREATE INDEX IF NOT EXISTS idx_pay_created ON payments(created_at, amount);
    -- Floor Mode. GET /api/scan/:code matches on upper(job_number), which defeats the UNIQUE index
    -- on job_number, so every barcode scan on the shop floor full-scanned the jobs table. Indexing
    -- the same expression the query uses is what makes it seek; the query text does not change.
    CREATE INDEX IF NOT EXISTS idx_jobs_upper_number ON jobs(upper(job_number));
    -- Stripe's webhook idempotency check ("have I already recorded this session?") scanned every
    -- payment. Partial, because the overwhelming majority of payments are not card payments.
    CREATE INDEX IF NOT EXISTS idx_pay_stripe_session ON payments(stripe_session) WHERE stripe_session IS NOT NULL;
    -- The unread-message badge on /api/dashboard AND /api/today. messages is append-only, so this
    -- scan grows forever while the answer stays tiny. The index holds only unread inbound rows and
    -- shrinks again as the shop reads its mail.
    CREATE INDEX IF NOT EXISTS idx_msg_unread ON messages(id) WHERE direction = 'in' AND read = 0;
    -- email_log had no index of any kind, and it is append-only with no retention: /api/outbox
    -- full-scans the whole table twice on every load. Measured on a three-year shop (16k rows,
    -- ~30 MB): 25.42 ms -> 0.033 ms. Partial, in the style of idx_msg_unread above, because the
    -- Outbox only ever asks for what has not gone out yet.
    CREATE INDEX IF NOT EXISTS idx_email_undelivered ON email_log(id) WHERE delivered = 0;
    -- opportunities had no index of any kind. oppForEstimate() runs on the write path of every
    -- quote in the product — create, send, approve, convert, and the quick-quote path — and it was
    -- a full SCAN of a table the app appends to for every estimate the shop ever writes: 1.18ms
    -- per call at 29,910 rows, about 10% of a POST /api/estimates, growing forever. contact_id is
    -- an FK too, so deleting a customer scanned it for the cascade.
    CREATE INDEX IF NOT EXISTS idx_opp_estimate ON opportunities(estimate_id);
    CREATE INDEX IF NOT EXISTS idx_opp_contact ON opportunities(contact_id);
    -- The dashboard's Pipeline card is now one GROUP BY over stage; covering, so it never touches
    -- the table.
    CREATE INDEX IF NOT EXISTS idx_opp_stage_value ON opportunities(stage, value);
  `)
}

/** Apply PRAGMAs + schema + migrations to a database handle. Idempotent. */
export function initDb(dbh) {
  // busy_timeout FIRST, and this order is the whole point.
  //
  // Wait up to 5s for a write lock instead of throwing SQLITE_BUSY — the 5-min automation tick and
  // a live request can briefly contend on the same tenant db. It was set one statement AFTER
  // `journal_mode = WAL`, and setting journal_mode is itself a locking operation: it needs an
  // exclusive lock to convert the file. `VACUUM INTO` — which is how bin/snapshot.mjs and every
  // backup this product takes write their copies — produces a file in `journal_mode=delete`, so
  // every RESTORED database needs that conversion on first open. With any second reader attached,
  // the conversion throws `database is locked` at 0 ms: no wait, no retry, the exact failure the
  // timeout exists to prevent, on the exact path a shop is on when it is already having its worst
  // day. Measured: throws at 0 ms in the shipped order, survives at 1366 ms with the timeout set
  // first.
  dbh.exec('PRAGMA busy_timeout = 5000')
  dbh.exec('PRAGMA journal_mode = WAL')
  dbh.exec('PRAGMA foreign_keys = ON')
  // Negative = KiB rather than pages. The default (~2MB per connection) is charged once per shop,
  // so a few hundred shops would hold hundreds of MB of page cache on a 4GB box. Each shop's
  // working set is small; 1MB keeps the hot pages and bounds total cache growth with tenant count.
  dbh.exec('PRAGMA cache_size = -1024')
  // A partial migration must never survive a later failure. Batching also avoids
  // a disk sync for every schema statement on fresh installs (especially Windows).
  // PRAGMAs stay outside; a savepoint composes with callers and feature migrations.
  // Top-level, this must be BEGIN IMMEDIATE. A savepoint opens a DEFERRED transaction: it reads
  // first, and when another connection writes before its own first write, the upgrade fails at
  // once with SQLITE_BUSY_SNAPSHOT — which busy_timeout does not wait out. A CLI tool or a second
  // process opening a shop while the server was writing to it failed 4 opens in 10, and the shop
  // was then reported broken by /health until a later open succeeded. Taking the write lock up
  // front makes busy_timeout apply. Inside a caller's transaction a savepoint is still right.
  const nested = dbh.isTransaction === true || typeof dbh.isTransaction !== 'boolean'
  dbh.exec(nested ? 'SAVEPOINT bootstrap_schema' : 'BEGIN IMMEDIATE')
  try {
    dbh.exec(SCHEMA)
    applyMigrations(dbh)
    initAddressSchema(dbh)
    initPaymentTermsSchema(dbh)
    initEstimateApprovalSchema(dbh)
    initEstimateCopySchema(dbh)
    initBillingRecipientSchema(dbh)
    initPaymentCollectionSchema(dbh)
    initProductionSchema(dbh)
    initShippingSchema(dbh)
    initSlackOperator(dbh)
    initCostingSchema(dbh)
    dbh.exec(nested ? 'RELEASE bootstrap_schema' : 'COMMIT')
  } catch (error) {
    try { dbh.exec(nested ? 'ROLLBACK TO bootstrap_schema; RELEASE bootstrap_schema' : 'ROLLBACK') } catch { /* SQLite may already have aborted the transaction */ }
    throw error
  }
  return dbh
}

/*
 * A zero-byte file is not a database, and neither is a truncated one.
 *
 * `new DatabaseSync(path)` CREATES on open, and initDb then writes the whole current schema into
 * whatever it opened. So a printshop.db left empty or half-written — a full disk mid-write, an
 * interrupted cp, a truncated restore, a volume that came back blank — was adopted silently as a
 * brand-new shop. Driven on a single-shop install carrying a customer, EST-1001, INV-1001 and a
 * $1,200 payment, truncated to 0 bytes: the ordinary banner printed, /api/dashboard answered 200
 * with every KPI at zero, /api/contacts returned [], and BOTH /health and /health?strict=1 said
 * ok — which is exactly the signal deploy/ship.sh polls to decide whether to roll a release back,
 * so the deploy that lost the books reports itself green and the shop starts re-minting EST-1001
 * over numbers it has already issued.
 *
 * control.db and every per-shop database have refused this since lib/tenants.mjs was written
 * (`refuseControl`, and `tenant_db_missing`). The default handle — the whole shop on a
 * single-shop install, which is what INSTALL.md's own quick start produces — never got it.
 *
 * Not a throw: this is module scope, before server.mjs installs its startup handlers, so a throw
 * here is a raw stack trace ending in `PRAGMA journal_mode` under a Restart=always loop. Say what
 * is wrong, say nothing was overwritten, and name the tool that fixes it.
 */
if (existsSync(DB_PATH) && !isSqliteFile(DB_PATH)) {
  let size = '?'
  try { size = String(statSync(DB_PATH).size) } catch { /* report what we can */ }
  console.error(`\n  PrintShopCRM will not start — the database at ${DB_PATH} is not a database (${size} bytes).`)
  console.error(`\n  Starting anyway would write a fresh, empty schema over it and report itself healthy:`)
  console.error(`  every screen would load, every total would read zero, and /health would answer ok.`)
  console.error(`  Nothing has been overwritten. Restore it from a snapshot:\n`)
  console.error(`    npm run restore -- /path/to/backup\n`)
  process.exit(1)
}

// The default database. In single-tenant dev this is the whole app; in production it is only
// touched outside a tenant context (never for a shop's data — the auth middleware always wraps
// gated requests in that tenant's own database).
export const db = new DatabaseSync(DB_PATH)
initDb(db)
setDefaultDb(db)

export const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19)

/**
 * Can this database still take a WRITE?
 *
 * /health used to answer with `SELECT 1`, which is a read — and on a full disk reads keep working
 * perfectly while every write fails. Measured on a full volume: 25/25 writes returned 500 while
 * /health answered {"ok":true} 200 throughout. That is the signal deploy/ship.sh polls to decide
 * whether to roll back, and the signal any uptime monitor watches, so the one failure that stops a
 * shop saving anything was also the one failure nothing reported.
 *
 * The probe writes a single fixed settings key and removes it, inside one transaction, so it costs
 * one tiny row and can never accumulate. ENOSPC and a read-only volume both surface here.
 */
export function canWrite(dbh = getDb()) {
  const probeAt = performance.now()
  try {
    dbh.exec("BEGIN IMMEDIATE; INSERT OR REPLACE INTO settings (key, value) VALUES ('__health', datetime('now')); DELETE FROM settings WHERE key = '__health'; COMMIT")
    if (process.env.PSC_IMPORT_DIAGNOSTICS === '1' && performance.now() - probeAt > 500) console.log('[import-diagnostics]', JSON.stringify({ health_write_ms: Math.round(performance.now() - probeAt), ended_at: Date.now() }))
    return { ok: true }
  } catch (e) {
    try { dbh.exec('ROLLBACK') } catch { /* nothing open */ }
    const msg = String(e?.message || e)
    return {
      ok: false,
      error: /full|no space/i.test(msg) ? 'disk full'
        : /readonly|read-only/i.test(msg) ? 'database is read-only'
          : 'database unavailable',
      detail: msg,
    }
  }
}
// The fallback existed because the `n + 'e2'` string trick returns NaN for very large or very
// small magnitudes — but `Math.round(Infinity * 100) / 100` is Infinity, so this money helper
// happily handed Infinity back to its callers. One opportunity created with value "1e400" put Inf
// in the column, and SUM() over it then blanked the WHOLE shop's Open Pipeline and Weighted KPIs —
// not just that card. A money helper must only ever return a finite number.
export const round2 = (n) => {
  n = Number(n) || 0
  const v = Number(Math.round(n + 'e2') + 'e-2')
  if (Number.isFinite(v)) return v
  const w = Math.round(n * 100) / 100
  return Number.isFinite(w) ? w : 0
}

/* ---------- settings ---------- */

const SETTING_DEFAULTS = {
  // The shop's own identity and its sales tax start EMPTY, deliberately.
  //
  // These used to default to the demo shop — Rebel Ink Press, a California address, 7.75% CA tax.
  // createTenant() blanked them for multi-tenant signups, with a comment naming the exact bug. But
  // single-shop mode has no signup, and single-shop is what the README quickstart, INSTALL's local
  // trial, the docker run line and HOSTING's self-host snippet all produce — and what the README
  // documents as a supported production mode.
  //
  // So every self-hosted shop inherited them: invoices headed with another business's name,
  // address and phone, and California sales tax charged to customers in Texas. Both silent.
  //
  // Blank identity renders as omitted rather than wrong (lib/pdf.mjs), and a 0% rate is visibly
  // missing rather than quietly incorrect. Onboarding asks for all of it. The demo values now live
  // in seed.mjs, where the demo shop belongs.
  shop_name: '',
  shop_tagline: '',
  // Filename (inside public/uploads) of the shop's logo. Shown on everything a customer sees —
  // estimates, invoices, receipts, proofs. Empty = the shop name alone, as before.
  shop_logo: '',
  shop_email: '',
  shop_phone: '',
  shop_address: '',
  tax_rate: '0',
  // How the shop writes money and dates. Every amount the app prints — screens, PDFs, emails, the
  // assistant, the public estimate and pay pages, the gang-sheet embed — goes through
  // public/js/shared/format.js with these two. ISO 4217 code and a BCP 47 locale; anything the
  // runtime does not recognise falls back to these defaults rather than failing on a customer
  // document. The defaults are what the app always did, so nothing changes for an existing shop.
  currency: 'USD',
  locale: 'en-US',
  // The shop's IANA time zone (America/Los_Angeles). Decides what "today" is for due dates,
  // overdue, ship dates and net terms — see lib/shop-time.mjs. Blank = the server's zone.
  timezone: '',
  default_garment_cost: '',   // fallback blank cost when no supplier match and none parsed (blank = use 3.20)
  // 6XL and the tall sizes are on the size grid, so they need a price: without one a 6XL or a
  // 3XLT was charged as a Medium.
  size_upcharges: JSON.stringify({ '2XL': 2, '3XL': 3, '4XL': 4, '5XL': 5, '6XL': 6, 'LT': 2, 'XLT': 2, '2XLT': 4, '3XLT': 5, '4XLT': 6 }),
  screen_fee: '25',
  default_markup: '2.0',
  // Costing inputs. utilization_pct is the load-bearing one: presses only print ~24-33%
  // of the clock, so costing at the raw shop rate understates labor by ~3x.
  shop_hourly_rate: '75',
  utilization_pct: '30',
  spoilage_pct: '2',
  press_type: 'auto',
  target_margin_pct: '45',
  // Capacity planner. Productive press-minutes/day = stations × hours × 60 × utilization_pct.
  // Reuses the same utilization figure as costing, so the schedule and the price agree.
  capacity_stations: '2',
  capacity_hours_per_day: '8',
  capacity_default_colors: '2',   // assumed screens when a job has no saved separation yet
  // DTF gang-sheet builder (the embeddable customer tool) + the shop's OWN Stripe.
  // Embroidery is sold per 1,000 stitches with a per-piece floor, plus one-time digitizing.
  emb_rate_per_1k: '1.00',
  emb_min_charge: '5.00',
  emb_digitizing_fee: '25',
  // DTF sold by the square inch of film, plus the per-piece labor of pressing it on.
  dtf_price_per_sq_in: '0.035',
  dtf_press_fee: '1.25',
  // Per-PIECE floor for a single transfer. Distinct from dtf_min_charge, which is the minimum for a
  // whole gang-sheet order — using that here ($10) put every print size at the same price.
  dtf_min_per_piece: '1.50',
  dtf_sheet_width: '22',
  dtf_price_per_inch: '0.95',
  dtf_min_charge: '10',
  // The deposit a customer is offered on the pay page, as a percent of the invoice. It was a
  // hardcoded 50 in two places; shops that take 30% or 100% up front had no way to say so.
  deposit_percent: '50',
  // Working days from order to delivery when a quote names no rush. Was a hardcoded 10.
  default_turnaround_days: '10',
  stripe_publishable: '',   // the SHOP's Stripe keys — checkouts go to their account, not ours
  stripe_secret: '',
  // QuickBooks Online sync (lib/quickbooks.mjs). Refresh token rotates on every refresh — persist it.
  qbo_realm_id: '', qbo_client_id: '', qbo_client_secret: '', qbo_access_token: '', qbo_refresh_token: '', qbo_token_expires: '',
  // The last QuickBooks company this shop was connected to, remembered ACROSS a disconnect. It is
  // deliberately not in DISCONNECT_GROUPS.quickbooks: surviving the disconnect is the whole point.
  // See the realm-change guard in /api/qbo/callback.
  qbo_last_realm_id: '',
  // Which Intuit company API this shop talks to; the company the tokens belong to; whether the
  // sign-in has lapsed; when a push last succeeded; how sales tax is posted ('liability' = through
  // an item mapped to Sales Tax Payable, 'income_line' = the pre-1.40 plain line).
  qbo_environment: 'production', qbo_company_name: '', qbo_needs_reconnect: '', qbo_last_sync_at: '', qbo_tax_mode: 'liability', qbo_tax_item_id: '',
  qbo_autosync: 'on',   // push invoices + payments to QBO automatically as money moves; 'off' = manual button only
  // Google Drive art storage (lib/gdrive.mjs). Each shop connects its OWN Drive; art lives there so
  // we don't host unlimited storage. gdrive_connected is the UI flag set once OAuth completes.
  gdrive_client_id: '', gdrive_client_secret: '', gdrive_refresh_token: '', gdrive_access_token: '', gdrive_token_expires: '', gdrive_root_folder: '', gdrive_connected: '',
  // Print Shop Control (lite) edition: shops don't paste a key — they connect a Stripe Express
  // account we manage, and pay a 4% fee on collected payments (see lib/connect.mjs).
  stripe_account_id: '',        // acct_… of the shop's connected account (empty = not started)
  stripe_charges_enabled: '',   // '1' once Stripe has enabled the account for charges
  // Wholesale supplier logins (S&S Activewear REST, SanMar PromoStandards) — live blank cost + PO lookups.
  ss_account: '',
  ss_api_key: '',
  sanmar_user: '',
  sanmar_pass: '',
  sanmar_cust: '',
  alpha_account: '',
  alpha_pass: '',
  // Real delivery credentials — the shop's own SMTP + Twilio. Empty = messages log to the
  // outbox without sending, and the UI says so.
  smtp_host: '', smtp_port: '587', smtp_user: '', smtp_pass: '', smtp_from: '', smtp_secure: '',
  twilio_sid: '', twilio_token: '', twilio_from: '',
  // Bring-your-own AI. Each shop connects its own provider + key, so model usage bills to them,
  // never to the platform. Empty = model features off; the deterministic parser still runs.
  payment_provider: 'stripe',
  payment_callback_key: '',
  stripe_webhook_secret: '',
  anet_login_id: '', anet_transaction_key: '', anet_signature_key: '', anet_environment: 'sandbox', anet_currency: 'USD',
  api_access: 'full', // preserve existing integrations; setup creates new agent keys read-only
  ai_provider: '',   // '' | 'anthropic' | 'openai' | 'cli'
  ai_api_key: '',
  ai_model: '',      // optional override; defaults per provider
  // Slack — the shop's OWN Slack app, on the shop's OWN workspace. The bot token posts as their
  // bot; the signing secret proves inbound requests really came from Slack.
  slack_bot_token: '',
  slack_signing_secret: '',
  // AI-first / manual-always. Each workflow can run on autopilot or wait for a human.
  // 'ai' = the system acts; 'manual' = it drafts and a person confirms.
  mode_intake: 'ai',      // parse inbound messages into draft orders automatically
  mode_estimates: 'ai',   // let the assistant/agent draft estimates
  mode_followups: 'ai',   // send follow-up nudges automatically vs. draft for review
  mode_agent: 'ai',       // the website receptionist replies on its own vs. assist-only
  mode_art: 'manual',     // art/proofs stay human by default
  estimate_terms: DEFAULT_ESTIMATE_TERMS,
  invoice_terms: 'Net 15. Late payments accrue 1.5% monthly. Make checks payable to the shop name above.',
  brand_primary: '',
  brand_secondary: '',
  brand_theme: '',
  brand_name: 'PrintShopCRM',
  brand_tagline: "The print shop management system that doesn't need a separate CRM",
  email_template_estimate: 'Hi {{first_name}},\n\nThanks for the opportunity to quote this one. Estimate {{estimate_number}} for {{total}} is ready to view and approve here:\n\n{{link}}\n\nApprove it and we will get you on the production schedule.\n\n— {{shop_name}}',
  email_template_art: 'Hi {{first_name}},\n\nProof v{{version}} for {{job_title}} is ready for your review. Check the placement, sizing, spelling, and colors — once you approve, this is exactly what we print.\n\n— {{shop_name}}',
  email_template_invoice: 'Hi {{first_name}},\n\nInvoice {{invoice_number}} for {{total}} is ready. Due {{due_date}}.\n\nThanks for the business.\n\n— {{shop_name}}',
  email_template_nudge: 'Hi {{first_name}},\n\nCircling back on estimate {{estimate_number}} for {{total}} — it is still good on our end, and we have room on the schedule.\n\nAnything you want changed, or want us to get it moving?\n\n— {{shop_name}}',
  email_template_overdue: 'Hi {{first_name}},\n\nInvoice {{invoice_number}} was due {{due_date}} and shows a balance of {{total}}.\n\nIf it is already on the way, ignore this. Otherwise a quick payment would be a big help.\n\n— {{shop_name}}',
  email_template_reorder: 'Hi {{first_name}},\n\nIt has been a little while since your last run ({{last_order}}). If you are running low or planning the next batch, we still have your art and specs on file, so a reorder is quick and easy.\n\nWant us to spin up a fresh quote? Just reply with the count.\n\n— {{shop_name}}',
  reorder_snooze: '{}',
  // Per-service pricing multipliers (relative to a screen-print base of 1.0) — a shop's own rules
  // for what embroidery / DTF / vinyl etc. cost vs. screen print. Empty = use the built-in defaults.
  service_pricing: '{}',
  // The shop's price book: per-service rates, setup fees and quantity bands, plus any service the
  // shop invented. Empty = the stock book in lib/pricebook.mjs. Every number in it is overridable.
  price_book: '{}',
  // Optional shop-owned flat fees. Existing estimates/invoices keep their copied line prices.
  fee_presets: '[]',
  // Guided-onboarding progress: { stepKey: 'done' | 'skipped' }. Lets setup be finished later.
  onboarding_progress: '{}',
}

export function getSettings() {
  const rows = all('SELECT key, value FROM settings')
  const out = { ...SETTING_DEFAULTS }
  for (const r of rows) out[r.key] = r.value
  return out
}

/**
 * Secret settings that must NEVER reach the browser — API keys, tokens, passwords. The server
 * reads them via getSettings(); anything sent to the client goes through publicSettings(), which
 * replaces a set secret with a boolean `<key>_set` flag so the UI can show "connected" without
 * ever handling the value. On save, an empty submission for one of these means "leave unchanged".
 */
export const SECRET_KEYS = [
  'payment_callback_key', 'stripe_webhook_secret', 'anet_transaction_key', 'anet_signature_key',
  'ai_api_key', 'stripe_secret', 'smtp_pass', 'twilio_token',
  'ss_api_key', 'sanmar_pass', 'alpha_pass',
  'easypost_api_key',
  'slack_bot_token', 'slack_signing_secret',
  'qbo_client_secret', 'qbo_access_token', 'qbo_refresh_token',
  'gdrive_client_secret', 'gdrive_access_token', 'gdrive_refresh_token',
]

/**
 * The tax rate that applies to one buyer — the ONLY way any code should decide what to tax.
 *
 * It lives here, rather than in server.mjs where it started, because it kept being bypassed.
 * Every path that writes an estimate must consult the buyer's tax_exempt flag, and the two
 * that did not — the AI receptionist and the in-app assistant — billed sales tax to resale
 * accounts. Those are the shop's wholesale customers: the ones who notice.
 *
 * Pass the resulting rate to computeTotals AND store it on the row. An estimate written with a
 * NULL tax_rate is not merely missing a value: the public estimate page labels it with the
 * shop's *current* rate, and editing the estimate re-derives it from settings, so the mistake
 * cannot be corrected by hand afterwards.
 */
/**
 * A sales tax rate is a percentage. No jurisdiction charges more than 100%, and a negative rate
 * is a discount wearing a tax label. Both were accepted verbatim — `tax_rate: 100000` on an
 * estimate produced a real, storable, thousand-fold "tax" line on a document a customer signs.
 */
export const clampRate = (n) => {
  const v = Number(n) || 0
  return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 0
}

/**
 * An override may not silently outrank an exemption. The override was checked FIRST, so it
 * short-circuited before the buyer was ever read — and the app's own estimate editor always
 * sends `tax_rate` (public/js/views/estimates.js), so the one screen a shop writes most of its
 * quotes on billed 7.75% to every resale account while displaying "Wholesale account. Sales tax
 * off." $310.00 of tax on a $4,000 quote, on the accounts that notice.
 *
 * A shop CAN still tax an exempt buyer deliberately — a resale customer buying something they
 * are not reselling — but it has to say so, with `allowExemptOverride`, rather than have it
 * happen because a form field carried the shop's default rate.
 */
export const taxRateFor = (contactId, override, { allowExemptOverride = false } = {}) => {
  const buyer = contactId ? get('SELECT tax_exempt FROM contacts WHERE id = ?', Number(contactId)) : null
  if (buyer?.tax_exempt && !allowExemptOverride) return 0
  if (override != null && override !== '') return clampRate(override)
  return clampRate(getSettings().tax_rate)
}

/**
 * Settings a message template is allowed to interpolate with {{name}}.
 *
 * This is an allowlist on purpose. Both template renderers used to fall back to the whole
 * settings row, so `{{stripe_secret}}` in an email body rendered the shop's live Stripe key —
 * and templates are editable in the app by any user who can reply to a conversation. The
 * rendered body is stored in the outbox and readable back over the API, so it was a complete
 * credential dump, and with SMTP wired it would mail those credentials to any address the
 * sender chose.
 *
 * A blocklist of SECRET_KEYS would have closed the reported hole and left the next one open:
 * every integration added since has put another token in this row. So the rule is inverted —
 * a setting is not reachable from a template until it is named here, and nothing here is a
 * credential. These are the shop's own letterhead details, which is all a template ever wanted.
 */
export const TEMPLATE_SETTING_KEYS = new Set([
  'shop_name', 'shop_tagline', 'shop_email', 'shop_phone', 'shop_address',
])

/** Resolve one {{key}} for a message template: caller vars first, then the letterhead allowlist. */
export function templateValue(key, vars, settings) {
  const v = vars?.[key]
  if (v != null) return v
  if (TEMPLATE_SETTING_KEYS.has(key)) return settings?.[key] ?? ''
  return ''
}

/** Settings safe to send to the client: every secret redacted to '' plus a `<key>_set` flag. */
/**
 * Settings that are the SERVER's own proof of something, and are never sent to a client.
 *
 * Distinct from SECRET_KEYS: those are the shop's credentials, and the form needs to know whether
 * each one is set (hence the `_set` flags), so they are blanked rather than removed. These are not
 * the shop's at all — they are single-use nonces the server generates and then compares against.
 *
 * qbo_oauth_state / gdrive_oauth_state were on neither list, so GET /api/settings — which has no
 * requireRole; only its `members` array is gated — handed the live OAuth state to every signed-in
 * account of any role. That state is the ONLY thing standing between a caller and
 * /api/qbo/callback, so a staff member could read it, consent to the shop's own Intuit app against
 * their OWN QuickBooks company, and repoint the shop's books. The Drive half is worse: with
 * gdrive_refresh_token theirs, every subsequent customer proof uploads into their account and the
 * local copy is deleted.
 */
export const INTERNAL_KEYS = ['qbo_oauth_state', 'gdrive_oauth_state']

export function publicSettings() {
  const s = getSettings()
  const out = { ...s }
  for (const k of SECRET_KEYS) { out[`${k}_set`] = !!String(s[k] || '').trim(); out[k] = '' }
  for (const k of INTERNAL_KEYS) delete out[k]
  return out
}

/**
 * The one value that means "erase this credential".
 *
 * A secret field is rendered blank by the settings form — the browser never sees the stored
 * value — so an empty submission has to mean "unchanged" or every save would wipe every key.
 * The consequence was that there was NO value that meant "remove it": a shop that pasted the
 * wrong key, or whose Slack admin, bookkeeper or office manager just left, could not take that
 * credential out of the product from any screen. Blanking the field was a deliberate no-op.
 * This sentinel gives "unchanged" and "erase" separate spellings.
 */
export const CLEAR_SECRET = '__CLEAR__'

/** Apply a settings patch from the client, preserving unchanged secrets (empty secret = keep). */
// Only keys that are real settings may be written from a client patch. Without this, a shop could
// POST arbitrary keys into its settings row — the vector that let a shop-supplied SanMar endpoint
// be stored and then used for an SSRF probe (now also blocked at use-time in suppliers.mjs).
const SETTINGS_WRITABLE = new Set(Object.keys(SETTING_DEFAULTS))

/**
 * Settings whose VALUE the server later treats as proof of something. These are real settings —
 * they belong in SETTING_DEFAULTS and they render on the Settings screen — but they may only be
 * written by the route that establishes the fact, never asserted in a client patch.
 *
 * `shop_logo` is a filename, and `/uploads/:file` accepts `getSettings().shop_logo === f` as
 * proof that this shop owns that file. Because shop_logo was patchable, ownership was
 * self-asserted: shop B's owner sent `PUT /api/settings {"shop_logo":"<A's proof filename>"}`
 * and then read shop A's customer artwork, 200, byte-identical — through the access control
 * v1.19.0 shipped to close exactly that. Worse, B's own /p/ page then rendered the logo, so the
 * server MINTED a valid anonymous fileToken for A's file under B's slug: a permanent public URL
 * for another shop's property, still serving after A deleted it. On open signup the attacker is
 * anyone with an email address.
 *
 * Nothing in public/js has ever PUT shop_logo; POST/DELETE /api/settings/logo are the only
 * writers, and both setSetting() directly, so this costs the product nothing.
 */
/*
 * The same rule, for the values a ROUTE establishes rather than a person types.
 *
 * stripe_account_id and stripe_charges_enabled are exactly the pair connectReady() tests, and
 * together they are where the money goes: createConnectedCheckout puts stripe_account_id in
 * payment_intent_data.transfer_data.destination and in on_behalf_of, so it is both the payout
 * destination and the merchant of record on the customer's card statement. They were in
 * SETTING_DEFAULTS, therefore in SETTINGS_WRITABLE, and in neither SECRET_KEYS nor this set — so
 * one `PUT /api/settings {"stripe_account_id":"acct_…","stripe_charges_enabled":"1"}` repointed
 * every card payment the shop takes. POST /api/stripe/connect and its status route are
 * deliberately requireRole('owner'); this was the same capability at manager, and there was no
 * screen that undid it either.
 *
 * The Google and QuickBooks token expiries and gdrive_connected are the same shape: written only
 * by the OAuth callbacks and the refresh path, read as truth about a live connection. Nothing in
 * public/ has ever posted any of these — the Settings page renders them as badges, never as
 * fields — so refusing them costs the product nothing.
 */
const SETTINGS_NOT_PATCHABLE = new Set([
  'payment_callback_key',
  'shop_logo',
  'stripe_account_id', 'stripe_charges_enabled',
  'qbo_token_expires', 'gdrive_token_expires', 'gdrive_connected',
  'qbo_last_realm_id', 'qbo_company_name', 'qbo_needs_reconnect', 'qbo_last_sync_at', 'qbo_tax_item_id',
  'fee_presets', // only the validated, manager-only /api/fee-presets routes may write this
])
// Settings whose stored value is a JSON document rather than a scalar. Kept beside the patcher
// because the only thing that reads this list is the object-shape branch below.
const JSON_SETTING_KEYS = new Set(['size_upcharges', 'service_pricing', 'price_book', 'reorder_snooze', 'onboarding_progress'])

export function applySettingsPatch(patch) {
  for (const [k, v] of Object.entries(patch || {})) {
    if (!SETTINGS_WRITABLE.has(k)) continue // ignore unknown keys entirely
    if (SETTINGS_NOT_PATCHABLE.has(k)) continue // set by the route that establishes it, never claimed
    if (SECRET_KEYS.includes(k) && String(v) === CLEAR_SECRET) { setSetting(k, ''); continue } // the one way out
    if (SECRET_KEYS.includes(k) && !String(v ?? '').trim()) continue // don't wipe a stored secret
    // A JSON-shaped setting can legitimately arrive as an object — it is the natural shape, it is
    // what docs/API.md's own settings examples imply, and it is what a shop's integration sends.
    // setSetting does String(value), and String({}) is "[object Object]". Every reader then throws
    // on JSON.parse and silently substitutes the shipped default, so PUT /api/settings answered
    // 200 for a change that did not happen — and for size_upcharges that means the shop goes on
    // billing +$2.00 on a 2XL it charges +$3.00 for, on every quote, invoice, PDF and export,
    // while holding a success response. Serialise it instead of stringifying it.
    if (JSON_SETTING_KEYS.has(k) && v !== null && typeof v === 'object') { setSetting(k, JSON.stringify(v)); continue }
    setSetting(k, v)
  }
}

/** Per-size upcharge map from settings, falling back to the shared defaults if it's malformed. */
export function getUpcharges() {
  try {
    const v = JSON.parse(getSettings().size_upcharges)
    return v && typeof v === 'object' ? v : DEFAULT_UPCHARGES
  } catch { return DEFAULT_UPCHARGES }
}

export function setSetting(key, value) {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value ?? ''))
}

export function seedSettings() {
  const dbh = getDb()
  // One durable batch, including when a tenant is being initialized inside a transaction.
  dbh.exec('SAVEPOINT seed_settings')
  try {
    const insert = dbh.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
    for (const [k, v] of Object.entries(SETTING_DEFAULTS)) insert.run(k, v)
    dbh.exec('RELEASE seed_settings')
  } catch (error) {
    try { dbh.exec('ROLLBACK TO seed_settings; RELEASE seed_settings') } catch { /* SQLite may already have aborted the transaction */ }
    throw error
  }
}

/* ---------- document numbering ---------- */

function nextNumber(table, column, prefix) {
  const row = get(`SELECT ${column} AS n FROM ${table} WHERE ${column} LIKE ? ORDER BY id DESC LIMIT 1`, `${prefix}-%`)
  const last = row ? parseInt(String(row.n).split('-').pop(), 10) : 1000
  // A number, once issued, is never issued again. Reading only the newest surviving row meant that
  // deleting the latest estimate handed EST-1163 to the next customer's quote — and anything still
  // pointing at the old one (an email, a team store, the customer's own records) now named a
  // different order. The high-water mark outlives the row.
  const key = `seq_${prefix}`
  const mark = Number(get('SELECT value FROM settings WHERE key = ?', key)?.value) || 0
  const next = Math.max(Number.isFinite(last) ? last : 1000, mark) + 1
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(next))
  return `${prefix}-${next}`
}

export const nextEstimateNumber = () => nextNumber('estimates', 'estimate_number', 'EST')
export const nextInvoiceNumber = () => nextNumber('invoices', 'invoice_number', 'INV')
export const nextJobNumber = () => nextNumber('jobs', 'job_number', 'JOB')

/* ---------- scheduling ---------- */

/**
 * Add N business days to a date (skips Sat/Sun). Shops quote turnaround in working days.
 */
export function addBusinessDays(from, days) {
  const d = new Date(`${String(from).slice(0, 10)}T12:00:00`)
  let left = Math.max(0, Number(days) || 0)
  while (left > 0) {
    d.setDate(d.getDate() + 1)
    if (d.getDay() !== 0 && d.getDay() !== 6) left--
  }
  // Local parts, not toISOString: local noon is the PREVIOUS UTC day east of UTC+12 (Auckland in
  // daylight time), which made every turnaround there land a day early.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Business days between two dates, negative if `to` is before `from`. */
export function businessDaysBetween(from, to) {
  // O(1) instead of one Date mutation per calendar day. The old loop counted, for each day after
  // `lo` up to and including `hi`, the ones that are Mon–Fri. Whole weeks contribute 5 each; the
  // remainder is walked by weekday index. Verified byte-identical to the day-walk on random pairs.
  const a = new Date(`${String(from).slice(0, 10)}T12:00:00`)
  const b = new Date(`${String(to).slice(0, 10)}T12:00:00`)
  const sign = b < a ? -1 : 1
  const [lo, hi] = b < a ? [b, a] : [a, b]
  const days = Math.round((hi - lo) / 86400000)
  if (days <= 0) return 0
  const weeks = Math.floor(days / 7)
  let n = weeks * 5
  let dow = lo.getDay()
  for (let i = 0; i < days - weeks * 7; i++) {
    dow = (dow + 1) % 7
    if (dow !== 0 && dow !== 6) n++
  }
  return n * sign
}

/**
 * The real due date for an approval-gated job: turnaround starts when art is approved,
 * not when the order was taken. Until approval lands, the date is a projection from today
 * — which is exactly the honesty every shop's terms promise and no tool delivers.
 */
export function scheduleFor(job) {
  const days = Number(job.turnaround_days) || 10
  // `slip` is always computed here so the dashboard and the job page can never disagree
  // about how late something is. Working days is the unit turnaround is quoted in;
  // calendar days is what the customer feels — both are returned.
  const withSlip = (o) => (job.due_date && o.due
    ? { ...o, slip: businessDaysBetween(job.due_date, o.due), slipCalendar: Math.round((new Date(`${o.due}T12:00:00`) - new Date(`${String(job.due_date).slice(0, 10)}T12:00:00`)) / 864e5) }
    : { ...o, slip: 0, slipCalendar: 0 })

  if (!job.approval_gated) return withSlip({ due: job.due_date, gated: false, projected: false, days })
  if (job.art_approved_at) {
    const approvedOn = localDateOf(job.art_approved_at)
    return withSlip({ due: addBusinessDays(approvedOn, days), gated: true, projected: false, days, approvedOn })
  }
  // Only jobs still waiting on a proof get a projected date. Once work has moved past
  // art approval the gate no longer applies, and re-projecting from today would invent
  // a slip that isn't real.
  if (!AWAITING_APPROVAL.has(job.stage)) return withSlip({ due: job.due_date, gated: true, projected: false, days, stale: true })
  return withSlip({ due: addBusinessDays(todayIso(), days), gated: true, projected: true, days })
}

const AWAITING_APPROVAL = new Set(['new', 'art_approval'])

/* ---------- activity feed ---------- */

export function logActivity(type, description, { contact_id = null, job_id = null } = {}) {
  run('INSERT INTO activities (contact_id, job_id, type, description, created_at) VALUES (?, ?, ?, ?, ?)', contact_id, job_id, type, description, now())
}

/* ---------- money ---------- */

// Totals come from the shared module the browser also imports, so the number in the
// estimate editor and the number on the invoice can never drift apart.
export { computeTotals, lineAmount, lineQty, lineUpcharge, sizeTotal, sizeSummary, rollupSizes, garmentLines, SIZES, SIZE_KEY, sizeKeys } from '../public/js/shared/pricing.js'
import { DEFAULT_UPCHARGES, SIZE_KEY as UP_SIZE_KEY, setMoneyDigits, currencyDigits } from '../public/js/shared/pricing.js'
export { roundMoney, currencyDigits, moneyDigits } from '../public/js/shared/pricing.js'

// Money precision follows the CURRENT shop's currency (pricing.js currencyDigits): one process
// serves many shops, so this is read per call from whichever tenant database the request is on —
// never cached across tenants. A database without the row (or without a settings table yet)
// answers 2, which is what every shop had before.
setMoneyDigits(() => {
  try { return currencyDigits(get("SELECT value FROM settings WHERE key = 'currency'")?.value || 'USD') } catch { return 2 }
})
import { moneyFormatter } from '../public/js/shared/format.js'

/**
 * The formatter for the CURRENT shop — its currency and locale, read from settings on each call so
 * a change in Settings is live on the next request. This is the only way server code should turn
 * a number into money: server.mjs, the assistant, the receptionist, Slack, automations and the
 * quick-quote engine all had their own `'$' + toLocaleString('en-US')`, which is why a UK shop was
 * invoicing in dollars.
 */
export const shopFormat = () => {
  const s = getSettings()
  return moneyFormatter({ currency: s.currency, locale: s.locale })
}

/**
 * Stamp the upcharge table a set of lines is being priced with onto the lines themselves.
 *
 * lineUpcharges() reads `item.size_upcharges` when it is there and the shop's LIVE table when it
 * is not, so a line with no snapshot re-prices every time the shop edits an ordinary documented
 * setting — on documents the customer is already holding. sanitizeEstimateItems has done this
 * since the freeze shipped, but it guards only the two hand-edited routes; nine other writers
 * (reorder, duplicate, autopilot, CSV import, the v1 API, gang sheets, quick quote, the
 * receptionist and the assistant) stored bare lines. A 300-tee autopilot quote printed lines
 * summing $3,499.00 under its own stored "Subtotal $3,369.00" after one upcharge change, and the
 * QuickBooks push then refused it forever — "lines total X but the invoice is Y" is unresolvable
 * from any screen, because the number that moved is not on the invoice.
 *
 * Only ever fills a blank: a document re-saved for an unrelated reason must not re-price itself.
 */
export function freezeUpcharges(items, upcharges = getUpcharges()) {
  const snap = {}
  for (const [k, v] of Object.entries(upcharges || {})) {
    const key = String(k).trim().toUpperCase()
    const n = Number(v)
    if (UP_SIZE_KEY.test(key) && Number.isFinite(n) && n !== 0) snap[key] = n
  }
  return (items || []).map((it) => {
    if (!it || typeof it !== 'object' || Array.isArray(it)) return it
    if (it.size_upcharges != null) {
      // A caller cannot post junk into the table its own line is priced by.
      if (typeof it.size_upcharges !== 'object' || Array.isArray(it.size_upcharges)) {
        const { size_upcharges: _drop, ...rest } = it
        return rest
      }
      return it
    }
    if (!it.sizes || typeof it.sizes !== 'object' || Array.isArray(it.sizes) || !Object.keys(it.sizes).length) return it
    return { ...it, size_upcharges: snap }
  })
}

/**
 * Drop webhook delivery history past its retention window.
 *
 * Every outbound webhook writes a row here with its full payload, and nothing ever removed them —
 * a shop with a busy Zapier hook accumulates rows (and payload bodies) forever, in a SQLite file
 * that also has to hold the actual business. The Developers screen only ever shows the last 25.
 *
 * Returns the number of rows removed. `PSC_WEBHOOK_RETENTION_DAYS=0` disables the sweep entirely
 * for anyone who wants to keep the lot.
 */
// `??` only falls back on undefined/null, and `cp .env.example .env` — the documented first step
// of every install path — set this to the EMPTY STRING. Number('') is 0, and 0 means "keep
// everything", so every install that followed the docs silently switched webhook retention from
// 30 days to forever, on a table that grows with every outbound delivery. Blank means unset; an
// explicit "0" still means keep everything.
export function pruneWebhookDeliveries(days = Number(String(process.env.PSC_WEBHOOK_RETENTION_DAYS ?? '').trim() || 30)) {
  if (!Number.isFinite(days) || days <= 0) return 0
  const cutoff = new Date(Date.now() - days * 86400_000).toISOString().replace('T', ' ').slice(0, 19)
  // Never delete something still being retried — it hasn't reached a terminal state yet.
  const r = run(`DELETE FROM webhook_deliveries WHERE created_at < ? AND status IN ('delivered','failed')`, cutoff)
  // The same daily sweep clears two caches that only ever grew: API idempotency receipts (a full
  // response body per Idempotency-Key — a retry a month later is a new request by any standard)
  // and supplier lookups older than a week (stale prices nobody should quote from). Either table
  // may not exist on a database that has never used the feature.
  for (const [sql, arg] of [
    ['DELETE FROM api_create_receipts WHERE replace(substr(created_at, 1, 19), \'T\', \' \') < ?', new Date(Date.now() - 30 * 86400_000).toISOString().replace('T', ' ').slice(0, 19)],
    ['DELETE FROM blank_cache WHERE updated_at IS NOT NULL AND replace(substr(updated_at, 1, 19), \'T\', \' \') < ?', new Date(Date.now() - 7 * 86400_000).toISOString().replace('T', ' ').slice(0, 19)],
  ]) { try { run(sql, arg) } catch { /* table not created yet */ } }
  return Number(r?.changes || 0)
}

/**
 * Effective invoice status, computed in SQL.
 *
 * The stored `status` column only changes when something writes to the invoice, but "overdue" is a
 * function of the calendar — an invoice goes overdue while nobody is touching it. The dashboard
 * always computed money-at-risk live from `due_date`, while the invoice list filtered on the
 * stored column, so an invoice that quietly passed its due date showed in the dashboard total and
 * then wasn't there under Invoices → Overdue. Same precedence as syncInvoiceStatus() below: paid,
 * then partial, then overdue. Pass today's date (YYYY-MM-DD) as the bound parameter.
 */
/**
 * The seven columns of the Job Board, and the ONLY values `jobs.stage` may hold.
 *
 * It lived in server.mjs, which lib/automations.mjs cannot import (cycle) — so the automation
 * action "Move the job to a stage" wrote whatever string was typed into a free-text box, and a
 * stage no column matches is a job that vanishes from the board while every count still includes
 * it. Here, so the engine, the routes and the builder all measure against one list.
 */
export const JOB_STAGES = [
  { key: 'new', label: 'New' },
  { key: 'art_approval', label: 'Art Approval' },
  { key: 'prepress', label: 'Prepress' },
  { key: 'production', label: 'Production' },
  { key: 'qc', label: 'QC' },
  { key: 'shipping', label: 'Shipping' },
  { key: 'complete', label: 'Complete' },
]
export const JOB_STAGE_KEYS = JOB_STAGES.map((s) => s.key)
/** A job is 'complete' exactly when it is in the Complete column. Four writers already agree. */
export const statusForStage = (stage) => (stage === 'complete' ? 'complete' : 'active')

/**
 * Stamp the day a job actually shipped, on the first crossing into shipping or complete.
 *
 * jobs.ship_date has existed since the v1 migrations and for a long time NOTHING wrote it, so the
 * packing slip's DATE cell fell back to the day the job was BOOKED — seventy days stale on an
 * ordinary order, printed on the document the receiving clerk signs. The board drag was taught to
 * stamp it, then POST /api/scan and POST /api/v1/jobs/:id/stage, and the helper's own docstring
 * then claimed it was "called by all three, so the fourth writer cannot forget".
 *
 * There were five. lib/automations.mjs's `job.move` action and lib/assistant.mjs's doMoveJob both
 * write `stage` directly and never stamped it: an automation move printed a packing slip 72 days
 * stale, and "move JOB-1002 to shipping" in the assistant printed one 122 days stale. No route or
 * field anywhere in the product writes ship_date, so neither is fixable from any screen.
 *
 * It lives here, next to statusForStage, because that is the other rule every stage-writer has to
 * obey and it is here for exactly the same reason — the automations action was once the one
 * stage-writer of five that forgot THAT one. A helper that lives in server.mjs cannot be obeyed by
 * the two writers that live in lib/.
 *
 * Stamped only on the first crossing: a card dragged back and forth, or a ticket re-scanned at the
 * pack bench, must not keep rewriting the day the box actually went out.
 */
export function stampShipDate(job, stage) {
  if (stage !== 'shipping' && stage !== 'complete') return
  if (!job || job.ship_date) return
  run('UPDATE jobs SET ship_date = ? WHERE id = ?', todayIso(), job.id)
}

export const EFFECTIVE_STATUS_SQL = `(CASE
  WHEN i.status = 'void' THEN 'void'
  WHEN i.amount_paid >= i.amount_due - 0.005 THEN 'paid'
  WHEN i.due_date IS NOT NULL AND i.due_date != '' AND i.due_date < ? THEN 'overdue'
  WHEN i.amount_paid > 0 THEN 'partial'
  ELSE 'unpaid' END)`

/**
 * Overdue is now tested BEFORE partial, which changes which bucket a part-paid, past-due invoice
 * lands in — and it was previously landing in one no screen could show.
 *
 * The Invoices screen offers all / unpaid / overdue / partial / paid. Because the old order put
 * 'partial' first, an invoice with a deposit against it and a due date three weeks gone was
 * reported 'partial' and never appeared under Overdue — while the dashboard's money-at-risk KPI
 * and the follow-up scan, which both use `status != 'paid' AND due_date < today`, counted it as
 * overdue. The dashboard said money was at risk and no list could tell you which invoice.
 *
 * Being past due is the fact that needs acting on. A deposit does not make a late invoice
 * on-time, so 'overdue' wins and the amount outstanding is what the row shows.
 */

/**
 * Today in the same YYYY-MM-DD form the due_date column uses — on the SHOP's calendar.
 *
 * It was the UTC date, so at 6pm in California an invoice due today read overdue, net terms landed
 * a day late and a job shipped that evening stamped tomorrow. Reads just the one settings row (not
 * getSettings) because it runs inside per-row loops; the zone's formatter is cached in shop-time.
 */
export function shopTimezoneSetting() {
  let saved = ''
  try { saved = get("SELECT value FROM settings WHERE key = 'timezone'")?.value || '' } catch { saved = '' }
  return saved || requestZoneHint()
}
export const todayIso = () => isoInZone(shopTimezoneSetting())
/** UTC stamp of shop-local midnight on `iso` — the lower bound for "since this local date" on a UTC column. */
export const utcStartOfLocalDay = (iso) => utcStampOfLocalMidnight(shopTimezoneSetting(), iso)
/** The shop-local date `n` days from today (negative = past). Bind it; never SQL date('now'). */
export const isoDaysFrom = (n) => addDaysIso(todayIso(), n)
/**
 * The shop-local calendar date of a stored UTC timestamp ('YYYY-MM-DD HH:MM:SS', as now() writes).
 * A bare date passes through unchanged — it is already a calendar date, not an instant.
 */
export function localDateOf(ts) {
  const s = String(ts || '')
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s)) return s.slice(0, 10)
  const at = new Date(s.replace(' ', 'T') + (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? '' : 'Z'))
  return Number.isFinite(at.getTime()) ? isoInZone(shopTimezoneSetting(), at) : s.slice(0, 10)
}

/** Recompute invoice status from its payments. Returns the updated row. */
export function syncInvoiceStatus(invoiceId) {
  const inv = get('SELECT * FROM invoices WHERE id = ?', invoiceId)
  if (!inv) return null
  const paid = round2(get('SELECT COALESCE(SUM(amount), 0) AS p FROM payments WHERE invoice_id = ?', invoiceId).p)
  // A voided invoice stays voided: it is a bookkeeping record, not an outstanding demand, and a
  // payment arriving against it must not silently revive it.
  //
  // It must still show the money, though. Returning early without writing amount_paid meant a
  // payment row could exist — counted in Revenue MTD, pushed to QuickBooks — while the invoice it
  // was attached to read $0.00 paid, so the only document a human looks at was the one place the
  // charge was invisible. Record the amount, hold the status.
  if (inv.status === 'void') {
    if (Math.abs(paid - (Number(inv.amount_paid) || 0)) > 0.005) {
      run('UPDATE invoices SET amount_paid = ? WHERE id = ?', paid, invoiceId)
      return get('SELECT * FROM invoices WHERE id = ?', invoiceId)
    }
    return inv
  }
  // Same precedence as EFFECTIVE_STATUS_SQL — overdue before partial. These two must agree or the
  // list and the dashboard disagree about the same invoice, which is how this drifted before.
  let status = 'unpaid'
  if (paid >= inv.amount_due - 0.005) status = 'paid'
  else if (inv.due_date && inv.due_date < todayIso()) status = 'overdue'
  else if (paid > 0) status = 'partial'
  // Leaving 'paid' re-arms invoice.paid (paid_notified_at), so paying it off again announces again.
  run('UPDATE invoices SET amount_paid = ?, status = ?, paid_at = ?, paid_notified_at = CASE WHEN ? THEN paid_notified_at ELSE NULL END WHERE id = ?',
    paid, status, status === 'paid' ? (inv.paid_at || now()) : null, status === 'paid' ? 1 : 0, invoiceId)
  return get('SELECT * FROM invoices WHERE id = ?', invoiceId)
}

seedSettings()

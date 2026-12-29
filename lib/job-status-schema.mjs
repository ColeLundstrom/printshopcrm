/**
 * A shop's own job statuses ("Waiting on blanks", "Burning screens", "Ready for pickup").
 *
 * Each one lives inside one of the seven board stages, and jobs.stage stays the only thing the
 * rest of the product reads: capacity, costing, the calendar, Run Next and the customer page all
 * work exactly as before. That is also what makes this safe to roll back. An older version never
 * looks at these two tables, and no job ever holds a stage it does not know.
 *
 * The trigger clears a job's status whenever the job leaves the stage that status belongs to. Six
 * different places write jobs.stage (the board, a scan, a task, an automation, the API and the
 * assistant), and a rule each of them has to remember is a rule one of them forgets.
 */
export function initJobStatusSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS shop_job_statuses(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT 'gray', stage TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS job_status_marks(job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE, status_id INTEGER NOT NULL REFERENCES shop_job_statuses(id) ON DELETE CASCADE, set_by TEXT NOT NULL DEFAULT '', set_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS idx_job_status_marks_status ON job_status_marks(status_id);
    CREATE TRIGGER IF NOT EXISTS job_status_follows_stage AFTER UPDATE OF stage ON jobs WHEN NEW.stage IS NOT OLD.stage
    BEGIN
      DELETE FROM job_status_marks WHERE job_id=NEW.id AND status_id NOT IN (SELECT id FROM shop_job_statuses WHERE stage=NEW.stage);
    END;`)
}

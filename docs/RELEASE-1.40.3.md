# 1.40.3 – Customer imports and backup checks

Base: [1.40.2](RELEASE-1.40.2.md). No database migration or dependency changes.

- **Customers → Import CSV:** accept the spreadsheet text marker before a phone number in
  exports such as Square's. Preview separates missing names from rejected contacts and
  shows up to five rejected rows with reasons. Multiple recipients are still refused.
  Preview again before retrying an old import: existing email addresses are skipped, not
  overwritten, and records without an email cannot be matched.
- **Nightly backup:** require SQLite to return exactly `ok` and exit successfully.
  A failed check now leaves older backups alone, skips the configured Drive upload and
  exits with an error. A failed run may still leave a local archive; do not use it.
- **Pre-upgrade snapshot:** if the destination cannot be cleared or created, the command
  stops with an actionable error. Its regression test uses a private, deterministic test path.

If your scheduler calls a separate copy of `deploy/backup.sh` (for example
`/usr/local/bin/printshopcrm-backup`), update and verify that copy separately. Updating
the application alone does not replace it. Test a full restore, including artwork, in an
isolated installation before relying on a backup.

Sources: [issue #35](https://github.com/ColeLundstrom/printshopcrm/issues/35),
[the CSV change in #43](https://github.com/ColeLundstrom/printshopcrm/commit/ee3fc1df479aef6e292202a4005a046e4b341b04)
and [backup check #38](https://github.com/ColeLundstrom/printshopcrm/pull/38).

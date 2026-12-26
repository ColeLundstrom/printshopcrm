// One scheduler per health database. During imports, a tight loop of probes can
// otherwise compete with the importer for thousands of durable disk flushes.
// Only callers waiting BEFORE the next write share it. Never reuse a completed
// result, even if the previous probe succeeded a millisecond ago.
export function createHealthWriter({ now = () => performance.now(), schedule = setTimeout } = {}) {
  const spacingMs = 50
  let lastStart = -Infinity
  let waiting = null

  return function check(write, importing) {
    if (waiting) return waiting
    const start = now()
    const delay = spacingMs - (start - lastStart)
    if (!importing || delay <= 0) {
      lastStart = start
      return write()
    }
    waiting = new Promise((resolve, reject) => {
      schedule(() => {
        waiting = null
        lastStart = now()
        try { resolve(write()) } catch (error) { reject(error) }
      }, Math.ceil(delay))
    })
    return waiting
  }
}

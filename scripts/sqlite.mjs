// Local implementations of the four D1 operations used by the Worker.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
export function openDb(path = ':memory:') {
  const db = new DatabaseSync(path)
  db.exec(
    'PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)',
  )
  for (const file of readdirSync('drizzle')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    if (db.prepare('SELECT 1 FROM migrations WHERE name=?').get(file)) continue
    db.exec('BEGIN')
    db.exec(readFileSync('drizzle/' + file, 'utf8'))
    db.prepare('INSERT INTO migrations VALUES(?)').run(file)
    db.exec('COMMIT')
  }
  function prepare(q, params = []) {
    const s = db.prepare(q)
    return {
      bind: (...args) => prepare(q, args),
      first: () => s.get(...params),
      run: () => ({ meta: s.run(...params) }),
      all: () => ({ results: s.all(...params) }),
    }
  }
  return {
    prepare,
    batch(statements) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const results = statements.map((s) => s.run())
        db.exec('COMMIT')
        return results
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    close: () => db.close(),
  }
}

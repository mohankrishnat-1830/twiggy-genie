// Use a real HTTP socket with an isolated, in-memory SQLite database in tests.
// BASE_URL switches all requests to a deployed server without starting a local one.
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { once } from 'node:events'
export async function start(base = process.env.BASE_URL) {
  if (base) return { base: base.replace(/\/$/, ''), close: () => {} }
  const { api } = await import('../worker/api.js')
  const { openDb } = await import('../scripts/sqlite.mjs')
  const db = openDb()
  const server = createServer(async (req, res) => {
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req)
    const resp = await api(
      new Request('http://' + req.headers.host + req.url, {
        body,
        method: req.method,
        headers: req.headers,
        duplex: 'half',
      }),
      db,
    )
    res.writeHead(resp.status, Object.fromEntries(resp.headers))
    if (!resp.body) return res.end()
    const input = Readable.fromWeb(resp.body)
    res.on('close', () => input.destroy())
    input.pipe(res)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    base: 'http://127.0.0.1:' + server.address().port,
    close() {
      server.close()
      server.closeAllConnections()
      db.close()
    },
    db,
  }
}
export async function token(base, options = {}) {
  const res = await fetch(base + '/api/eval/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500, ...options }),
  })
  if (!res.ok) throw new Error('Test token endpoint returned ' + res.status)
  const data = await res.json()
  if (!data.token) throw new Error('Token unavailable')
  return data.token
}
export async function ask(base, key, message) {
  const r = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  })
  if (!r.ok) throw new Error('Chat HTTP ' + r.status)
  const rows = (await r.text())
    .trim()
    .split(/\n\n/)
    .map((s) => {
      const [event, data] = s.split('\n')
      return { kind: event.slice(7), data: JSON.parse(data.slice(6)) }
    })
  return {
    ...rows.at(-1).data,
    calls: rows.filter((e) => e.kind === 'tool').map((e) => e.data.name),
    final: rows.at(-1).kind,
  }
}

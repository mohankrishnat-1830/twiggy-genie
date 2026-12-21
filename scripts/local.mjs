import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { mkdirSync } from 'node:fs'
import { openDb } from './sqlite.mjs'
import './bundle.mjs'
const { default: worker } = await import('../dist/server/index.js')
mkdirSync('.local', { recursive: true })
const DB = openDb('.local/twiggy.sqlite')
const args = process.argv.slice(2)
const option = (key, fallback) => (args.includes(key) ? args[args.indexOf(key) + 1] : fallback)
const port = Number(option('--port', process.env.PORT || 8787))
const server = createServer(async (req, res) => {
  try {
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req)
    const host = req.headers['x-forwarded-host'] || req.headers.host
    const proto = req.headers['x-forwarded-proto'] || 'http'
    const request = new Request(proto + '://' + host + req.url, {
      method: req.method,
      headers: req.headers,
      body,
      duplex: 'half',
    })
    const response = await worker.fetch(request, { DB })
    res.writeHead(response.status, Object.fromEntries(response.headers))
    if (!response.body) return res.end()
    const stream = Readable.fromWeb(response.body)
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  } catch (e) {
    console.error(e.name)
    res.writeHead(500).end()
  }
})
server.listen(port, option('--host', process.env.HOST || '127.0.0.1'), () =>
  console.log('Twiggy running at http://localhost:' + port),
)

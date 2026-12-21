import { api } from './api.js'
import assets from 'virtual:assets'
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path === '/mcp' || path.startsWith('/api/')) return api(request, env.DB)
    if (!Object.hasOwn(assets, path)) return new Response('Not found', { status: 404 })
    const [type, data] = assets[path]
    const body = type.startsWith('text/') ? data : Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    return new Response(body, {
      headers: {
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': path === '/' ? 'no-store' : 'public, max-age=300',
        'Referrer-Policy': 'same-origin',
        'Content-Security-Policy':
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'",
      },
    })
  },
}

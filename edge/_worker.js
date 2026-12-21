// Public assessment entry. The origin hosting platform reserves its own /mcp
// for ChatGPT sign-in. External clients use the same handler at /api/mcp.
// Only the application routes and their required headers can reach the origin.
const origin = 'https://twiggy-genie-orders.mohan-krishn-4091.chatgpt.site'
const assets = new Set(['/','/app.js','/app.css','/food.webp','/mascots.webp','/dm-sans.woff2','/manrope.woff2'])
export default {
  async fetch(request) {
    const url = new URL(request.url)
    const mcp = url.pathname === '/mcp'
    if (!mcp && !assets.has(url.pathname) && !url.pathname.startsWith('/api/')) {
      return new Response('Not found', {status:404})
    }
    const headers = new Headers()
    for (const name of ['accept','content-type','authorization','mcp-protocol-version','last-event-id']) {
      if(request.headers.has(name)) headers.set(name,request.headers.get(name))
    }
    const cookie = request.headers.get('cookie')?.match(/(?:^|;\s*)(twiggy=[0-9a-f]{64})(?:;|$)/)?.[1]
    if (cookie && !mcp) headers.set('cookie',cookie)
    const incoming = request.headers.get('origin')
    if (incoming && incoming !== url.origin) {
      if (!mcp || !/^http:\/\/(127\.0\.0\.1|localhost):6274$/.test(incoming)) {
        return new Response('Origin denied',{status:403})
      }
      headers.set('origin',incoming)
    }
    const target = origin + (mcp ? '/api/mcp' : url.pathname) + url.search
    const upstream = await fetch(target, {
      method:request.method, headers, body:request.body, redirect:'manual'
    })
    const response = new Response(upstream.body,upstream)
    // Keep host-scoped application cookies. Never forward the provider's cookies.
    const cookies = upstream.headers.getAll('Set-Cookie')
    response.headers.delete('Set-Cookie')
    for(const value of cookies) if(value.startsWith('twiggy='))response.headers.append('Set-Cookie',value)
    return response
  }
}

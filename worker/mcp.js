import { definitions, invoke } from './tools.js'

// Stateless Streamable HTTP, JSON response mode. No resumable GET stream.
const supported = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26']
const serverInfo = { name: 'twiggy-genie', version: '1.0.0' }
const capabilities = { tools: { listChanged: false } }
export const humanError = (e) =>
  e.status
    ? { code: e.code, message: e.message }
    : { code: 'INTERNAL', message: 'Something went wrong. Please refresh and retry.' }
export async function mcp(user, request) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  let id = null
  const reply = (data, status = 200) => Response.json({ jsonrpc: '2.0', id, ...data }, { status })
  const error = (code, message, status = 200) => reply({ error: { code, message } }, status)
  const version = request.headers.get('mcp-protocol-version')
  if (version && !supported.includes(version)) return error(-32600, 'Unsupported protocol version', 400)
  let msg
  try {
    msg = await request.json()
  } catch {
    return error(-32700, 'Parse error', 400)
  }
  if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string')
    return error(-32600, 'Invalid request', 400)
  if (msg.id === undefined) return new Response(null, { status: 202 })
  if (typeof msg.id !== 'string' && !Number.isInteger(msg.id)) return error(-32600, 'Invalid id', 400)
  id = msg.id
  const { method, params } = msg
  if (method === 'server/discover')
    return reply({ result: { serverInfo, capabilities, supportedVersions: supported } })
  if (method === 'initialize') {
    const protocolVersion = supported.includes(params?.protocolVersion)
      ? params.protocolVersion
      : '2025-11-25'
    return reply({
      result: {
        protocolVersion,
        serverInfo,
        capabilities,
        instructions:
          'Respect profile constraints. Display the complete preview, ask for approval and wait. Ask separately again if required.',
      },
    })
  }
  if (method === 'ping') return reply({ result: {} })
  if (method === 'tools/list') return reply({ result: { tools: definitions } })
  if (method !== 'tools/call') return error(-32601, 'Method not found')
  if (!definitions.some((t) => t.name === params?.name)) return error(-32602, 'Unknown tool')
  try {
    const data = await invoke(user, params.name, params.arguments)
    return reply({
      result: {
        structuredContent: data,
        content: [{ type: 'text', text: JSON.stringify(data) }],
        isError: false,
      },
    })
  } catch (e) {
    if (!e.status) console.error('Tool failure', params.name, e.name)
    return reply({
      result: { isError: true, content: [{ type: 'text', text: JSON.stringify(humanError(e)) }] },
    })
  }
}

import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { start, token } from './harness.mjs'
import { pathToFileURL } from 'node:url'

export async function smoke(base) {
  const auth = await token(base, { allergens: ['peanut'] })
  const client = new Client({ name: 'twiggy-walkthrough', version: '1.0.0' })
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
        requestInit: { headers: { Authorization: 'Bearer ' + auth } },
      }),
    )
    const { tools } = await client.listTools()
    assert.equal(tools.length, 8)
    for (const tool of tools) {
      assert.equal(tool.inputSchema.type, 'object')
      assert.equal(tool.outputSchema.type, 'object')
    }
    const call = async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args })
      assert.equal(result.isError, false, name + ' failed')
      return result.structuredContent
    }
    const { restaurants } = await call('search_restaurants', {
      query: 'paneer',
      max_price: 300,
      max_eta_minutes: 30,
      min_spice: 4,
    })
    const { items } = await call('get_menu', {
      restaurant_id: restaurants[0].id,
      query: 'paneer',
      min_spice: 4,
    })
    const cart = await call('add_to_cart', { dish_id: items[0].id })
    assert.equal((await call('view_cart')).total, cart.total)
    assert.ok(
      (await client.callTool({ name: 'place_order', arguments: { confirmation_id: 'invalid' } })).isError,
    )
    const { confirmation_id } = await call('preview_order')
    const { order_id } = await call('place_order', { confirmation_id })
    assert.ok(order_id)
    assert.ok((await client.callTool({ name: 'place_order', arguments: { confirmation_id } })).isError)
    assert.ok(['PLACED', 'ACCEPTED'].includes((await call('track_order', { order_id })).status))
    assert.equal((await call('cancel_order', { order_id })).status, 'CANCELLED')
    console.log('Official TypeScript SDK passed all eight tools, rejection and replay checks')
  } finally {
    await client.close()
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = await start()
  try {
    await smoke(app.base)
  } finally {
    app.close()
  }
}

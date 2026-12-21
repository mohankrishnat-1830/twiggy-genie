import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const workerPath = resolve(projectRoot, 'dist/server/index.js')
const manifestPath = resolve(projectRoot, 'dist/.openai/hosting.json')

const [source, manifest] = await Promise.all([
  readFile(workerPath, 'utf8'),
  readFile(manifestPath, 'utf8'),
])
JSON.parse(manifest)

// A data URL forces ESM parsing even though the generated output has no package.json.
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const workerModule = await import(moduleUrl)
assert.equal(
  typeof workerModule.default?.fetch,
  'function',
  `${pathToFileURL(workerPath)} must export default.fetch`,
)

// Legal information must be available to visitors before a session or database is ready.
const getAsset = async (path) => {
  const response = await workerModule.default.fetch(new Request('https://twiggy.test' + path), {})
  assert.equal(response.status, 200, path)
  return response.text()
}
const home = await getAsset('/')
const client = await getAsset('/app.js')
assert.match(home, /<footer>[\s\S]*© 2026 Mohan Krishna T\. All rights reserved\.[\s\S]*data-act="licence"/)
assert.ok(client.includes('Public access to this project does not grant a licence'))
assert.ok(client.includes('Twiggy Genie third-party notices'))

console.log('Artifact exports default.fetch and serves the copyright, licence and third-party notices')

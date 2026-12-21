import { build } from 'esbuild'
import { writeFile, readFile, cp, mkdir, rm } from 'node:fs/promises'
const file = async (name, encoding = 'utf8') => readFile(name, encoding)
const banner = { js: '/*! Twiggy Genie © 2026 Mohan Krishna T. All rights reserved. */' }
const assets = {
  '/': ['text/html; charset=utf-8', await file('web/index.html')],
  '/app.css': ['text/css; charset=utf-8', await file('web/app.css')],
  '/app.js': [
    'text/javascript; charset=utf-8',
    (
      await build({
        entryPoints: ['web/app.js'],
        // Import the repository's extensionless LICENSE and third-party notices as plain text.
        loader: { '': 'text', '.txt': 'text' },
        banner,
        bundle: true,
        minify: true,
        write: false,
        format: 'esm',
      })
    ).outputFiles[0].text,
  ],
}
for (const name of ['mascots', 'food'])
  assets['/' + name + '.webp'] = ['image/webp', await file('web/' + name + '.webp', 'base64')]
for (const name of ['dm-sans', 'manrope'])
  assets['/' + name + '.woff2'] = [
    'font/woff2',
    await file(
      'node_modules/@fontsource-variable/' + name + '/files/' + name + '-latin-wght-normal.woff2',
      'base64',
    ),
  ]
await rm('dist', { recursive: true, force: true })
await mkdir('dist/.openai', { recursive: true })
try {
  await cp('.openai/hosting.json', 'dist/.openai/hosting.json')
} catch (error) {
  if (error.code !== 'ENOENT') throw error
  await writeFile('dist/.openai/hosting.json', '{}')
}
await cp('drizzle', 'dist/drizzle', { recursive: true })
await build({
  entryPoints: ['worker/index.js'],
  banner,
  outfile: 'dist/server/index.js',
  format: 'esm',
  platform: 'browser',
  minify: true,
  bundle: true,
  target: 'es2022',
  plugins: [
    {
      name: 'site',
      setup(b) {
        b.onResolve({ filter: /^virtual:assets$/ }, () => ({ path: 'assets', namespace: 'site' }))
        b.onLoad({ filter: /.*/, namespace: 'site' }, () => ({
          contents: JSON.stringify(assets),
          loader: 'json',
        }))
      },
    },
  ],
})

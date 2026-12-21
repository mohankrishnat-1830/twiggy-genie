// Run only from the extracted submission folder to publish a NEW public repo.
// The fixed allowlist excludes local accounts, databases, sessions and deployments.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const run = (command, ...args) => execFileSync(command, args, { stdio: 'inherit' })
const get = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim()
if (!process.argv.includes('--public')) throw Error('Pass --public to create a new public repository.')
if (existsSync('.git')) throw Error('Use a clean extraction to avoid republishing existing history.')
const files = JSON.parse(readFileSync('submission-files.json', 'utf8'))
for (const path of files) {
  if (!existsSync(path) || path.startsWith('-') || path.includes('..') || path.startsWith('/')) {
    throw Error('Invalid or missing source file ' + path)
  }
}
run('git', '--version')
run('gh', '--version')
try {
  run('gh', 'auth', 'status', '--hostname', 'github.com')
} catch {
  run('gh', 'auth', 'login', '--hostname', 'github.com', '--web', '--git-protocol', 'https')
}
const owner = get('gh', 'api', 'user', '--jq', '.login')
const id = get('gh', 'api', 'user', '--jq', '.id')
const repo = owner + '/twiggy-genie'
run('git', 'init', '-b', 'main')
run('git', 'add', '--', ...files)
run('git', '-c', 'user.name=' + owner, '-c', 'user.email=' + id + '+' + owner + '@users.noreply.github.com',
  'commit', '-m', 'Build Twiggy Genie commerce, MCP tools, chat and evaluations')
run('gh', 'repo', 'create', repo, '--public', '--source=.', '--remote=origin',
  '--description', 'Food ordering simulator with eight authenticated MCP tools and a conversational web app',
  '--homepage', 'https://twiggy-genie-mcp.pages.dev', '--push')
run('gh', 'repo', 'view', repo, '--json', 'url,visibility,createdAt')

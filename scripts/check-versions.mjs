import { readFileSync } from 'node:fs'
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const pkg = read('package.json')
let failed = false
for (const manifest of ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json']) {
  const plugin = read(manifest)
  if (pkg.version !== plugin.version) {
    console.error(`version mismatch: package.json=${pkg.version} ${manifest}=${plugin.version}`)
    failed = true
  }
}
if (failed) process.exit(1)

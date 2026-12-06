/**
 * AGENTS.md support for the Codex plugin channel.
 *
 * Codex reads AGENTS.md, not CLAUDE.md, so `init --journal-only --agent codex`
 * (what the Codex log skill runs on first use) writes the whydone marker block
 * there, with skill names Codex understands. hide / publish / uninstall
 * --purge treat an AGENTS.md that carries the block exactly like CLAUDE.md.
 * Real temp dirs + real git, like storage-local.test.ts.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { readExcludedLines } from '../src/lib/git-exclude.js'
import { MARKER_START, hasMarkerBlock, patchClaudeMd } from '../src/lib/marker-block.js'
import initCommand from '../src/commands/init.js'
import hideCommand from '../src/commands/hide.js'
import publishCommand from '../src/commands/publish.js'

function git(cwd: string, ...argv: string[]): void {
  const res = spawnSync('git', argv, { cwd, encoding: 'utf-8' })
  if (res.status !== 0) throw new Error(`git ${argv.join(' ')} failed: ${res.stderr}`)
}

function gitStatus(cwd: string): string[] {
  const res = spawnSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf-8' })
  return res.stdout.split('\n').filter((l) => l.trim() !== '')
}

async function runCmd(cmd: unknown, projectDir: string, args: Record<string, unknown>): Promise<void> {
  const originalCwd = process.cwd()
  process.chdir(projectDir)
  try {
    await (cmd as any).run({
      args: { 'dry-run': false, quiet: true, 'no-color': true, ...args },
    })
  } finally {
    process.chdir(originalCwd)
  }
}

/** Runs a command that is expected to call process.exit(1). */
async function runExpectingExit(cmd: unknown, projectDir: string, args: Record<string, unknown>): Promise<void> {
  const originalExit = process.exit
  const originalWrite = process.stderr.write.bind(process.stderr)
  process.exit = ((code?: number | string) => {
    throw new Error(`process.exit(${code})`)
  }) as typeof process.exit
  process.stderr.write = (() => true) as typeof process.stderr.write
  try {
    await expect(runCmd(cmd, projectDir, args)).rejects.toThrow('process.exit(1)')
  } finally {
    process.exit = originalExit
    process.stderr.write = originalWrite
  }
}

const INIT_DEFAULTS = { force: false, global: false, yes: false, hook: true, local: false }
const JOURNAL_ONLY_CODEX = { ...INIT_DEFAULTS, 'journal-only': true, agent: 'codex' }

describe('init --journal-only --agent codex', () => {
  let repo: string

  beforeEach(async () => {
    repo = await mkdtemp(path.join(tmpdir(), 'whydone-agentsmd-test-'))
    git(repo, 'init', '-q')
  })

  afterEach(async () => {
    await rm(repo, { recursive: true, force: true })
  })

  it('writes the block into AGENTS.md with Codex skill names, and no CLAUDE.md', async () => {
    await runCmd(initCommand, repo, JOURNAL_ONLY_CODEX)

    expect(existsSync(path.join(repo, '.whydone', 'INDEX.md'))).toBe(true)
    expect(existsSync(path.join(repo, 'CLAUDE.md'))).toBe(false)
    const agents = await readFile(path.join(repo, 'AGENTS.md'), 'utf-8')
    expect(agents).toContain(MARKER_START)
    expect(agents).toContain('whydone `recall` skill')
    expect(agents).toContain('whydone `log` skill')
    expect(agents).not.toContain('/recall')
    expect(agents).not.toContain('/log')
  })

  it('keeps the user\'s own AGENTS.md text and appends the block once', async () => {
    await writeFile(path.join(repo, 'AGENTS.md'), '# Rules\n\nUse tabs.\n', 'utf-8')
    await runCmd(initCommand, repo, JOURNAL_ONLY_CODEX)
    await runCmd(initCommand, repo, JOURNAL_ONLY_CODEX)

    const agents = await readFile(path.join(repo, 'AGENTS.md'), 'utf-8')
    expect(agents.startsWith('# Rules\n\nUse tabs.\n')).toBe(true)
    expect(agents.split(MARKER_START)).toHaveLength(2)
  })

  it('--local hides .whydone/ and an untracked AGENTS.md', async () => {
    await runCmd(initCommand, repo, { ...JOURNAL_ONLY_CODEX, local: true })

    expect(gitStatus(repo)).toEqual([])
    const lines = await readExcludedLines(repo)
    expect(lines).toContain('/.whydone/')
    expect(lines).toContain('/AGENTS.md')
    expect(lines).not.toContain('/CLAUDE.md')
  })

  it('without --agent the bootstrap still writes CLAUDE.md (Claude Code default unchanged)', async () => {
    await runCmd(initCommand, repo, { ...INIT_DEFAULTS, 'journal-only': true })
    expect(existsSync(path.join(repo, 'CLAUDE.md'))).toBe(true)
    expect(existsSync(path.join(repo, 'AGENTS.md'))).toBe(false)
    expect(await readFile(path.join(repo, 'CLAUDE.md'), 'utf-8')).toContain('`/recall`')
  })

  it('rejects an unknown --agent and --agent codex without --journal-only, writing nothing', async () => {
    await runExpectingExit(initCommand, repo, { ...INIT_DEFAULTS, 'journal-only': true, agent: 'cursor' })
    await runExpectingExit(initCommand, repo, { ...INIT_DEFAULTS, agent: 'codex', mode: 'ask' })
    expect(existsSync(path.join(repo, '.whydone'))).toBe(false)
    expect(existsSync(path.join(repo, 'AGENTS.md'))).toBe(false)
  })
})

describe('hide / publish with an AGENTS.md block', () => {
  let repo: string

  beforeEach(async () => {
    repo = await mkdtemp(path.join(tmpdir(), 'whydone-agentsmd-hp-test-'))
    git(repo, 'init', '-q')
  })

  afterEach(async () => {
    await rm(repo, { recursive: true, force: true })
  })

  it('hide excludes an untracked AGENTS.md that carries the block; publish brings it back', async () => {
    await runCmd(initCommand, repo, JOURNAL_ONLY_CODEX)
    await runCmd(hideCommand, repo, {})

    expect(await readExcludedLines(repo)).toContain('/AGENTS.md')
    expect(gitStatus(repo)).toEqual([])

    await runCmd(publishCommand, repo, {})
    expect(await readExcludedLines(repo)).toEqual([])
    const status = gitStatus(repo).join('\n')
    expect(status).toContain('AGENTS.md')
    expect(status).toContain('.whydone')
    // publish refreshed the Codex block and did not invent a CLAUDE.md one
    expect(await hasMarkerBlock(path.join(repo, 'AGENTS.md'))).toBe(true)
    expect(existsSync(path.join(repo, 'CLAUDE.md'))).toBe(false)
  })

  it('hide never touches a user\'s own AGENTS.md without a whydone block', async () => {
    await writeFile(path.join(repo, 'AGENTS.md'), '# Rules\n', 'utf-8')
    await runCmd(initCommand, repo, { ...INIT_DEFAULTS, 'journal-only': true })
    await runCmd(hideCommand, repo, {})

    const lines = await readExcludedLines(repo)
    expect(lines).toContain('/CLAUDE.md')
    expect(lines).not.toContain('/AGENTS.md')
  })

  it('a mixed team keeps both blocks, each in its own wording', async () => {
    await runCmd(initCommand, repo, { ...INIT_DEFAULTS, 'journal-only': true })
    await runCmd(initCommand, repo, JOURNAL_ONLY_CODEX)
    await runCmd(publishCommand, repo, {})

    expect(await readFile(path.join(repo, 'CLAUDE.md'), 'utf-8')).toContain('`/recall`')
    expect(await readFile(path.join(repo, 'AGENTS.md'), 'utf-8')).toContain('whydone `recall` skill')
  })
})

describe('marker-block helpers', () => {
  it('hasMarkerBlock is false for a missing file and for a stray lone marker', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'whydone-hasmarker-'))
    try {
      const file = path.join(dir, 'AGENTS.md')
      expect(await hasMarkerBlock(file)).toBe(false)
      await writeFile(file, `${MARKER_START}\nno end marker\n`, 'utf-8')
      expect(await hasMarkerBlock(file)).toBe(false)
      await patchClaudeMd(file, '.whydone/INDEX.md', 'project', 'codex')
      expect(await hasMarkerBlock(file)).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

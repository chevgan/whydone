/**
 * Codex plugin channel contract tests.
 *
 * Codex reads .codex-plugin/plugin.json, which points at codex/skills/
 * (generated from templates/skills/ by scripts/build-codex-skills.mjs) and
 * codex/hooks.json. The Claude Code plugin keeps reading .claude-plugin/ and
 * templates/skills/ unchanged. These tests pin the wiring, keep the generated
 * skills in step with their source, and keep Claude-only text out of them.
 */

import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
// @ts-expect-error — plain .mjs build script without type declarations
import { convertSkill } from '../scripts/build-codex-skills.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')

const readJson = (p: string) => JSON.parse(readFileSync(path.join(ROOT, p), 'utf-8'))
const readText = (p: string) => readFileSync(path.join(ROOT, p), 'utf-8')

const SKILLS = ['log', 'recall'] as const

describe('Codex manifest (.codex-plugin/plugin.json)', () => {
  const codex = readJson('.codex-plugin/plugin.json')

  it('shares name and version with the Claude manifest and package.json', () => {
    const claude = readJson('.claude-plugin/plugin.json')
    expect(codex.name).toBe(claude.name)
    expect(codex.version).toBe(claude.version)
    expect(codex.version).toBe(readJson('package.json').version)
  })

  it('points at the generated Codex skills and the Codex hook file', () => {
    expect(codex.skills).toBe('./codex/skills/')
    expect(codex.hooks).toBe('./codex/hooks.json')
  })

  it('every interface asset path exists inside the plugin', () => {
    for (const key of ['composerIcon', 'logo']) {
      const rel = codex.interface[key]
      expect(rel.startsWith('./'), key).toBe(true)
      expect(existsSync(path.join(ROOT, rel)), `${key} -> ${rel}`).toBe(true)
    }
  })

  it('listing text stays within the directory limits', () => {
    expect(codex.interface.displayName.length).toBeLessThanOrEqual(30)
    expect(codex.interface.shortDescription.length).toBeLessThanOrEqual(30)
    expect(codex.interface.longDescription.length).toBeLessThanOrEqual(4000)
    expect(codex.interface.defaultPrompt.length).toBeLessThanOrEqual(3)
    for (const prompt of codex.interface.defaultPrompt) expect(prompt.length).toBeLessThanOrEqual(128)
  })
})

describe('Codex repo marketplace (.agents/plugins/marketplace.json)', () => {
  it('lists whydone from the repo root with the required policy fields', () => {
    const market = readJson('.agents/plugins/marketplace.json')
    expect(market.plugins).toHaveLength(1)
    const entry = market.plugins[0]
    expect(entry.name).toBe('whydone')
    expect(entry.source).toEqual({ source: 'local', path: './' })
    expect(entry.policy.installation).toBe('AVAILABLE')
    expect(entry.policy.authentication).toBeDefined()
    expect(entry.category).toBeDefined()
  })
})

describe('Codex Stop hook (codex/hooks.json)', () => {
  it('calls the vendored CLI with --host codex and a 10s timeout', () => {
    const hooks = readJson('codex/hooks.json')
    expect(hooks.hooks.Stop).toHaveLength(1)
    const cmd = hooks.hooks.Stop[0].hooks[0]
    expect(cmd.type).toBe('command')
    expect(cmd.command).toBe('node "${PLUGIN_ROOT}/cli/whydone.mjs" hook stop --host codex')
    expect(cmd.timeout).toBe(10)
  })

  it('the Claude hook file is untouched by the Codex channel', () => {
    const cmd = readJson('hooks/hooks.json').hooks.Stop[0].hooks[0]
    expect(cmd.command).toBe('node "${CLAUDE_PLUGIN_ROOT}/cli/whydone.mjs" hook stop')
  })
})

describe('generated Codex skills (codex/skills/)', () => {
  for (const skill of SKILLS) {
    const source = readText(`templates/skills/${skill}/SKILL.md`)
    const built = readText(`codex/skills/${skill}/SKILL.md`)

    it(`${skill}: committed copy equals a fresh build (run npm run build)`, () => {
      expect(built).toBe(convertSkill(skill, source))
    })

    it(`${skill}: frontmatter keeps only name and description`, () => {
      const front = built.match(/^---\n([\s\S]*?)\n---\n/)![1]
      expect(front.split('\n').map((l) => l.split(':')[0])).toEqual(['name', 'description'])
    })

    it(`${skill}: uses the PLUGIN_ROOT path and no Claude-only text`, () => {
      expect(built).toContain('node "<PLUGIN_ROOT>/cli/whydone.mjs"')
      for (const word of ['CLAUDE_PLUGIN_ROOT', 'Claude', 'AskUserQuestion', '$ARGUMENTS', 'Skill tool']) {
        expect(built, word).not.toContain(word)
      }
    })
  }

  it('the Codex log skill bootstraps the journal with --agent codex (AGENTS.md)', () => {
    const built = readText('codex/skills/log/SKILL.md')
    expect(built).toContain('`<CLI> init --journal-only --agent codex --mode <mode>`')
    expect(built).toContain('`<CLI> init --journal-only --agent codex --local --mode <mode>`')
    expect(built).not.toMatch(/init --journal-only (?!--agent codex)/)
  })

  it('a CRLF checkout of the templates (Windows) converts to the same LF output', () => {
    for (const skill of ['log', 'recall']) {
      const source = readText(`templates/skills/${skill}/SKILL.md`).replace(/\r\n/g, '\n')
      expect(convertSkill(skill, source.replace(/\n/g, '\r\n'))).toBe(convertSkill(skill, source))
    }
  })

  it('a template edit that breaks a conversion rule fails the build', () => {
    const source = readText('templates/skills/log/SKILL.md').replace('(one AskUserQuestion call with both; offer cancel)', '(AskUserQuestion)')
    expect(() => convertSkill('log', source)).toThrow()
  })
})

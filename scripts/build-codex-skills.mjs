/**
 * Builds the Codex copies of the skills from the single source in
 * templates/skills/.
 *
 * templates/skills/ stays the only place a skill is edited. Claude Code reads
 * it as is (.claude-plugin/plugin.json -> "skills": "./templates/skills").
 * Codex reads codex/skills/ (.codex-plugin/plugin.json), which this script
 * writes: the same text with the Claude-only parts swapped for host-neutral
 * ones — the ${CLAUDE_PLUGIN_ROOT} placeholder (Codex does not substitute it
 * inside SKILL.md), Claude tool names, slash-command names, and the
 * Claude-only frontmatter keys.
 *
 * Every replacement must match the exact number of times listed, and the
 * result must not contain any Claude-only marker: a template edit that breaks
 * a rule fails the build instead of shipping a half-converted skill.
 *
 * codex/skills/ is committed (plugin installs fetch the git tree). CI rebuilds
 * it and fails on drift, like cli/whydone.mjs.
 *
 * Usage: node scripts/build-codex-skills.mjs [--check]
 *   --check  compare instead of writing; exit 1 when codex/skills/ is stale.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'templates', 'skills')
const OUT = path.join(ROOT, 'codex', 'skills')
const SKILLS = ['log', 'recall']

/** Frontmatter keys Codex reads. Everything else is Claude-only and dropped. */
const KEEP_FRONTMATTER = ['name', 'description']

const PLACEHOLDER = '${CLAUDE_PLUGIN_ROOT}'

/** Inserted right after the frontmatter of every Codex skill. */
const preamble = (skill) =>
  `<!-- Generated from templates/skills/${skill}/SKILL.md by scripts/build-codex-skills.mjs. Do not edit. -->\n\n` +
  `Host notes (Codex): PLUGIN_ROOT is the folder that holds the \`codex/\` folder this file sits in ` +
  `(this file is \`<PLUGIN_ROOT>/codex/skills/${skill}/SKILL.md\`). Write it as an absolute path in commands. ` +
  `ARGUMENTS is any text the user added when asking for this skill; it is empty when there is none.\n`

/** [from, to, expected count] — applied in order, per skill. */
const RULES = {
  common: [
    [`node "${PLACEHOLDER}/cli/whydone.mjs"`, 'node "<PLUGIN_ROOT>/cli/whydone.mjs"', null],
    ['(not pre-approved, so Claude Code asks the user first)', '(it may need the user\'s approval)', 1],
    ['$ARGUMENTS', 'ARGUMENTS', null],
  ],
  log: [
    [
      `Skip this step when the path still contains a literal unsubstituted \`${PLACEHOLDER}\` placeholder (npm-installed copy of this skill) or the command fails to start.`,
      'Skip this step when `<PLUGIN_ROOT>/cli/whydone.mjs` does not exist or the command fails to start.',
      1,
    ],
    ['(skip on unsubstituted placeholder)', '(skip when that file does not exist)', 1],
    ['(one AskUserQuestion call with both; offer cancel)', '(one message with both questions; offer cancel)', 1],
    // Codex reads AGENTS.md: the bootstrap writes the whydone block there.
    ['`<CLI> init --journal-only ', '`<CLI> init --journal-only --agent codex ', 2],
    [
      'tell the user to run `npx whydone init` first.',
      'tell the user to run `npx whydone init --journal-only --agent codex` first.',
      1,
    ],
    ['recommended: Claude drafts an entry', 'recommended: the agent drafts an entry', 1],
    ['(entries only when you invoke /log)', '(entries only when you ask for one)', 1],
    ["(e.g. /log, 'запиши в журнал')", "(e.g. 'log this session', 'запиши в журнал')", 1],
    ['Read `ROOT/.whydone/config.json` with the Read tool.', 'Read `ROOT/.whydone/config.json`.', 1],
    ['Write the file with the Write tool at', 'Write the file at', 1],
    ['/recall extracts unchecked items', 'the recall skill extracts unchecked items', 1],
  ],
  recall: [
    [
      `Skip chain 1 when its path still contains a literal unsubstituted \`${PLACEHOLDER}\` placeholder (npm-installed copy of this skill).`,
      'Skip chain 1 when `<PLUGIN_ROOT>/cli/whydone.mjs` does not exist.',
      1,
    ],
    ['suggest `/log`', 'suggest the whydone `log` skill', 2],
  ],
}

/** Nothing on this list may survive the conversion. */
const FORBIDDEN = ['CLAUDE', 'Claude', 'AskUserQuestion', '$ARGUMENTS', '/log', '/recall', 'Read tool', 'Write tool', 'Skill tool']

function countOf(text, needle) {
  return text.split(needle).length - 1
}

/** Keeps only the frontmatter keys Codex reads. */
function trimFrontmatter(skill, text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) throw new Error(`${skill}: SKILL.md has no frontmatter`)
  const kept = m[1].split('\n').filter((line) => KEEP_FRONTMATTER.some((k) => line.startsWith(`${k}:`)))
  if (kept.length !== KEEP_FRONTMATTER.length) {
    throw new Error(`${skill}: frontmatter must have one-line ${KEEP_FRONTMATTER.join(' and ')}`)
  }
  return { frontmatter: `---\n${kept.join('\n')}\n---\n`, body: text.slice(m[0].length) }
}

export function convertSkill(skill, source) {
  // Windows checkouts may turn LF into CRLF; the rules and the output are LF.
  let text = source.replace(/\r\n/g, '\n')
  for (const [from, to, expected] of [...RULES.common, ...RULES[skill]]) {
    const n = countOf(text, from)
    if (expected === null ? n === 0 : n !== expected) {
      throw new Error(`${skill}: expected ${expected ?? 'at least 1'} of ${JSON.stringify(from)}, found ${n}`)
    }
    text = text.split(from).join(to)
  }
  const { frontmatter, body } = trimFrontmatter(skill, text)
  const left = FORBIDDEN.filter((word) => frontmatter.includes(word) || body.includes(word))
  if (left.length > 0) {
    throw new Error(`${skill}: Claude-only text left after conversion: ${left.join(', ')} — add a rule`)
  }
  return `${frontmatter}\n${preamble(skill)}${body}`
}

function main() {
  const check = process.argv.includes('--check')
  let stale = false
  for (const skill of SKILLS) {
    const source = readFileSync(path.join(SRC, skill, 'SKILL.md'), 'utf8')
    const out = convertSkill(skill, source)
    const target = path.join(OUT, skill, 'SKILL.md')
    const current = existsSync(target) ? readFileSync(target, 'utf8') : null
    if (check) {
      if (current !== out) {
        console.error(`stale: codex/skills/${skill}/SKILL.md — run npm run build`)
        stale = true
      }
      continue
    }
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, out)
  }
  if (stale) process.exit(1)
  console.log(check ? 'codex/skills is up to date' : 'built templates/skills -> codex/skills')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()

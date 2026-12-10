/* eslint-disable no-control-regex -- ANSI SGR sequences are raw PTY input. */
/** Share chunk carry and dedupe across main’s local/SSH fact scan and renderer remote-runtime/kill-switch byte scans. */

import { type RepoSlug, parseGitHubIssueOrPRLink } from '../../github/repositories/links'

const GITHUB_PR_PATH_MARKER = '/pull/'
const TERMINAL_SGR_PATTERN = /\x1b\[[0-?]*[ -/]*m/g
const TERMINAL_OSC8_PREFIX = '\x1b]8;'
// Why: OSC 8 hyperlinks have no screen width; unwrap their target URI from adjacent text.
const TERMINAL_OSC8_PATTERN = /\x1b\]8;[^;\x07\x1b\r\n]*;([^\x07\x1b\r\n]*)(?:\x07|\x1b\\)/g
const TERMINAL_CURSOR_CONTROL_PATTERN = /[\x08\x0b\x0c]/g
const TERMINAL_CONTROL_GUARD = '\ufffd'
const HTTP_SCHEME_PREFIXES = ['https://', 'http://'] as const
const TRAILING_TERMINAL_PUNCTUATION = new Set('),.;:!?*`]}')
const MAX_CARRY_LENGTH = 512
const MAX_TERMINAL_GITHUB_PR_URL_LENGTH = 2048

export type TerminalGitHubPRLink = {
  url: string
  slug: RepoSlug
  number: number
}

function trimTerminalUrl(candidate: string): string {
  // Why: a backwards scan stays linear; an unanchored `[...]+$` regex backtracks on long punctuation runs.
  let end = candidate.length
  while (end > 0 && TRAILING_TERMINAL_PUNCTUATION.has(candidate.charAt(end - 1))) {
    end -= 1
  }
  return candidate.slice(0, end)
}

function parseTerminalGitHubPRUrl(candidate: string): TerminalGitHubPRLink | null {
  if (candidate.includes('\x1b') || candidate.includes(TERMINAL_CONTROL_GUARD)) {
    return null
  }
  const url = trimTerminalUrl(candidate)
  const parsed = parseGitHubIssueOrPRLink(url)
  if (!parsed || parsed.type !== 'pr') {
    return null
  }
  return { url, slug: parsed.slug, number: parsed.number }
}

function endsWithHttpSchemePrefixFragment(value: string): string {
  for (const prefix of HTTP_SCHEME_PREFIXES) {
    for (let length = Math.min(prefix.length - 1, value.length); length > 0; length--) {
      if (value.endsWith(prefix.slice(0, length))) {
        return value.slice(value.length - length)
      }
    }
  }
  return ''
}

function lastIndexOfHttpScheme(value: string, fromIndex?: number): number {
  let lastIndex = -1
  for (const prefix of HTTP_SCHEME_PREFIXES) {
    const candidate =
      fromIndex === undefined ? value.lastIndexOf(prefix) : value.lastIndexOf(prefix, fromIndex)
    if (candidate > lastIndex) {
      lastIndex = candidate
    }
  }
  return lastIndex
}

function findEnclosingOsc8Start(value: string, schemeIndex: number): number {
  if (schemeIndex === 0 || value.charAt(schemeIndex - 1) !== ';') {
    return -1
  }
  const oscStart = value.lastIndexOf(TERMINAL_OSC8_PREFIX, schemeIndex - 1)
  if (oscStart === -1) {
    return -1
  }
  for (let index = oscStart + TERMINAL_OSC8_PREFIX.length; index < schemeIndex - 1; index += 1) {
    const char = value.charAt(index)
    if (char === ';' || char === '\x07' || char === '\x1b' || char === '\r' || char === '\n') {
      return -1
    }
  }
  return oscStart
}

function getPotentialGitHubPRCarry(value: string): string {
  // Only the capped suffix can survive; avoid a full-chunk scan on every PTY write.
  const windowStart = value.length > MAX_CARRY_LENGTH ? value.length - MAX_CARRY_LENGTH : 0
  const tailWindow = windowStart === 0 ? value : value.slice(windowStart)
  const schemeIndexInWindow = lastIndexOfHttpScheme(tailWindow)
  if (schemeIndexInWindow !== -1) {
    const schemeIndex = windowStart + schemeIndexInWindow
    if (hasTerminalUrlWhitespace(value, schemeIndex, value.length)) {
      return ''
    }
    const oscStart = findEnclosingOsc8Start(tailWindow, schemeIndexInWindow)
    return value.slice(oscStart === -1 ? schemeIndex : windowStart + oscStart)
  }

  const fragment = endsWithHttpSchemePrefixFragment(tailWindow)
  if (fragment === '') {
    return ''
  }
  const oscStart = findEnclosingOsc8Start(tailWindow, tailWindow.length - fragment.length)
  const carryFragment = oscStart === -1 ? fragment : tailWindow.slice(oscStart)
  if (windowStart === 0) {
    return carryFragment
  }
  // An earlier scheme already exceeded the cap; do not resurrect that abandoned URL from a suffix fragment.
  return lastIndexOfHttpScheme(value, windowStart - 1) === -1 ? carryFragment : ''
}

function hasTerminalUrlWhitespace(value: string, start: number, end: number): boolean {
  for (let index = start; index < end; index += 1) {
    if (/\s/.test(value.charAt(index))) {
      return true
    }
  }
  return false
}

type TerminalUrlCandidate = {
  rawUrl: string
  endIndex: number
}

function isTerminalUrlTerminator(char: string): boolean {
  return char === '"' || char === "'" || char === '<' || char === '>' || /\s/.test(char)
}

function findTerminalUrlCandidateEnd(value: string, start: number): number {
  const scanEnd = Math.min(value.length, start + MAX_TERMINAL_GITHUB_PR_URL_LENGTH + 1)
  for (let index = start; index < scanEnd; index += 1) {
    if (isTerminalUrlTerminator(value.charAt(index))) {
      return index
    }
  }
  return scanEnd
}

function* iterateTerminalUrlCandidates(value: string): Generator<TerminalUrlCandidate> {
  const nextSchemeIndexes = HTTP_SCHEME_PREFIXES.map((prefix) => value.indexOf(prefix))
  let searchStart = 0

  while (searchStart < value.length) {
    let candidateStart = -1
    for (const index of nextSchemeIndexes) {
      if (index !== -1 && (candidateStart === -1 || index < candidateStart)) {
        candidateStart = index
      }
    }
    if (candidateStart === -1) {
      return
    }

    const candidateEnd = findTerminalUrlCandidateEnd(value, candidateStart)
    const rawUrl = value.slice(candidateStart, candidateEnd)
    searchStart = Math.max(candidateEnd, candidateStart + 1)
    for (let index = 0; index < HTTP_SCHEME_PREFIXES.length; index++) {
      if (nextSchemeIndexes[index] !== -1 && nextSchemeIndexes[index]! < searchStart) {
        nextSchemeIndexes[index] = value.indexOf(HTTP_SCHEME_PREFIXES[index]!, searchStart)
      }
    }
    if (
      rawUrl.length > MAX_TERMINAL_GITHUB_PR_URL_LENGTH ||
      !rawUrl.includes(GITHUB_PR_PATH_MARKER)
    ) {
      continue
    }

    yield { rawUrl, endIndex: candidateEnd }
  }
}

export function createTerminalGitHubPRLinkDetector(): (data: string) => TerminalGitHubPRLink[] {
  let carry = ''
  const seenUrls = new Set<string>()

  return (data: string): TerminalGitHubPRLink[] => {
    const rawCombined = carry ? carry + data : data

    // Skip multi-pass normalization when the chunk cannot contain a PR URL.
    if (!rawCombined.includes(GITHUB_PR_PATH_MARKER)) {
      carry = getPotentialGitHubPRCarry(rawCombined)
      return []
    }
    // Why: SGR styling and OSC 8 hyperlinks have no screen width, so normalizing them is safe.
    // Cursor controls get a guard; other escape sequences remain URL-invalid.
    const combined = rawCombined
      .replace(TERMINAL_OSC8_PATTERN, (_, uri: string) => (uri ? ` ${uri} ` : ' '))
      .replace(TERMINAL_SGR_PATTERN, '')
      .replace(TERMINAL_CURSOR_CONTROL_PATTERN, TERMINAL_CONTROL_GUARD)

    const links: TerminalGitHubPRLink[] = []
    // Scan candidates directly so huge pasted lines containing /pull/ do not trigger a whole-chunk global regex.
    for (const { rawUrl, endIndex } of iterateTerminalUrlCandidates(combined)) {
      // Wait for a boundary: more PR-number digits may arrive in the next chunk.
      if (endIndex === combined.length) {
        continue
      }

      const parsed = parseTerminalGitHubPRUrl(rawUrl)
      if (!parsed || seenUrls.has(parsed.url)) {
        continue
      }
      seenUrls.add(parsed.url)
      links.push(parsed)
    }

    carry = getPotentialGitHubPRCarry(rawCombined)
    return links
  }
}

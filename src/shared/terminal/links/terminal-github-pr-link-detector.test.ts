import { expect, it } from 'vitest'
import { createTerminalGitHubPRLinkDetector } from './terminal-github-pr-link-detector'

it.each([
  'Opened https://github.com/o/r/pull/5: ready for review\n',
  'Opened https://github.com/o/r/pull/5!\n',
  'Opened https://github.com/o/r/pull/5?\n',
  'Opened `https://github.com/o/r/pull/5` for review\n',
  'Opened **https://github.com/o/r/pull/5** for review\n',
  'Opened \x1b]8;;https://github.com/o/r/pull/5\x1b\\https://github.com/o/r/pull/5\x1b]8;;\x1b\\\n',
  'Opened \x1b]8;;https://github.com/o/r/pull/5\x07PR #5\x1b]8;;\x07\n',
  'Opened \x1b]8;id=pr5;https://github.com/o/r/pull/5\x1b\\\x1b[34m#5\x1b[0m\x1b]8;;\x1b\\\n'
])('finds the pull request in %j', (output) => {
  const detect = createTerminalGitHubPRLinkDetector()

  expect(detect(output).map((link) => link.url)).toEqual(['https://github.com/o/r/pull/5'])
})

it('detects OSC 8 pull request links split across chunks', () => {
  const splitNumber = createTerminalGitHubPRLinkDetector()
  expect(splitNumber('Opened \x1b]8;;https://github.com/o/r/pull/4')).toEqual([])
  expect(splitNumber('2\x1b\\PR #42\x1b]8;;\x1b\\\n').map((link) => link.url)).toEqual([
    'https://github.com/o/r/pull/42'
  ])

  const splitScheme = createTerminalGitHubPRLinkDetector()
  expect(splitScheme('Opened \x1b]8;;htt')).toEqual([])
  expect(splitScheme('ps://github.com/o/r/pull/42\x07PR #42\x1b]8;;\x07\n').map((l) => l.url)).toEqual([
    'https://github.com/o/r/pull/42'
  ])
})

it('still rejects pull request URLs interrupted by cursor escape sequences', () => {
  const detect = createTerminalGitHubPRLinkDetector()

  expect(detect('https://github.com/o/r/pull/1\x1b[1D2\n')).toEqual([])
})

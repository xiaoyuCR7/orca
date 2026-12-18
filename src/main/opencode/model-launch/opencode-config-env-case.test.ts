import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveXdgAppConfigDirectory } from '../../../shared/agent-launch/environment/xdg-app-config-directory'
import { openCodeSourceConfigDirectory } from '../opencode-instructions-config-dir'
import { openCodeModelConfigFiles, openCodeUserConfigFiles } from './opencode-model-config-files'

describe('XDG and OpenCode config directory env case-insensitivity on Windows', () => {
  it('reads xdg_config_home and UserProfile case-insensitively on Windows', () => {
    expect(
      resolveXdgAppConfigDirectory({ xdg_config_home: '/custom/xdg' }, '/fallback', 'opencode', 'win32')
    ).toBe(join('/custom/xdg', 'opencode'))

    expect(
      resolveXdgAppConfigDirectory({ UserProfile: '/users/win' }, '/fallback', 'opencode', 'win32')
    ).toBe(join('/users/win', '.config', 'opencode'))

    expect(
      resolveXdgAppConfigDirectory({ xdg_config_home: '/custom/xdg' }, '/fallback', 'opencode', 'linux')
    ).toBe(join('/fallback', '.config', 'opencode'))
  })

  it('resolves openCodeSourceConfigDirectory from case-varied Windows env vars', () => {
    expect(openCodeSourceConfigDirectory({ opencode_config_dir: '/custom/oc' }, 'win32')).toBe(
      '/custom/oc'
    )
    expect(openCodeSourceConfigDirectory({ xdg_config_home: '/custom/xdg' }, 'win32')).toBe(
      join('/custom/xdg', 'opencode')
    )
    expect(
      openCodeSourceConfigDirectory(
        { opencode_config_dir: '/custom/oc', HOME: '/posix/home' },
        'linux'
      )
    ).toBe(join('/posix/home', '.config', 'opencode'))
  })

  it('includes case-varied OpenCode and Kilo config env overrides in modelConfigFiles on Windows', () => {
    const workspace = '/work/repo'
    const home = '/users/home'

    const openCodeWin = openCodeModelConfigFiles({
      env: {
        xdg_config_home: '/win/xdg',
        opencode_config_dir: '/win/oc-dir',
        opencode_config: '/win/custom.json'
      },
      homePath: home,
      directory: workspace,
      platform: 'win32'
    })
    expect(openCodeWin).toContain(join('/win/xdg', 'opencode', 'opencode.json'))
    expect(openCodeWin).toContain(join('/win/oc-dir', 'opencode.json'))
    expect(openCodeWin).toContain(join('/win/custom.json'))

    const openCodePosix = openCodeModelConfigFiles({
      env: {
        xdg_config_home: '/win/xdg',
        opencode_config_dir: '/win/oc-dir',
        opencode_config: '/win/custom.json'
      },
      homePath: home,
      directory: workspace,
      platform: 'linux'
    })
    expect(openCodePosix).not.toContain(join('/win/xdg', 'opencode', 'opencode.json'))
    expect(openCodePosix).not.toContain(join('/win/oc-dir', 'opencode.json'))
    expect(openCodePosix).not.toContain(join('/win/custom.json'))

    const kiloWin = openCodeUserConfigFiles(
      {
        env: {
          xdg_config_home: '/win/xdg',
          kilo_config_dir: '/win/kilo-dir',
          kilo_config: '/win/kilo.json'
        },
        homePath: home,
        directory: workspace,
        platform: 'win32'
      },
      { app: 'kilo', names: ['kilo.json', 'kilo.jsonc'], homeFolders: ['.kilo'] }
    )
    expect(kiloWin).toContain(join('/win/xdg', 'kilo', 'kilo.json'))
    expect(kiloWin).toContain(join('/win/kilo-dir', 'kilo.json'))
    expect(kiloWin).toContain(join('/win/kilo.json'))
  })
})

import { join } from 'node:path'
import { readEnvironmentVariable } from '../../shell/launch/environment-overlay'

/** CLIs that follow the XDG base-directory spec keep their config in `$XDG_CONFIG_HOME/<app>`,
 *  falling back to `~/.config/<app>` on every supported host. */
export function resolveXdgAppConfigDirectory(
  environment: NodeJS.ProcessEnv | Record<string, string>,
  homeDirectory: string,
  app: string,
  platform: NodeJS.Platform = process.platform
): string {
  const executionHome =
    platform === 'win32'
      ? readEnvironmentVariable(environment, 'USERPROFILE', platform)
      : readEnvironmentVariable(environment, 'HOME', platform)
  return join(
    readEnvironmentVariable(environment, 'XDG_CONFIG_HOME', platform)?.trim() ||
      join(executionHome || homeDirectory, '.config'),
    app
  )
}

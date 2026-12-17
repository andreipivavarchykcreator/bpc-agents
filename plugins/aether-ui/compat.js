// Older saved presets reference this module by its pre-split name.
export const name = 'agents3-atlassian-compat'
export const inject = ['agents3Atlassian', 'tools', 'fs', 'workingDirectory', 'credentials', 'approval']
export function apply(ctx, config) {
  ctx.get('agents3Atlassian').apply(ctx, config)
}

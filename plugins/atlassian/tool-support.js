import { isAbsolute, relative, resolve, sep } from 'node:path'

export const string = { type: 'string' }
export const integer = { type: 'integer' }
export const boolean = { type: 'boolean' }
export const object = { type: 'object', additionalProperties: true }

export function registerTool(ctx, name, description, properties, required, execute, timeoutMs = 120000) {
  ctx.tools.register({
    name, description, timeoutMs,
    parameters: { type: 'object', properties, required, additionalProperties: false },
    output: {
      schema: object,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      if (!exec.agent) throw new Error('This tool needs an active chat.')
      exec.signal.throwIfAborted()
      return await execute(args, exec)
    },
  })
}

export function within(root, path) {
  const child = relative(root, path)
  return child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child)
}

export async function readWorkspaceFile(ctx, exec, cwd, path, maxBytes) {
  const target = await ctx.fs.resolve(path, { cwd, signal: exec.signal })
  if (!within(cwd, ctx.fs.processPath(target))) throw new Error('The file must be inside the selected workspace.')
  if ((await ctx.fs.stat(target, exec.signal))?.type !== 'file') throw new Error('The requested file is missing.')
  return ctx.fs.readBytes(target, exec.signal, maxBytes)
}

export async function saveWorkspaceFile(ctx, exec, cwd, path, data) {
  if (typeof path !== 'string' || !path.trim() || isAbsolute(path) || !within(cwd, resolve(cwd, path))) {
    throw new Error('Choose a relative output path inside the selected workspace.')
  }
  const target = await ctx.fs.resolve(path, { cwd, signal: exec.signal })
  const absolute = ctx.fs.processPath(target)
  if (!within(cwd, absolute)) throw new Error('The output must be inside the selected workspace.')
  const policy = ctx.get('sandboxPolicy')?.resolve({ session: exec.agent.session })
  const intent = { kind: 'createIfAbsent' }
  if (typeof data === 'string') await ctx.fs.writeText(target, data, intent, exec.signal, policy)
  else await ctx.fs.writeBytes(target, data, intent, exec.signal, policy)
  return absolute
}

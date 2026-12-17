import { open, readdir, realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const sourceExtension = /\.(?:[cm]?[jt]s|[jt]sx)$/i
const declarationExtension = /\.d\.[cm]?ts$/i
const previewBytes = 128 * 1024

function inside(root, path) {
  const child = relative(root, path)
  return child !== '' && !isAbsolute(child) && child !== '..' && !child.startsWith('..' + sep)
}

function isSource(file) {
  return sourceExtension.test(file) && !declarationExtension.test(file)
}

async function listSources(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  const sources = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const file = prefix + entry.name
    if (entry.isDirectory()) sources.push(...await listSources(resolve(directory, entry.name), file + '/'))
    else if (entry.isFile() && isSource(entry.name)) sources.push(file)
  }
  return sources
}

async function resolveEntrypoint(ctx, module, base) {
  const loader = ctx.get('loader')?.internal
  if (!loader) return undefined
  try {
    const entry = loader.version === 'v2'
      ? loader.resolveSync(base, { specifier: module, attributes: {} })
      : loader.resolveSync(module, base, {})
    return await realpath(fileURLToPath(entry.url))
  } catch {
    return undefined
  }
}

async function installedSources(ctx, plugin, module, base) {
  const root = await realpath(plugin.dir)
  const directory = await realpath(resolve(root, 'src')).catch(() => undefined)
  const sources = directory && inside(root, directory) ? await listSources(directory, 'src/') : []
  if (sources.length) {
    sources.sort()
    const index = sources.findIndex(file => /^src\/index\./.test(file))
    if (index > 0) sources.unshift(...sources.splice(index, 1))
    return { root, files: sources, compiled: false }
  }
  const entry = await resolveEntrypoint(ctx, module, base)
  if (entry && inside(root, entry) && isSource(entry)) {
    return { root, files: [relative(root, entry).split(sep).join('/')], compiled: true }
  }
  return { root, files: [], compiled: false }
}

function pluginSchema(ctx, packages, plugin, module) {
  // Read the schema of the already mounted package without starting disabled plugins.
  for (const runtime of ctx.registry.values()) {
    if (!runtime.Config?.dict) continue
    for (const fiber of runtime.fibers) {
      const entry = fiber.entry
      if (entry?.options.name !== module || fiber.parent.fiber?.entry === entry) continue
      const base = entry.parent.tree.ctx.baseUrl
      if (!base || packages.packageOf(module, base)?.dir !== plugin.dir) continue
      return Object.entries(runtime.Config.dict).flatMap(([name, schema]) => {
        const meta = schema.meta ?? {}
        if (meta.hidden || meta.volatile) return []
        const description = typeof meta.description === 'string' ? meta.description : meta.description?.ru ?? meta.description?.en
        return [{ name, type: schema.type, required: meta.required === true, default: meta.default, description }]
      })
    }
  }
  return []
}

export async function readPresetPlugin(ctx, base, module, file) {
  const packages = ctx.get('pluginPackages')
  const plugin = base && packages?.packageOf(module, base)
  if (!plugin) return undefined
  const { root, files, compiled } = await installedSources(ctx, plugin, module, base)
  if (file === null) {
    const meta = packages.metaOf(module, base)
    const description = typeof meta?.description === 'string' ? meta.description : meta?.description?.ru ?? meta?.description?.en
    return { files, compiled, description: description ?? plugin.manifest.description,
      fields: pluginSchema(ctx, packages, plugin, module) }
  }
  if (!files.includes(file)) return undefined
  const path = await realpath(resolve(root, file))
  if (!inside(root, path)) return undefined
  await using handle = await open(path, 'r')
  if (!(await handle.stat()).isFile()) return undefined
  const buffer = Buffer.alloc(previewBytes + 1)
  const { bytesRead } = await handle.read(buffer)
  return { source: buffer.toString('utf8', 0, Math.min(bytesRead, previewBytes)), truncated: bytesRead > previewBytes }
}

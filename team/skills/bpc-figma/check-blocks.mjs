// Compare exported Figma blocks against explicit links in a set of local drafts.
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

function blockKey(link) {
  try {
    const url = new URL(link.replaceAll('&amp;', '&'))
    if (url.protocol !== 'https:' || !/^(?:www\.)?figma\.com$/i.test(url.hostname)) return
    const file = url.pathname.match(/^\/(?:design|file|proto)\/([^/]+)/)?.[1]
    const node = url.searchParams.get('node-id')?.replace(/^(\d+)-(\d+)$/, '$1:$2')
    if (file && node) return file + '/' + node
  } catch {}
}

export function compare(manifest, report, drafts) {
  if (!Array.isArray(manifest.nodes)) throw new Error('Expected nodes[] from BPC Figma Exporter')
  const links = new Map()
  for (const [file, text] of drafts) {
    for (const [url] of text.matchAll(/https:\/\/(?:www\.)?figma\.com\/[^\s<>"'|)\]}]+/gi)) {
      const key = blockKey(url)
      if (!key) continue
      if (!links.has(key)) links.set(key, new Set())
      links.get(key).add(file)
    }
  }
  const blocks = new Map()
  const invalid = []
  for (const node of manifest.nodes) {
    if (node.kind !== 'block' && !/^(section|group|секция|группа)$/i.test(node.type)) continue
    const key = blockKey(node.url)
    if (!key || !key.endsWith('/' + node.id) || blocks.has(key)) {
      invalid.push({ id:node.id, name:node.name })
      continue
    }
    const references = [...(links.get(key) ?? [])]
    blocks.set(key, { name:node.name, path:node.breadcrumb, url:node.url, references })
  }
  const items = [...blocks.values()]
  const missing = items.filter(item => !item.references.length)
  return {
    scannedAt:manifest.scannedAt, scope:manifest.scope, imagePageId:report?.imagePageId ?? null,
    missingImages:report?.missingImages?.length ?? null,
    exportIssues:[...new Set([...(manifest.issues ?? []), ...(report?.issues ?? [])])],
    uniqueBlocks:items.length, directlyLinked:items.length - missing.length, missingLinks:missing.length,
    invalidOrDuplicate:invalid, missing, linked:items.filter(item => item.references.length)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [file,...drafts] = process.argv.slice(2)
  if (!file) throw new Error('Usage: node check-blocks.mjs <manifest.json> [draft.txt ...]')
  const read = path => readFileSync(path,'utf8').replace(/^\uFEFF/, '')
  const report = join(dirname(file),'export-report.json')
  const result = compare(JSON.parse(read(file)), existsSync(report) ? JSON.parse(read(report)) : null,
    drafts.map(path => [path,read(path)]))
  console.log(JSON.stringify(result,null,2))
}

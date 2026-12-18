// Restrict the helper independently of the DSH preset and the connection file.
const positiveId = /^[1-9]\d{0,29}$/
const issueKey = /^DEMO-[1-9]\d{0,17}$/
const onlyKeys = (data, names) => data && typeof data === 'object' && !Array.isArray(data)
  && Object.keys(data).every(key => names.includes(key))

function safeAttachment(path) {
  const match = /^\/download\/attachments\/[1-9]\d{0,29}\/([^/]+)$/.exec(path)
  if (!match) return false
  try {
    const name = decodeURIComponent(match[1])
    return name !== '.' && name !== '..' && !/[/\\\x00-\x1f]|%[0-9a-f]{2}/i.test(name)
  } catch { return false }
}

export function inScope({ spec, method, url, body }) {
  const path = url.pathname
  if (method === 'GET') {
    if (body !== null) return false
    if (spec.kind === 'jira') {
      return path === '/rest/api/2/search' ||
        /^\/rest\/api\/2\/issue\/DEMO-[1-9]\d{0,17}(\/(comment|transitions))?$/.test(path)
    }
    return path === '/rest/api/content/search' ||
      /^\/rest\/api\/content\/[1-9]\d{0,29}(\/child\/attachment)?$/.test(path) ||
      safeAttachment(path)
  }
  if (url.search || !body) return false
  let data
  try { data = JSON.parse(body) } catch { return false }
  if (!data || typeof data !== 'object') return false
  if (spec.kind === 'jira') {
    if (method === 'POST' && path === '/rest/api/2/issue') {
      const fields = data.fields
      return onlyKeys(data, ['fields']) && onlyKeys(fields?.project, ['key']) &&
        fields.project.key === spec.resource && (!fields.parent ||
          (onlyKeys(fields.parent, ['key']) && issueKey.test(fields.parent.key)))
    }
    if (method === 'PUT' && /^\/rest\/api\/2\/issue\/DEMO-[1-9]\d*$/.test(path))
      return onlyKeys(data, ['fields']) && !!data.fields && !('project' in Object(data.fields)) && !('parent' in Object(data.fields))
    if (method === 'POST' && /^\/rest\/api\/2\/issue\/DEMO-[1-9]\d*\/transitions$/.test(path))
      return onlyKeys(data, ['transition']) && onlyKeys(data.transition, ['id']) && positiveId.test(data.transition.id)
    return method === 'POST' && path === '/rest/api/2/issueLink' &&
      onlyKeys(data, ['type', 'inwardIssue', 'outwardIssue']) &&
      [data.inwardIssue, data.outwardIssue].every(row => onlyKeys(row, ['key']) && issueKey.test(row.key))
  }
  if (data.type !== 'page') return false
  if (method === 'POST' && path === '/rest/api/content')
    return onlyKeys(data, ['type', 'title', 'body', 'space', 'ancestors']) &&
      onlyKeys(data.space, ['key']) && data.space.key === spec.resource &&
      (data.ancestors === undefined || (Array.isArray(data.ancestors) && data.ancestors.length === 1 &&
        onlyKeys(data.ancestors[0], ['id']) && positiveId.test(data.ancestors[0].id)))
  return method === 'PUT' && positiveId.test(data.id) && path === '/rest/api/content/' + data.id &&
    onlyKeys(data, ['id', 'type', 'title', 'body', 'version'])
}

export function pageToVerify({ spec, method, url, body }) {
  if (spec.kind !== 'confluence') return
  const download = /^\/download\/attachments\/([1-9]\d{0,29})\/[^/]+$/.exec(url.pathname)
  if (method === 'GET' && download) return download[1]
  if (method === 'POST') return JSON.parse(body).ancestors?.[0]?.id
  if (method === 'PUT' || url.pathname.endsWith('/child/attachment')) return url.pathname.split('/')[4]
}

export function responseInScope({ spec, method, url }, text) {
  if (method !== 'GET' || !text) return true
  const path = url.pathname
  if (path.endsWith('/search')) {
    const data = JSON.parse(text)
    if (spec.kind === 'jira') return Array.isArray(data.issues) && data.issues.every(row => issueKey.test(row.key))
    return Array.isArray(data.results) && data.results.every(row => row.space?.key === spec.resource)
  }
  if (spec.kind === 'confluence' && !path.endsWith('/child/attachment')) {
    const page = JSON.parse(text)
    return page.type === 'page' && String(page.id) === path.split('/').at(-1) && page.space?.key === spec.resource
  }
  if (spec.kind === 'jira' && /\/DEMO-\d+$/.test(path))
    return JSON.parse(text).key === path.split('/').at(-1)
  return true
}

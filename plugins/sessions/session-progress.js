// Сводка последнего сохранённого прогресса сессии: где остановились, что
// успело выполниться, какие файлы затронуты и какие вызовы не подтверждены.
// Используются только события журнала - ничего не перезапускается.

const writeTools = new Set(['write', 'write_file', 'edit', 'edit_file', 'apply_patch', 'str_replace'])

function textOf(content) {
  return (Array.isArray(content) ? content : [])
    .filter(part => part?.type === 'text' && typeof part.text === 'string')
    .map(part => part.text)
    .join('\n')
}

/**
 * @param {Array<{type?: string, data?: any}>} events - события журнала сессии.
 * @param {{live?: boolean}} [options] - live: сессия ещё держится процессом DSH.
 *   Незакрытый ход у живой сессии - это идущая работа, а не прерывание.
 * @returns {{interrupted: boolean, turn: number|null, steps: number, toolCalls: number,
 *   failed: number, pending: number, unknown: Array<{name: string, object: string|null}>,
 *   files: string[], lastUser: string|null}}
 */
export function summarizeProgress(events, options = {}) {
  const live = options.live === true
  let openTurn = null
  let lastTurn = null
  let lastReason = null
  let steps = 0
  let lastUser = null
  const calls = new Map()
  const files = []
  const unknown = []
  for (const event of events) {
    const data = event?.data ?? {}
    if (event?.type === 'turn/start') {
      openTurn = Number.isSafeInteger(data.turn) ? data.turn : null
      lastTurn = openTurn
      steps = 0
      continue
    }
    if (event?.type === 'turn/end') {
      lastReason = data.reason?.kind ?? null
      openTurn = null
      continue
    }
    if (event?.type === 'step/end' && openTurn !== null) {
      steps++
      continue
    }
    if (event?.type === 'user/message') {
      const text = textOf(data.content)
      if (text && !text.startsWith('<system-reminder>')) lastUser = text.slice(0, 500)
      continue
    }
    if (event?.type === 'tool/call') {
      calls.set(data.callId, { name: data.name, arguments: data.arguments, failed: undefined })
      if (writeTools.has(data.name)) {
        try {
          const parsed = JSON.parse(data.arguments ?? '{}')
          const path = parsed.file_path ?? parsed.path
          if (typeof path === 'string' && path) files.push(path)
        } catch { /* аргументы не JSON - файл не учитываем */ }
      }
      continue
    }
    if (event?.type === 'tool/result') {
      const call = calls.get(data.toolCallId ?? data.message?.toolCallId)
      if (call === undefined) continue
      call.failed = data.message?.isError === true
      const output = textOf(data.message?.content)
      if (/"state"\s*:\s*"(unverified|unknown)"/.test(output)) {
        let object = null
        try { object = JSON.parse(output).object ?? null } catch { /* текст без JSON */ }
        unknown.push({ name: call.name, object: typeof object === 'string' ? object : null })
      }
    }
  }
  const list = [...calls.values()]
  return {
    // Ход без turn/end - прерывание только когда процесс сессию уже не держит.
    // Пока сессия жива, такой ход - текущая работа, и баннер восстановления врёт.
    interrupted: openTurn !== null ? !live : lastReason === 'interrupted',
    turn: openTurn ?? lastTurn,
    steps,
    toolCalls: list.length,
    failed: list.filter(call => call.failed === true).length,
    pending: list.filter(call => call.failed === undefined).length,
    unknown,
    files: files.slice(-6),
    lastUser,
  }
}

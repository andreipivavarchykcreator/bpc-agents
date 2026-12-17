// Готовность операций пресета в выбранной папке: подключения внешней
// системы и модель по умолчанию. Значения секретов не читаются - только
// факт наличия.

/**
 * @param {{connections?: {total: number, missing: number, status?: string,
 *   protectedMissing?: string[], instruction?: string, error?: string}, model?: {provider: string, model: string}|null}} input
 * @returns {Array<{id: string, ok: boolean, label: string}>}
 */
export function readinessRows(input = {}) {
  const rows = []
  const connections = input.connections
  rows.push({
    id: 'connections',
    ok: connections !== undefined && connections.total > 0 && connections.missing === 0,
    label: connections?.error
      ? 'Подключения внешней системы: ' + connections.error
      : connections === undefined ? 'Подключения внешней системы: папка не выбрана'
        : connections.status === 'outside-workspace' ? 'Подключения внешней системы: нет доступных подключений BPC'
          : connections.total === 0 ? 'Подключения внешней системы: не настроены в пресете BPC'
          : connections.missing > 0
            ? 'Подключения внешней системы: не хватает секретов у ' + connections.missing + ' из ' + connections.total
              + (connections.protectedMissing?.length
                ? '. Для ' + connections.protectedMissing.join(', ') + '. ' + (connections.instruction ?? '')
                : '')
            : 'Подключения внешней системы: готовы (' + connections.total + ')',
  })
  rows.push({
    id: 'model',
    ok: input.model !== null && input.model !== undefined,
    label: input.model
      ? 'Модель по умолчанию: ' + input.model.provider + ' / ' + input.model.model
      : 'Модель по умолчанию: не задана - выберите в Models',
  })
  return rows
}

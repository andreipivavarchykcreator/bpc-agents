// Кнопка выключения Harness в общей панели приложения.
// Бьёт в endpoint расширения /api/agents3/shutdown: lifecycle.js планирует
// остановку процесса после подтверждения (registerShutdown).
// После подтверждения показывает полноэкранную плашку: сервер гасится,
// вкладку можно закрыть.
export const name = 'agents3-shutdown-ui'
export function apply() {}

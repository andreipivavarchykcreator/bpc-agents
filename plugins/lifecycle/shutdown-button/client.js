// Global lifecycle controls: one pair of buttons in the application shell -
// the top bar of every page and the settings header - so "выключить" and
// "перезапустить" are always in the same place.
//
// Shutdown calls the extension endpoint that schedules the stock graceful exit.
// Restart posts to the extension endpoint, which starts a detached waiter and
// then exits gracefully; the waiter runs Start-Agents.ps1 only after this
// process is gone. The page itself keeps running and reconnects to the new
// process on the same port; a new boot id proves the server really restarted.
window.__ModuleLoader__.load({
  id: 'agents3-shutdown-ui',
  factory: require => {
    const { createElement: h, Fragment, useEffect, useState, useSyncExternalStore } = require('react')

    const styleText = `
.agents3-lifecycle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  pointer-events: auto;
}
.agents3-lifecycle-main {
  position: absolute;
  inset-block-start: calc((var(--agents3-menu-height, 56px) - 28px) / 2);
  inset-inline-end: clamp(8px, 2vw, 24px);
  z-index: 2;
}
.agents3-lifecycle-settings {
  margin-inline-end: 6px;
}
.agents3-lifecycle-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 55%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 14%, transparent);
  color: var(--dsw-alias-state-error-primary);
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.agents3-lifecycle-button.agents3-lifecycle-restart {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent);
  color: var(--dsw-alias-state-warn-primary);
}
.agents3-lifecycle-button:hover {
  background: var(--dsw-alias-state-error-primary);
  border-color: var(--dsw-alias-state-error-primary);
  color: var(--dsw-alias-label-on-color);
}
.agents3-lifecycle-button.agents3-lifecycle-restart:hover {
  background: var(--dsw-alias-state-warn-primary);
  border-color: var(--dsw-alias-state-warn-primary);
  color: var(--dsw-alias-label-on-color);
}
.agents3-lifecycle-button:disabled {
  opacity: 0.5;
  cursor: default;
}
.agents3-lifecycle-icon {
  position: relative;
  width: 12px;
  height: 12px;
  box-sizing: border-box;
  border: 1.5px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
}
.agents3-lifecycle-icon::before {
  content: '';
  position: absolute;
  top: -3px;
  left: 50%;
  width: 1.5px;
  height: 7px;
  background: currentColor;
  transform: translateX(-50%);
}
.agents3-lifecycle-overlay {
  position: fixed;
  inset: 0;
  z-index: 99999;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  background: rgba(12, 12, 14, 0.94);
  color: #f2f2f4;
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
  text-align: center;
}
.agents3-lifecycle-overlay strong {
  font-size: 20px;
  color: #ff5c61;
}
.agents3-lifecycle-overlay.agents3-lifecycle-progress strong {
  color: #f0c987;
}
.agents3-lifecycle-overlay small {
  opacity: 0.7;
  font-size: 13px;
  max-width: 52rem;
  overflow-wrap: anywhere;
}
.agents3-lifecycle-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #f0c987;
  box-shadow: 0 0 10px #f0c987;
  animation: agents3-lifecycle-pulse 1.1s ease-in-out infinite;
}
@keyframes agents3-lifecycle-pulse {
  50% { opacity: 0.25; }
}
`

    function createLifecycleStore() {
      let snapshot = { phase: 'idle', bootId: null, message: '', log: '' }
      const listeners = new Set()
      return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        update(patch) {
          snapshot = { ...snapshot, ...patch }
          for (const listener of listeners) listener()
        },
      }
    }

    const api = async (path, options) => {
      const response = await fetch('api/agents3/' + path, { cache: 'no-store', ...options })
      let body = null
      try { body = await response.json() } catch { /* a body-less response is fine */ }
      if (!response.ok) throw new Error(body?.error ?? ('HTTP ' + response.status))
      return body
    }

    const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

    function LifecycleButtons({ store, placement }) {
      const state = useSyncExternalStore(store.subscribe, store.getSnapshot)
      const busy = state.phase !== 'idle'

      useEffect(() => {
        let alive = true
        void api('lifecycle').then(result => {
          if (alive && result?.bootId) store.update({ bootId: result.bootId })
        }, () => {})
        return () => { alive = false }
      }, [store])

      const shutdown = async () => {
        if (busy) return
        const confirmed = window.confirm(
          'Выключить Agents 3.0?\n\nСервер остановится через несколько секунд, эта вкладка отключится.\nПродолжить?',
        )
        if (!confirmed) return
        store.update({ phase: 'shutting-down', message: '', log: '' })
        try {
          await api('shutdown', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ force: true }),
          })
          store.update({ phase: 'off' })
        } catch (error) {
          const message = error.message.includes('404')
            ? 'Текущий экземпляр запущен прошлой сборкой. Перезапустите Agents 3.0 через Start-Agents.cmd.'
            : 'Не удалось выключить: ' + error.message
          store.update({ phase: 'idle', message })
          window.alert(message)
        }
      }

      const restart = async () => {
        if (busy) return
        const confirmed = window.confirm(
          'Перезапустить Agents 3.0?\n\nСервер завершится и снова запустится с тем же профилем на этом же порту. '
          + 'Вкладка подключится к новому процессу сама.\nПродолжить?',
        )
        if (!confirmed) return
        store.update({ phase: 'restarting', message: '', log: '' })
        let bootId = state.bootId
        try {
          if (!bootId) {
            const current = await api('lifecycle')
            bootId = current?.bootId ?? null
          }
          const accepted = await api('restart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
          if (accepted?.log) store.update({ log: accepted.log })
          const deadline = Date.now() + 90_000
          while (Date.now() < deadline) {
            await delay(800)
            try {
              const next = await api('lifecycle')
              if (next?.bootId && next.bootId !== bootId) {
                store.update({ phase: 'restarted' })
                setTimeout(() => store.update({ phase: 'idle' }), 3000)
                return
              }
            } catch { /* the old server is down; keep waiting for the new one */ }
          }
          store.update({
            phase: 'error',
            message: 'Сервер не вернулся за 90 секунд. Откройте окно Start-Agents.cmd: там будет причина остановки.',
          })
        } catch (error) {
          store.update({
            phase: 'error',
            message: error.message.includes('404')
              ? 'Текущий экземпляр запущен прошлой сборкой и не умеет перезапускаться из интерфейса. Запустите Start-Agents.cmd заново.'
              : 'Не удалось перезапустить: ' + error.message,
          })
        }
      }

      const placementClass = placement === 'settings' ? 'agents3-lifecycle-settings' : 'agents3-lifecycle-main'
      return h('div', {
        className: 'agents3-lifecycle ' + placementClass,
        role: 'group',
        'aria-label': 'Управление приложением',
      },
      h('button', {
        type: 'button',
        className: 'agents3-lifecycle-button agents3-lifecycle-restart',
        title: 'Перезапустить Agents 3.0',
        'aria-label': 'Перезапустить Agents 3.0',
        disabled: busy,
        onClick: () => void restart(),
      }, placement === 'main' && state.phase === 'restarting' ? '…' : h('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2.2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M20 11a8 8 0 1 0-2.4 6.4' }),
      h('path', { d: 'M20 4v7h-7' }))),
      h('button', {
        type: 'button',
        className: 'agents3-lifecycle-button',
        title: 'Выключить Agents 3.0',
        'aria-label': 'Выключить Agents 3.0',
        disabled: busy,
        onClick: () => void shutdown(),
      }, placement === 'main' && state.phase === 'shutting-down' ? '…' : h('span', {
        className: 'agents3-lifecycle-icon', 'aria-hidden': true,
      })))
    }

    function LifecycleOverlay({ store }) {
      const state = useSyncExternalStore(store.subscribe, store.getSnapshot)
      if (state.phase === 'idle' || state.phase === 'restarted') {
        if (state.phase !== 'restarted') return null
      }
      if (state.phase === 'restarted') {
        return h('div', { className: 'agents3-lifecycle-overlay' },
          h('strong', { style: { color: '#a8e7a6' } }, 'Agents 3.0 перезапущен'),
          h('div', null, 'Сервер снова работает с тем же профилем. Продолжайте работу в этой вкладке.'),
          h('small', null, 'Новый процесс слушает тот же порт.'))
      }
      if (state.phase === 'restarting' || state.phase === 'shutting-down') {
        const restarting = state.phase === 'restarting'
        return h('div', { className: 'agents3-lifecycle-overlay agents3-lifecycle-progress' },
          h('span', { className: 'agents3-lifecycle-dot', 'aria-hidden': true }),
          h('strong', null, restarting ? 'Перезапускаем Agents 3.0' : 'Выключаем Agents 3.0'),
          h('div', null, restarting
            ? 'Сервер завершается и запускается снова. Вкладка подключится к новому процессу автоматически.'
            : 'Процесс остановится через несколько секунд, эту вкладку можно закрыть.'),
          h('small', null, restarting
            ? 'Не закрывайте окно Start-Agents.cmd: оно запускает новый процесс.'
            : 'Запуск заново - Start-Agents.cmd в папке Agents 3.0'))
      }
      if (state.phase === 'off') {
        return h('div', { className: 'agents3-lifecycle-overlay' },
          h('strong', null, 'Agents 3.0 выключен'),
          h('div', null, 'Процесс остановлен, эту вкладку можно закрыть.'),
          h('small', null, 'Запуск заново - Start-Agents.cmd в папке Agents 3.0'))
      }
      return h('div', { className: 'agents3-lifecycle-overlay' },
        h('strong', null, 'Не удалось перезапустить'),
        h('div', null, state.message),
        h('small', null, 'Запустите Start-Agents.cmd вручную; окно лаунчера покажет причину.'))
    }

    return {
      name: 'agents3-shutdown-ui',
      inject: ['slots'],
      apply(ctx) {
        const store = createLifecycleStore()
        ctx.effect(() => {
          const sheet = document.createElement('style')
          sheet.dataset.plugin = 'agents3-lifecycle'
          sheet.textContent = styleText
          document.head.append(sheet)
          return () => sheet.remove()
        })
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'agents3-lifecycle-buttons', order: 1001, label: 'Управление приложением',
        }, () => h(LifecycleButtons, { store, placement: 'main' })))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'agents3-lifecycle-overlay', order: 1002,
        }, () => h(LifecycleOverlay, { store })))
        ctx.slots.inject('settings.action', () => ctx.slots.register({
          name: 'settings.action', id: 'agents3-lifecycle', order: 200,
        }, () => h(LifecycleButtons, { store, placement: 'settings' })))
      },
    }
  },
})

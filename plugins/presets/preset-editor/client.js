window.__ModuleLoader__.load({
  id: 'agents3-preset-editor',
  factory: require => {
    const { createElement: h, Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } = require('react')
    const { MarkdownText } = require('@deepseek-ai/dsh-client-ui-primitives/client')

    const presetGuideKeys = { bpc: 'BPC', ptc: 'Ptc', minimal: 'Minimal', cordis: 'Cordis' }
    const presetUsage = {
      bpc: {
        intro: 'BPC используется по умолчанию. Оставьте рабочую папку проекта. Настройте модель и откройте доступ к Jira и Confluence на вкладке «Ключи».',
        inputs: 'Добавьте документы и выгрузки Figma в папку FSD. Укажите номер задачи или имя файла.',
        result: 'Проверяемый черновик с источниками. Запись только после подтверждения.',
        requirements: [],
        examples: [
          ['Проверить подключение', 'Проверь доступ к Jira и Confluence без записи.', 'Статус двух подключений.'],
          ['Подготовить задачу', 'Сопоставь FSD с блоками Mobile и IB. Подготовь черновик Redesign по шаблону и проверь каждую ошибку по Confluence.', 'Описание, критерии приёмки и недостающие строки.'],
          ['Подключить Figma', 'Дай ссылку на расширение для Chrome и объясни, как проверить полноту выгрузки.', 'Порядок установки BPC Figma Exporter и проверки отчёта.'],
          ['Обновить правила', 'Как получить новую версию правил проекта?', 'Нажмите «Обновить BPC» в верхней панели. После обновления откройте новый чат.'],
        ],
      },
      ptc: {
        intro: 'Выберите PTC для однотипной обработки большого числа файлов или результатов. Укажите входные данные, правила и формат отчёта.',
        inputs: 'Набор файлов или результатов, правила обработки и формат отчёта.',
        result: 'Готовый отчёт и файлы обработки без ручного перебора.',
        requirements: [],
        examples: [
          ['Проверить конфигурации', 'Проверь JSON-файлы в configs/ по schema.json. Сохрани CSV с одной строкой на каждую проблему. Укажи файлы, которые не удалось прочитать, и проверь остальные. Сохрани исходные файлы без изменений.',
            'В результате будут сводка и CSV-отчёт по всем файлам.'],
          ['Свести ошибки из логов', 'Сгруппируй ошибки в logs/ по сервису и типу. Покажи десять самых частых групп с примером каждой и сохрани полный подсчёт в CSV.',
            'PTC может собрать промежуточные данные в программе и передать модели готовую сводку.'],
        ],
      },
      minimal: {
        intro: 'Выберите Minimal для сравнения режимов. Используйте одну модель, одинаковые разрешения, ту же задачу и то же начальное состояние проекта.',
        inputs: 'Та же задача и то же начальное состояние проекта, что и в сравниваемом режиме.',
        result: 'Результат для сравнения режимов по файлам и вызовам инструментов.',
        requirements: [],
        examples: [
          ['Сравнить исправление ошибки', 'Запусти тесты, найди причину сбоя, внеси минимальное исправление и проверь его повторным запуском.'],
        ],
        followup: 'Повторите задачу в BPC и сравните результат, изменения в файлах и вызовы инструментов.',
      },
      cordis: {
        intro: 'Выберите Creator. Опишите, какую возможность надо добавить, где она должна появиться и как проверить её работу.',
        inputs: 'Задача на новую возможность и способ её проверки.',
        result: 'Установленный плагин, инструмент или пресет с проверенным входом.',
        requirements: [],
        examples: [
          ['Добавить страницу', 'Создай и установи плагин со страницей заметок проекта. Покажи список Markdown-файлов и предпросмотр выбранной заметки. Проверь, что страница открывается.',
            'В результате будет установленный плагин с проверенным входом на страницу и предпросмотром.'],
          ['Добавить инструмент', 'Создай инструмент, который читает отчёт о тестах и перечисляет сбои. Зарегистрируй инструмент и проверь его на образце отчёта.',
            'В результате будет зарегистрированный инструмент и пример его вызова.'],
          ['Создать пресет', 'Сделай пресет для ревью кода на основе BPC. Пусть он выделяет ошибки и пробелы в тестах, указывает файлы и строки и спрашивает перед правками. Сохрани его для новых задач.',
            'После сохранения пресет можно выбрать в новом чате. Доступные действия определяют настройки разрешений.'],
        ],
      },
    }
    const customPresetUsage = 'Откройте новый чат и выберите этот пресет перед первым сообщением. Опишите задачу, укажите нужные файлы и ожидаемый результат.'
    const presetExplanations = {
      bpc: [
        '### Как работает',
        'Агент напрямую вызывает инструменты для чтения и редактирования файлов, поиска и команд терминала. В режиме доступны скилы, планирование, цели, субагенты, рабочие процессы, управление плагинами и сжатие контекста.',
        'Для вопросов о Harness и работы с плагинами или пресетами скил `dsh-doc` направляет агента к установленной документации и исходникам. Его инструкции загружаются по мере необходимости.',
        '### Когда выбирать',
        'Для повседневной работы с кодом и файлами, поиска информации и подготовки отчётов. В BPC агент также может писать скрипты и обрабатывать файлы пакетно.',
      ],
      ptc: [
        '### Программный вызов инструментов',
        'Агент через `run_code` пишет программу на TypeScript и вызывает инструменты через SDK. В программе можно использовать циклы, условия, параллельные вызовы и обработку ошибок.',
        '### Что получает модель',
        'Программа может отфильтровать и объединить результаты инструментов. Модель получает вывод программы, а изображения прикладываются отдельно. Вложенные вызовы записываются и подчиняются разрешениям инструментов.',
        '### Когда выбирать',
        'Для однотипной обработки множества файлов и промежуточных результатов. Во встроенном PTC выключены инструменты управления рабочими процессами и плагинами. Скорость и расход токенов зависят от задачи и объёма данных, переданных модели.',
      ],
      minimal: [
        '### Что входит в режим',
        'Терминал с сохранением состояния, инструмент `read_image` и фиксированная системная инструкция. Для чтения изображений нужна модель с поддержкой изображений. Harness сжимает старую историю при заполнении контекста. Команда `/compact` запускает сжатие вручную, когда агент свободен.',
        '### Когда выбирать',
        'Для сравнения моделей и экспериментов с базовым набором возможностей. Этот режим работает с файлами через терминал. Скилы, режим планирования и дополнительный контекст BPC в него не входят.',
      ],
      cordis: [
        '### Что можно создать',
        'Creator включает штатные инструменты Harness и средства просмотра состояния Harness. Агент может собрать плагин для новой функции или страницы, либо пресет с инструментами и инструкциями для отдельной задачи.',
        '### Как применяются изменения',
        'Попросите агента установить и проверить результат. В зависимости от изменений плагин загрузится сразу или после перезапуска. Созданный пресет можно выбрать в новом чате.',
      ],
    }

    const fieldTypes = [
      ['Строка', ''], ['Число', 0], ['Переключатель', false], ['Список', []], ['Объект', {}], ['Пустое значение', null],
    ]
    const invalidConfigKeys = new Set(['__proto__', 'constructor', 'prototype', '__jsExpr'])

    function AddConfigValue({ object, onAdd, existing = [] }) {
      const [name, setName] = useState('')
      const [type, setType] = useState(0)
      const key = name.trim()
      const canAdd = !object || (key && !existing.includes(key) && !invalidConfigKeys.has(key))
      return h('div', { className: 'agents3-preset-fields-add' },
        object ? h('input', { type: 'text', 'aria-label': 'Имя нового поля', placeholder: 'Имя поля', value: name,
          onChange: event => setName(event.target.value),
        }) : null,
        h('select', { 'aria-label': 'Тип значения', value: type, onChange: event => setType(Number(event.target.value)) },
          ...fieldTypes.map(([label], index) => h('option', { key: label, value: index }, label))),
        h('button', { type: 'button', className: 'agents3-preset-action', disabled: !canAdd, onClick: () => {
          onAdd(key, structuredClone(fieldTypes[type][1]))
          setName('')
        } }, object ? 'Добавить поле' : 'Добавить значение'))
    }

    function PresetValue({ name, value, change, remove, hiddenFields = [], removeLabel = 'Удалить' }) {
      const label = name === 'config' ? 'Настройки (config)' : String(name)
      const action = remove && h('button', { type: 'button', className: 'agents3-preset-action',
        'aria-label': (removeLabel === 'Удалить' ? 'Удалить поле' : removeLabel + ' ·') + ' ' + label, onClick: remove,
      }, removeLabel)
      if (value && typeof value === 'object' && !Object.hasOwn(value, '__jsExpr')) {
        const array = Array.isArray(value)
        return h('fieldset', { className: 'agents3-preset-value-group' }, h('legend', null, label),
          ...Object.entries(value).filter(([key]) => !hiddenFields.includes(key)).map(([key, child]) => h(PresetValue, {
            key, name: array ? `Значение ${Number(key) + 1}` : key, value: child,
            change: next => change(array ? value.map((item, index) => index === Number(key) ? next : item) : { ...value, [key]: next }),
            remove: () => change(array ? value.filter((_, index) => index !== Number(key)) :
              Object.fromEntries(Object.entries(value).filter(([field]) => field !== key))),
          })),
          h(AddConfigValue, { object: !array, existing: [...Object.keys(value), ...hiddenFields],
            onAdd: (key, child) => change(array ? [...value, child] : { ...value, [key]: child }),
          }), action)
      }

      let field
      if (typeof value === 'boolean') {
        field = h('input', { type: 'checkbox', checked: value, onChange: event => change(event.target.checked) })
      } else if (typeof value === 'number') {
        field = h('input', { type: 'number', step: 'any', value,
          onChange: event => { if (Number.isFinite(event.target.valueAsNumber)) change(event.target.valueAsNumber) },
        })
      } else if (value === null || typeof value === 'object') {
        field = h('code', null, value === null ? 'null' : `!!js ${value.__jsExpr}`)
      } else {
        const multiline = /[\r\n]/.test(value) || name === 'prefix' || name === 'section' || name === 'description'
        field = h(multiline ? 'textarea' : 'input', { value, onChange: event => change(event.target.value),
          ...(multiline ? { rows: 4 } : { type: 'text' }),
        })
      }
      return h('div', { className: 'agents3-preset-field' }, h('label', null, h('span', null, label), field), action)
    }

    const subagentPresetFields = ['agentPreset', 'allowedAgentPresets']

    function SubagentPresetFields({ config, presets, change }) {
      const defaultPreset = config.agentPreset ?? ''
      const allowed = config.allowedAgentPresets ?? []
      const options = new Map(presets.map(preset => [preset.id, preset.name]))
      for (const id of [...allowed, defaultPreset]) {
        if (id && !options.has(id)) options.set(id, id)
      }
      const update = (selected, available) => {
        const remaining = Object.fromEntries(Object.entries(config).filter(([key]) => !subagentPresetFields.includes(key)))
        if (selected && available.length && !available.includes(selected)) available = [...available, selected]
        change({ ...remaining, ...(selected ? { agentPreset: selected } : {}),
          ...(available.length ? { allowedAgentPresets: available } : {}),
        })
      }
      return h('fieldset', { className: 'agents3-preset-value-group' }, h('legend', null, 'Пресеты субагентов'),
        h('label', { className: 'agents3-subagent-default' }, h('span', null, 'Пресет по умолчанию'),
          h('select', { value: defaultPreset, onChange: event => update(event.target.value, allowed) },
            h('option', { value: '' }, 'Наследовать пресет главного агента'),
            ...Array.from(options, ([id, name]) => h('option', { key: id, value: id }, name)))),
        h('fieldset', { className: 'agents3-subagent-allowlist' }, h('legend', null, 'Главный агент может выбрать'),
          ...Array.from(options, ([id, name]) => h('label', { key: id },
            h('input', { type: 'checkbox', checked: allowed.includes(id), disabled: id === defaultPreset && allowed.includes(id),
              onChange: event => update(defaultPreset, event.target.checked ? [...allowed, id] : allowed.filter(item => item !== id)),
            }), name))))
    }

    const presetSections = ['Persona', 'Instructions', 'Skills', 'Tools', 'Planning', 'Compaction']

    const presetParameterLabels = {
      '@deepseek-ai/dsh-agent-instructions': {
        maxBytes: 'Лимит инструкций',
        maxSourceBytes: 'Лимит одного файла',
        instructionFileCandidates: 'Основные файлы',
        localInstructionFileCandidates: 'Локальные файлы',
        projectRootMarkers: 'Признаки корня',
      },
      '@deepseek-ai/dsh-time-context': {
        refreshIntervalMs: 'Интервал обновления',
        timeZone: 'Часовой пояс',
      },
    }

    function presetSettingValue(name, value) {
      if (Array.isArray(value)) return value.length ? value.join(', ') : 'Пустой список'
      if (value && typeof value === 'object') return Object.hasOwn(value, '__jsExpr') ? 'Вычисляется при загрузке' : 'Объект'
      if (name.endsWith('Bytes') && typeof value === 'number') {
        if (value >= 1048576 && value % 1048576 === 0) return value / 1048576 + ' МиБ'
        if (value >= 1024 && value % 1024 === 0) return value / 1024 + ' КиБ'
        return value + ' байт'
      }
      if (name.endsWith('Ms') && typeof value === 'number') {
        if (value === 0) return '0 мс'
        if (value % 60000 === 0) return value / 60000 + ' мин'
        if (value % 1000 === 0) return value / 1000 + ' с'
        return value + ' мс'
      }
      return String(value)
    }

    function pluginSection(row) {
      if (row.name === '@deepseek-ai/dsh-persona') return 'Persona'
      if (['@deepseek-ai/dsh-agent-instructions', '@deepseek-ai/dsh-time-context'].includes(row.name)) return 'Instructions'
      if (['@deepseek-ai/dsh-skill-filesystem', '@deepseek-ai/dsh-tool-skill'].includes(row.name)) return 'Skills'
      if (row.name === '@deepseek-ai/dsh-plan-mode' || (row.group && row.id === 'planning')) return 'Planning'
      if (row.name?.startsWith('@deepseek-ai/dsh-compaction-') || row.name === '@deepseek-ai/dsh-command-compact'
        || (row.group && row.id === 'compaction')) return 'Compaction'
      return 'Tools'
    }

    // Module-to-tool associations from the pinned Harness tool catalog.
    // Availability still comes from Harness's registry for the selected preset.
    const presetToolNames = {
      'plugin-manager': ['plugin_manager'],
      'plugin-market': ['plugin_market'],
      'tool-ask-user': ['ask_user_question'],
      'plan-mode': ['exit_plan_mode'],
      'tool-bash': ['bash'],
      'tool-bash-persistent': ['bash'],
      'tool-cordis': ['cordis_inspect_list', 'cordis_inspect_query'],
      'tool-fs': ['read', 'read_image', 'edit', 'write', 'apply_patch'],
      'tool-fs-search': ['glob', 'grep'],
      'tool-goal': ['create_goal', 'get_goal', 'update_goal'],
      'tool-jobs': ['job_list', 'job_output', 'job_kill'],
      'tool-document': ['document_convert', 'document_recalculate', 'document_render'],
      'tool-present': ['present'],
      'tool-pwsh': ['pwsh'],
      'tool-pwsh-persistent': ['pwsh'],
      'tool-schedule': ['schedule_create', 'schedule_edit', 'schedule_list', 'schedule_view'],
      'tool-skill': ['skill'],
      'tool-subagent-control': ['list_agents', 'send_message', 'wait_agent', 'interrupt_agent'],
      'tool-todo': ['todo_write'],
      'tool-web': ['web_search', 'web_fetch'],
      'tool-workflow': ['workflow'],
    }

    function toolsInPlugin(row, available) {
      const module = row.name?.replace(/^@deepseek-ai\/dsh-/, '')
      const config = row.config ?? {}
      if (module === 'tool-registry-ptc' || module === 'tool-executor-ptc') return ['run_code']
      if (module === 'tool-subagent') {
        // Discovery can be enabled by the profile's Subagent settings rather than
        // by this preset row, so trust the registry instead of the row's config.
        const toolName = config.toolName ?? 'subagent'
        return [toolName, ...(config.modelDiscovery === true || toolName === 'subagent' ? ['list_subagent_models'] : [])]
          .filter(name => available.has(name))
      }
      return (Object.hasOwn(presetToolNames, module) ? presetToolNames[module] : []).filter(name => {
        if (!available.has(name)) return false
        if (module === 'tool-fs') {
          if (name === 'apply_patch') return config.applyPatch === true
          return config[name === 'read_image' ? 'readImage' : name] !== false
        }
        if (name === 'interrupt_agent') return config.interrupt !== false
        if (module === 'tool-web') return config[name === 'web_fetch' ? 'fetch' : 'search'] !== false
        return true
      })
    }

    function skillProvider(row) {
      return row.name === '@deepseek-ai/dsh-skill-filesystem' && row.disabled !== true
        ? row.config?.providerName ?? 'filesystem' : undefined
    }

    function configuredSkillProviders(rows, providers = new Set()) {
      for (const row of rows) {
        if (row.disabled === true) continue
        const provider = skillProvider(row)
        if (provider !== undefined) providers.add(provider)
        if (row.group && Array.isArray(row.config)) configuredSkillProviders(row.config, providers)
      }
      return providers
    }

    function PresetBranch({ anchor, nodes, layout = 'plugins' }) {
      const parent = useRef(null)
      const grid = useRef(null)
      const layer = useRef(null)
      const nodeKeys = JSON.stringify(nodes.map(node => node.key))

      useLayoutEffect(() => {
        const children = Array.from(grid.current?.children ?? [])
        if (children.length === 0) return
        const draw = () => {
          const bounds = layer.current.getBoundingClientRect()
          const anchor = parent.current.firstElementChild.getBoundingClientRect()
          const rows = new Map()
          for (const child of children) {
            const box = child.getBoundingClientRect()
            const top = Math.round(box.top - bounds.top)
            const center = box.left + box.width / 2 - bounds.left
            if (!rows.has(top)) rows.set(top, [])
            rows.get(top).push(center)
          }
          const branches = Array.from(rows.entries()).sort(([a], [b]) => a - b)
          const base = anchor.left + anchor.width / 2 - bounds.left
          const trunk = 5
          const first = branches[0][0] - 9
          const lines = document.createDocumentFragment()
          const line = (axis, from, to, fixed, continuation = false) => {
            const start = Math.min(from, to)
            const length = Math.abs(to - from)
            if (length < 1) return
            const wire = document.createElement('span')
            wire.dataset.axis = axis
            if (continuation) wire.dataset.continuation = ''
            const horizontal = axis === 'x'
            wire.style.left = (horizontal ? start : fixed - 2) + 'px'
            wire.style.top = (horizontal ? fixed - 2 : start) + 'px'
            wire.style[horizontal ? 'width' : 'height'] = length + 'px'
            lines.append(wire)
          }
          line('y', anchor.bottom - bounds.top, first, base)
          if (branches.length > 1) line('y', first, branches.at(-1)[0] - 9, trunk, true)
          for (const [index, [top, centers]] of branches.entries()) {
            const hub = top - 9
            const connections = index === 0 ? [...centers, base] : [...centers]
            if (branches.length > 1) connections.push(trunk)
            line('x', Math.min(...connections), Math.max(...connections), hub)
            for (const center of centers) line('y', hub, top, center)
          }
          layer.current.replaceChildren(lines)
        }
        draw()
        let pending
        const observer = new ResizeObserver(() => {
          if (pending !== undefined) return
          pending = requestAnimationFrame(() => {
            pending = undefined
            draw()
          })
        })
        observer.observe(grid.current)
        observer.observe(parent.current)
        for (const child of children) observer.observe(child)
        return () => {
          observer.disconnect()
          if (pending !== undefined) cancelAnimationFrame(pending)
        }
      }, [nodeKeys])

      return h('div', { className: 'agents3-preset-branch', 'data-branch': layout },
        h('div', { className: 'agents3-preset-anchor', ref: parent }, anchor),
        nodes.length > 0 ? h(Fragment, null,
          h('div', { className: 'agents3-preset-wires', ref: layer, 'aria-hidden': true }),
          h('ul', { className: 'agents3-preset-children', ref: grid, 'data-layout': layout },
            nodes.map(node => h('li', { key: node.key }, node)))) : null)
    }

    function PresetSkillList({ skills }) {
      return h('ul', { className: 'agents3-preset-capabilities' }, skills.map(skill => h('li', { key: skill.name },
        h('code', null, skill.name), skill.description ? h('small', null, skill.description) : null)))
    }

    function PresetDocumentedFields({ fields, module, config, change }) {
      const labels = Object.hasOwn(presetParameterLabels, module) ? presetParameterLabels[module] : {}
      return h('div', { className: 'agents3-preset-documented-fields' },
        fields.map(({ name, type, description, required, default: fallback }) => {
          const explicit = Object.hasOwn(config, name)
          const value = explicit ? config[name] : fallback
          const remove = () => {
            const next = { ...config }
            delete next[name]
            change(next)
          }
          const update = value => change({ ...config, [name]: value })
          const editorValue = value !== undefined ? value : ({
            object: {}, dict: {}, array: [], tuple: [], boolean: false, string: '',
          })[type]
          const label = Object.hasOwn(labels, name) ? labels[name] : name
          return h('details', { key: name, className: 'agents3-preset-plugin agents3-preset-parameter' },
            h('summary', null,
              h('span', null, label),
              h('code', null, value === undefined ? 'Не задано' : presetSettingValue(name, value)),
              h('small', null, explicit ? 'Из YAML' : value !== undefined ? 'По умолчанию' : required ? 'Обязательный' : null)),
            h('div', { className: 'agents3-preset-parameter-body' },
              description ? h('p', null, description) : null,
              editorValue !== undefined ? h(PresetValue, { name, value: editorValue, change: update,
                remove: explicit ? remove : undefined, removeLabel: 'Сбросить',
              }) : type === 'number' ? h('label', { className: 'agents3-preset-field' },
                h('span', null, name),
                h('input', { type: 'number', step: 'any', value: '', onChange: event => {
                  if (Number.isFinite(event.target.valueAsNumber)) update(event.target.valueAsNumber)
                } })) : null))
        }))
    }

    function usePresetPluginData(url, sourceFile = false) {
      const [loaded, setLoaded] = useState(null)
      useEffect(() => {
        if (!url) return
        setLoaded(null)
        const controller = new AbortController()
        void fetch(url, { cache: 'no-store', signal: controller.signal }).then(async response => {
          if (!response.ok) throw new Error()
          const data = await response.json()
          const valid = sourceFile ? typeof data?.source === 'string' :
            Array.isArray(data?.fields) && Array.isArray(data.files) && data.files.every(file => typeof file === 'string')
          if (!controller.signal.aborted) setLoaded(valid ? { url, ...data } : { url, error: 'unsupported-response' })
        }).catch(() => {
          if (!controller.signal.aborted) setLoaded({ url, error: true })
        })
        return () => controller.abort()
      }, [url, sourceFile])
      return loaded?.url === url ? loaded : null
    }

    function PresetPluginSources({ url, files, compiled }) {
      const [selection, select] = useState('')
      const file = files.includes(selection) ? selection : files[0]
      const source = usePresetPluginData(file ? url + '&file=' + encodeURIComponent(file) : null, true)
      if (!file) return h('p', null, 'В установленном пакете нет доступных файлов кода.')
      return h('div', { className: 'agents3-preset-sources' },
        h('label', null, h('span', null, compiled ? 'Точка входа установленного пакета' : 'Исходный файл'),
          h('select', { value: file, onChange: event => select(event.target.value) },
            files.map(name => h('option', { key: name, value: name }, name)))),
        source?.error ? h('p', { role: 'alert' }, 'Не удалось прочитать файл плагина.') :
          source ? h('pre', { tabIndex: 0, 'aria-label': file }, h('code', null, source.source)) :
            h('p', { role: 'status' }, 'Загрузка файла…'),
        source?.truncated ? h('p', null, 'Показаны первые 128 КиБ файла.') : null)
    }

    function PresetPluginNode({ presetId, rows, index, presets, capabilities, change, inheritedDisabled, treeDisabled }) {
      const row = rows[index]
      const [open, setOpen] = useState(false)
      const details = useId()
      const update = next => change(rows.map((item, position) => position === index ? next : item))
      const set = (key, value) => update({ ...row, [key]: value })
      const group = row.group === true && Array.isArray(row.config)
      const conditional = row.disabled && Object.hasOwn(row.disabled, '__jsExpr')
      const disabled = row.disabled === true || inheritedDisabled
      const spawn = row.name === '@deepseek-ai/dsh-tool-subagent' && row.config?.provider === 'spawn'
      const url = open && !group && row.name ? 'api/agents3/preset-settings?' + new URLSearchParams({ id: presetId, plugin: row.name }) : null
      const plugin = usePresetPluginData(url)
      const fields = Object.entries(row).filter(([key]) => !['id', 'name', 'disabled', 'config'].includes(key))
      const move = offset => {
        const reordered = [...rows]
        reordered[index] = rows[index + offset]
        reordered[index + offset] = row
        change(reordered)
      }
      const nodes = group ? row.config.map((child, position) => h(PresetPluginNode, {
        key: position, presetId, rows: row.config, index: position, presets, capabilities,
        change: value => set('config', value), inheritedDisabled: disabled, treeDisabled,
      })) : []
      const tools = open && !disabled ? toolsInPlugin(row, capabilities.tools) : []
      const config = row.config === undefined ? {} : row.config
      const objectConfig = config && typeof config === 'object' && !Array.isArray(config) && !Object.hasOwn(config, '__jsExpr')
      const documented = objectConfig ? (plugin?.fields ?? []).filter(({ name, type, default: fallback }) =>
        (!spawn || !subagentPresetFields.includes(name)) &&
        (Object.hasOwn(config, name) || fallback !== undefined || ['object', 'dict', 'array', 'tuple', 'boolean', 'string', 'number'].includes(type))) : []
      const name = row.name === '@deepseek-ai/dsh-skill-filesystem' ? 'Загрузка скилов из папок'
        : row.name === '@deepseek-ai/dsh-tool-skill' ? 'Открытие скила агентом'
          : group ? row.id || row.name : row.name?.replace(/^@deepseek-ai\/dsh-/, '') || row.id
      const anchor = h('button', { type: 'button', className: 'agents3-preset-node', 'aria-expanded': open,
        'aria-controls': details, 'data-inactive': disabled ? '' : undefined,
        'data-node': group ? 'group' : 'plugin', title: row.name,
        onClick: () => setOpen(value => !value), disabled: treeDisabled,
      },
        h('code', null, name),
        !group && row.id && row.id !== name && pluginSection(row) !== 'Skills' ? h('small', null, row.id) : null,
        disabled || conditional || group
          ? h('small', null, disabled ? 'Выключен' : conditional ? 'По условию' : 'Группа') : null)
      return h('div', { 'data-agents3-plugin': row.id || row.name, 'data-plugin-group': group ? '' : undefined },
        h(PresetBranch, { anchor, nodes }),
        h('div', { className: 'agents3-preset-plugin-body', id: details, hidden: !open },
          open ? h(Fragment, null,
            h('p', null, h('code', { className: group ? undefined : 'agents3-preset-module' }, row.name)),
            h('section', { className: 'agents3-preset-plugin-section', 'aria-label': 'Параметры' },
              h('details', { className: 'agents3-preset-plugin agents3-preset-plugin-parameters', open: true },
                h('summary', null, 'Параметры'),
                h('div', { className: 'agents3-preset-parameter-body' },
                  documented.length ? h(PresetDocumentedFields, { fields: documented, module: row.name, config, change: value => set('config', value) }) : null,
                  spawn ? h(SubagentPresetFields, { config: row.config, presets, change: value => set('config', value) }) : null))),
            h('details', { className: 'agents3-preset-plugin agents3-preset-advanced' },
              h('summary', null, 'Расширенные'),
              h('div', { className: 'agents3-preset-parameter-body' },
                h('section', { className: 'agents3-preset-plugin-section', 'aria-label': 'Содержимое' },
                  h('h5', null, 'Содержимое'),
                  plugin?.description ? h('p', { className: 'agents3-preset-plugin-description' }, plugin.description) : null,
                  tools.length ? h('div', null, h('p', null, 'Инструменты'),
                    h('ul', { className: 'agents3-preset-capabilities' }, tools.map(tool => h('li', { key: tool }, h('code', null, tool))))) : null,
                  group ? h('p', null, 'Дочерние плагины показаны в дереве группы.') :
                    plugin?.error ? h('p', { role: 'alert' }, plugin.error === 'unsupported-response'
                      ? 'Сервер Harness использует старую версию расширения. Перезапустите Agents 3.0 для просмотра кода.'
                      : 'Не удалось загрузить данные установленного плагина.') :
                      plugin ? h(PresetPluginSources, { url, files: plugin.files, compiled: plugin.compiled }) :
                        h('p', { role: 'status' }, 'Загрузка данных плагина…')),
                h('details', { className: 'agents3-preset-technical' },
                  h('summary', null, 'Запись в пресете'),
                  h('div', { className: 'agents3-preset-parameter-body' },
                    h(PresetValue, { name: 'ID', value: row.id ?? '', change: value => {
                      if (value) set('id', value)
                      else update(Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'id')))
                    } }),
                    conditional ? h(PresetValue, { name: 'Условие выключения (disabled)', value: row.disabled }) :
                      !group ? h(PresetValue, { name: 'Включён', value: row.disabled !== true, change: value => set('disabled', !value) }) : null,
                    ...fields.map(([key, value]) => h(PresetValue, { key, name: key, value, change: value => set(key, value) })),
                    !group &&
                      h(PresetValue, { name: 'config', value: config, change: value => set('config', value),
                        hiddenFields: [...documented.map(field => field.name), ...(spawn ? subagentPresetFields : [])],
                      }))),
                h('div', { className: 'agents3-preset-edit-actions' },
                  h('button', { type: 'button', className: 'agents3-preset-action', title: 'Выше в конфигурации', disabled: index === 0, onClick: () => move(-1) }, 'Выше'),
                  h('button', { type: 'button', className: 'agents3-preset-action', title: 'Ниже в конфигурации', disabled: index === rows.length - 1, onClick: () => move(1) }, 'Ниже'),
                  h('button', { type: 'button', className: 'agents3-preset-action', onClick: () => change(rows.filter((_, position) => position !== index)) }, 'Удалить')))))
          : null))
    }

    function PresetPluginSections({ presetId, rows, presets, inventory, change, treeDisabled }) {
      const capabilities = useMemo(() => {
        const skills = new Map()
        for (const skill of inventory?.skills ?? []) {
          if (!skills.has(skill.provider)) skills.set(skill.provider, [])
          skills.get(skill.provider).push(skill)
        }
        return { skills, tools: new Set(inventory?.tools) }
      }, [inventory])
      const providers = configuredSkillProviders(rows)
      const skillGroups = [...capabilities.skills].sort(([a], [b]) => Number(providers.has(b)) - Number(providers.has(a)))
      const skillCount = skillGroups.reduce((total, [, skills]) => total + skills.length, 0)
      const skillGroupName = provider => {
        if (provider === 'agents3') return 'Agents 3.0 · скилы этого приложения'
        if (provider === 'dsh-office') return 'Office · документы и таблицы'
        if (provider === 'filesystem') return 'Из папок проекта и профиля'
        return 'Из плагина · ' + provider
      }
      const sections = new Map(presetSections.map(name => [name, []]))
      const sectionId = useId()
      rows.forEach((row, index) => {
        sections.get(pluginSection(row)).push(h(PresetPluginNode, {
          key: index, presetId, rows, index, presets, capabilities, change, treeDisabled,
        }))
      })
      return h(Fragment, null,
        ...presetSections.map(name => {
          const nodes = sections.get(name)
          return h('section', { key: name, className: 'agents3-preset-board', 'data-section': name,
            'aria-labelledby': sectionId + name,
          },
            name === 'Skills'
              ? h(Fragment, null,
                h('h4', { id: sectionId + name }, 'Скилы · доступно ' + skillCount),
                h('p', null, 'Скил - это инструкция, которую агент открывает по необходимости. Ниже перечислены все скилы, доступные этому пресету, по источникам.'),
                inventory?.tools && !capabilities.tools.has('skill')
                  ? h('p', null, 'Инструмент чтения скилов в этом пресете выключен, поэтому агент не сможет открыть ни один скил.') : null,
                skillGroups.length ? skillGroups.map(([provider, skills]) => h('details', {
                  key: provider, className: 'agents3-preset-plugin agents3-preset-profile-skills',
                }, h('summary', null, skillGroupName(provider) + ' (' + skills.length + ')'),
                h('div', { className: 'agents3-preset-parameter-body' }, h(PresetSkillList, { skills }))))
                  : h('p', null, inventory?.skills ? 'В этом пресете нет доступных скилов.' : 'Список скилов недоступен.'),
                nodes.length ? h('details', { className: 'agents3-preset-plugin agents3-preset-profile-skills' },
                  h('summary', null, 'Служебные плагины доступа к скилам (' + nodes.length + ')'),
                  h('div', { className: 'agents3-preset-parameter-body' },
                    h('p', null, 'Это не скилы, а два плагина, которые дают агенту доступ к файлам инструкций: первый находит скилы в папках, второй позволяет открыть выбранный.'),
                    h(PresetBranch, { layout: 'section', anchor: h('h5', null, 'Настройки подключения'), nodes }))) : null)
              : h(Fragment, null, h(PresetBranch, { layout: 'section', anchor: h('h4', { id: sectionId + name }, name), nodes }),
                !nodes.length ? h('p', null, 'Не настроено') : null))
        }))
    }

    async function requestPresetSettings(id, draft) {
      const response = await fetch(`api/agents3/preset-settings?id=${encodeURIComponent(id)}`, draft ? {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft),
      } : { cache: 'no-store' })
      if (response.status === 404) throw new Error('Для этого пресета доступен просмотр YAML. Форма требует обновлённый сервер и пресет из текущего профиля.')
      const result = await response.json()
      if (response.status === 409) throw new Error('Пресет изменился. Сбросьте черновик и перечитайте настройки перед сохранением.')
      if (!response.ok) throw new Error(result.error)
      return result
    }

    function PresetEditor({ id, builtIn, draft, setDraft, readPreset, refreshRoster, presets, defaultAction, openProfile }) {
      const [original, setOriginal] = useState(null)
      const [error, setError] = useState(null)
      const [status, setStatus] = useState('loading')
      const [revision, reload] = useState(0)
      const [yaml, showYaml] = useState(false)
      const [yamlResult, setYamlResult] = useState(null)
      const current = draft ?? original

      useEffect(() => {
        let current = true
        void requestPresetSettings(id).then(result => {
          if (!current) return
          setOriginal(result)
          setStatus('ready')
        }).catch(error => {
          if (!current) return
          setError(error.message)
          setStatus('ready')
        })
        return () => { current = false }
      }, [id, revision])

      useEffect(() => {
        if (!yaml) return
        let current = true
        setYamlResult(null)
        void readPreset(id).then(result => {
          if (current) setYamlResult(result.ok ? { content: result.value.content } : { error: result.error.message })
        }).catch(error => { if (current) setYamlResult({ error: error.message }) })
        return () => { current = false }
      }, [id, readPreset, yaml, original?.revision])

      const save = async () => {
        setStatus('saving')
        setError(null)
        try {
          setOriginal(await requestPresetSettings(id, { revision: draft.revision, config: draft.config }))
          setDraft(null)
          setStatus('saved')
          void refreshRoster()
        } catch (error) {
          setError(error.message)
          setStatus('ready')
        }
      }
      const update = (key, value) => {
        setStatus('ready')
        const config = { ...current.config }
        if (value === undefined) delete config[key]
        else config[key] = value
        setDraft(JSON.stringify(config) === JSON.stringify(original?.config) ? null : { ...current, config })
      }
      return h('section', { className: 'agents3-preset-composition', lang: 'ru', 'aria-label': 'Настройка пресета' },
        h('header', { className: 'agents3-preset-command-strip' },
          h('div', { className: 'agents3-preset-edit-actions' },
            draft ? h('button', { type: 'button', className: 'agents3-preset-action agents3-preset-save',
              disabled: status === 'saving', onClick: () => void save(),
            }, status === 'saving' ? 'Сохранение…' : 'Сохранить') : null,
            draft || error ? h('button', { type: 'button', className: 'agents3-preset-action', disabled: status === 'saving', onClick: () => {
              setDraft(null); setError(null); setStatus('loading'); reload(value => value + 1)
            } }, draft ? 'Сбросить правки' : 'Перечитать') : null,
            defaultAction,
            status === 'saved' ? h('small', { role: 'status' }, 'Сохранено') : draft ? h('small', null, 'Есть несохранённые правки') : null),
          h('button', { type: 'button', className: 'agents3-preset-action', 'aria-expanded': yaml, onClick: () => showYaml(value => !value) },
            yaml ? 'Скрыть YAML' : 'Показать YAML')),
        yaml ? h('section', { className: 'agents3-preset-yaml', 'aria-label': 'YAML пресета ' + id, 'data-agents3-preset-yaml': id },
          h('header', { className: 'agents3-preset-yaml-head' },
            h('strong', null, 'YAML текущего пресета'),
            h('button', { type: 'button', className: 'agents3-preset-action', onClick: () => void openProfile(),
              title: 'Открыть cordis.patch.yml профиля в редакторе' }, 'Профиль конфигурации')),
          yamlResult?.error ? h('p', { role: 'alert' }, yamlResult.error) :
            yamlResult ? h('pre', { tabIndex: 0, 'aria-label': 'Сохранённый YAML' }, yamlResult.content) : h('p', { role: 'status' }, 'Загрузка YAML…')) : null,
        h('div', { className: 'agents3-preset-editor' },
          error ? h('p', { role: 'alert' }, error) : null,
          status === 'loading' && !current ? h('p', { role: 'status' }, 'Загрузка настроек…') : null,
          current ? h(Fragment, null,
            h('details', { className: 'agents3-preset-plugin agents3-preset-properties' },
              h('summary', null, h('span', null, 'Свойства пресета')),
              h('div', { className: 'agents3-preset-plugin-body' },
                h('p', null, 'ID ', h('code', null, current.config.id)),
                !builtIn ? h(PresetValue, { name: 'Название', value: current.config.name ?? '', change: value => update('name', value) }) : null,
                !builtIn ? h(PresetValue, { name: 'Описание', value: current.config.description ?? '', change: value => update('description', value) }) : null,
                h('div', { className: 'agents3-preset-field' }, h('label', null, h('span', null, 'Позиция в списке пресетов'),
                  h('input', { type: 'number', value: current.config.order ?? '', 'aria-describedby': 'agents3-preset-order-hint', onChange: event => {
                    update('order', event.target.value === '' ? undefined : event.target.valueAsNumber)
                  } })),
                  h('small', { id: 'agents3-preset-order-hint' }, 'Меньшее число ставит пресет выше: 10 раньше 20. Пустое поле оставляет пресет после всех с номерами. Пресет для новых чатов выбирается кнопкой «Установить в качестве новой задачи по умолчанию».')))),
            h('fieldset', { className: 'agents3-preset-editor-fields', disabled: status === 'saving' },
              h(PresetPluginSections, { presetId: id, rows: current.config.plugins, presets, inventory: current.capabilities,
                change: value => update('plugins', value), treeDisabled: status === 'saving',
              }))) : null))
    }

    function PresetPage({ useAgentPresetSection, useDeveloperTools, load, makeDefault, readPreset, readWorkspace, openProfile, t, language }) {
      const state = useAgentPresetSection(value => value)
      const codingTools = useDeveloperTools(value => value)
      useEffect(() => { void load() }, [load])
      const [selectedId, select] = useState(null)
      const [readiness, setReadiness] = useState(null)
      const [presetInfo, setPresetInfo] = useState(null)
      const [drafts, setDrafts] = useState(() => new Map())
      const row = state.rows.find(item => item.id === selectedId) ?? state.rows.find(item => item.isDefault) ?? state.rows[0]
      const id = row?.id
      const isRussian = language === 'ru'
      const loading = isRussian ? 'Загрузка…' : 'Loading…'
      const requiresCodingTools = isRussian ? 'Требуется включить Coding Tools' : 'Requires Coding Tools'
      const guideKey = item => item.name === undefined && Object.hasOwn(presetGuideKeys, item.id) ? presetGuideKeys[item.id] : undefined
      const presetName = item => {
        const key = guideKey(item)
        return key ? t(`preset${key}Name`) : item.name ?? item.id
      }
      const restricted = item => !codingTools && (guideKey(item) === 'Ptc' || guideKey(item) === 'Minimal')

      const key = row && guideKey(row)
      const description = key ? t(`preset${key}Description`) : row?.description
      const usage = presetUsage[id] ?? undefined
      const defaultAction = row && !row.isDefault && !row.broken && !restricted(row)
        ? h('button', { type: 'button', className: 'agents3-preset-action', disabled: state.saving,
          onClick: () => void makeDefault(row.id),
        }, t('setDefault')) : null
      const labels = { code: { copyLabel: t('guideCopy'), copiedLabel: t('guideCopied') }, footnotes: t('guideFootnotes') }
      const setDraft = value => setDrafts(previous => {
        const next = new Map(previous)
        if (value === null) next.delete(id)
        else next.set(id, value)
        return next
      })

      const workspace = readWorkspace?.() ?? ''
      useEffect(() => {
        if (!id) return
        let alive = true
        fetch('api/agents3/preset-readiness?workspace=' + encodeURIComponent(workspace), { cache: 'no-store' })
          .then(response => response.ok ? response.json() : null)
          .then(result => { if (alive) setReadiness(result) })
          .catch(() => { if (alive) setReadiness(null) })
        fetch('api/agents3/preset-settings?id=' + encodeURIComponent(id), { cache: 'no-store' })
          .then(response => response.ok ? response.json() : null)
          .then(result => { if (alive) setPresetInfo(result) })
          .catch(() => { if (alive) setPresetInfo(null) })
        return () => { alive = false }
      }, [id, workspace])

      const skillNeeds = {
        'atlassian-workflow': { tool: 'atlassian_connections', preset: 'BPC' },
      }
      const presetTools = presetInfo?.capabilities?.tools ?? []
      const missingSkills = (presetInfo?.capabilities?.skills ?? [])
        .filter(skill => skillNeeds[skill.name] !== undefined && !presetTools.includes(skillNeeds[skill.name].tool))

      return h('section', { 'data-agents3-presets': '', 'aria-labelledby': 'agents3-presets-title' },
        h('header', { className: 'agents3-presets-heading' },
          h('h2', { id: 'agents3-presets-title' }, t('nav')),
          state.rows.length ? h('ul', { className: 'agents3-preset-grid', 'aria-label': t('nav') },
            ...state.rows.map(item => {
              const status = item.broken ? t('brokenBadge') : item.isDefault ? t('inUse') : restricted(item) ? requiresCodingTools : ''
              const builtinKey = guideKey(item)
              const shortName = builtinKey === 'Ptc' ? 'PTC' : builtinKey === 'Cordis' ? 'Creator' : builtinKey
              return h('li', { key: item.id }, h('button', {
                type: 'button', 'data-agents3-preset': item.id, 'aria-controls': 'agents3-preset-details',
                'aria-pressed': item.id === id, 'aria-label': presetName(item), 'aria-description': status || undefined,
                title: status || presetName(item),
                onClick: () => select(item.id),
              }, h('strong', null, shortName ?? presetName(item)),
              status ? h('small', { 'data-status': item.broken || restricted(item) ? 'warning' : 'default' }, status) : null))
            })) : null),
        state.error ? h('p', { role: 'alert' }, state.error) : null,
        !state.rows.length && !state.error ? h('p', { role: 'status' },
          state.status === 'ready' ? (isRussian ? 'Пресетов пока нет.' : 'No presets available.') : loading) : null,
        row ? h('article', { id: 'agents3-preset-details', 'aria-label': presetName(row) },
          row.broken ? h('p', { role: 'alert' }, row.broken) : null,
          h('details', { className: 'agents3-preset-plugin agents3-preset-help' },
            h('summary', null, 'О пресете'),
            h('p', null, description ?? t('noDescription')),
            key ? h('section', { className: 'agents3-preset-panel', lang: 'ru' }, h('h4', null, 'Подробности режима'),
              h('div', { className: 'agents3-preset-panel-body' }, h(MarkdownText, { text: presetExplanations[id].join('\n\n'), labels }))) : null,
            h('section', { className: 'agents3-preset-panel', lang: 'ru' }, h('h4', null, 'Как использовать'),
              h('div', { className: 'agents3-preset-panel-body' }, h('p', null, usage?.intro ?? customPresetUsage),
                usage?.inputs ? h('p', null, h('strong', null, 'Нужно: '), usage.inputs) : null,
                usage?.result ? h('p', null, h('strong', null, 'Результат: '), usage.result) : null,
                (usage?.requirements ?? []).length
                  ? h('ul', { className: 'agents3-preset-requirements' }, ...(usage.requirements ?? []).map(requirement => {
                    const status = readiness?.rows?.find(ready => ready.id === requirement.key)
                    return h('li', { key: requirement.key, 'data-ready': status === undefined ? undefined : status.ok ? 'yes' : 'no' },
                      requirement.text, status === undefined ? '' : status.ok ? ' - готово' : ' - не настроено')
                  })) : null,
                ...(usage?.examples ?? []).map(([title, prompt, result]) => h('div', { className: 'agents3-preset-example', key: title },
                  h('h5', null, title), h('blockquote', null, prompt), result ? h('p', null, result) : null)),
                usage?.followup ? h('p', null, usage.followup) : null)),
            readiness?.rows
              ? h('section', { className: 'agents3-preset-panel', lang: 'ru', 'aria-label': 'Готовность в выбранной папке' },
                h('h4', null, 'Готовность в выбранной папке'),
                h('ul', { className: 'agents3-preset-readiness' }, ...readiness.rows.map(ready =>
                  h('li', { key: ready.id, 'data-ready': ready.ok ? 'yes' : 'no' }, (ready.ok ? '✓ ' : '✗ ') + ready.label))))
              : null,
            missingSkills.length
              ? h('section', { className: 'agents3-preset-panel', lang: 'ru', 'aria-label': 'Навыки и инструменты' },
                h('h4', null, 'Навыки и инструменты'),
                h('p', null, 'Этим навыкам нужна возможность, которой у пресета нет: '
                  + missingSkills.map(skill => skill.name + ' → ' + skillNeeds[skill.name].preset).join('; ')
                  + '. Выберите указанный пресет для таких задач.'))
              : null),
          h(PresetEditor, { key: id, id, builtIn: Boolean(key), readPreset, draft: drafts.get(id), setDraft, defaultAction, openProfile,
            refreshRoster: load,
            presets: state.rows.filter(preset => !preset.broken).map(preset => ({ id: preset.id, name: presetName(preset) })),
          })) : null)
    }

    const styles = `
      [role="dialog"][aria-modal="true"][data-shortcut-modal="settings"]:has([data-agents3-nav="settings"])
        > :has(> [data-slot="settings.section"] [data-agents3-presets]) {
        max-width: none;
        padding: 12px clamp(10px, 2vw, 28px) 24px;
        background: var(--dsw-alias-bg-base);
      }

      [data-agents3-presets] {
        --crt-bg: #f4f0e7;
        --crt-panel: #eee8db;
        --crt-card: #fbf8f0;
        --crt-border: #c9bea7;
        --crt-wire: #afa287;
        --crt-text: #262a23;
        --crt-muted: #5c675b;
        --crt-amber: #8b622d;
        --crt-active: #e7d8bc;
        --crt-green: #396044;
        --crt-plugin: #245f5a;
        --crt-warning: #982d25;
        --crt-grid: #8f826524;
        --crt-glow: rgb(139 98 45 / 14%);
        display: grid;
        gap: 10px;
        min-inline-size: 0;
        color: var(--crt-text);
        font: 13px/1.5 var(--ds-font-family-code), monospace;
      }

      body[data-ds-dark-theme] [data-agents3-presets] {
        --crt-bg: #0b0e0e;
        --crt-panel: #101615;
        --crt-card: #171d19;
        --crt-border: #4a4d3e;
        --crt-wire: #a19772;
        --crt-text: #eae2cc;
        --crt-muted: #b6b39f;
        --crt-amber: #f0bf6e;
        --crt-active: #302619;
        --crt-green: #9bcdb6;
        --crt-plugin: #8cdbd3;
        --crt-warning: #ef957a;
        --crt-grid: #aab39419;
        --crt-glow: #d9913620;
      }

      [data-agents3-presets] :is(h2, h3, h4, h5, p) { margin: 0; }
      [data-agents3-presets] p { color: var(--crt-muted); overflow-wrap: anywhere; }
      [data-agents3-presets] [role="alert"] { color: var(--crt-warning); }
      [data-agents3-presets] [hidden] { display: none !important; }

      .agents3-presets-heading, .agents3-preset-command-strip {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 7px 14px;
        min-inline-size: 0;
      }

      .agents3-presets-heading {
        padding: 7px 10px;
        border: 1px solid var(--crt-border);
        background: var(--crt-panel);
      }

      [data-agents3-presets] .agents3-presets-heading h2 {
        flex: 0 0 auto;
        color: var(--crt-amber);
        font: 600 16px/1.3 var(--ds-font-family-code), monospace;
      }

      .agents3-preset-grid {
        display: flex;
        flex: 1 1 38rem;
        flex-wrap: wrap;
        gap: 5px;
        min-inline-size: 0;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .agents3-preset-grid li { display: flex; min-inline-size: 0; max-inline-size: 100%; }
      [data-agents3-preset], .agents3-preset-action, .agents3-preset-node {
        box-sizing: border-box;
        min-inline-size: 0;
        max-inline-size: 100%;
        border: 1px solid var(--crt-border);
        border-radius: 0;
        background: var(--crt-panel);
        color: var(--crt-text);
        text-align: start;
        overflow-wrap: anywhere;
        font: inherit;
      }

      [data-agents3-preset] {
        display: grid;
        align-content: center;
        gap: 1px;
        min-block-size: 34px;
        min-inline-size: min(70px, 100%);
        padding: 4px 9px;
        line-height: 1.2;
      }

      [data-agents3-preset] strong { font-size: 12px; font-weight: 600; }
      [data-agents3-preset] small { color: var(--crt-muted); font-size: 10px; }
      [data-agents3-preset][aria-pressed="true"], .agents3-preset-node[aria-expanded="true"] {
        color: var(--crt-amber);
        background: var(--crt-active);
        border-color: var(--crt-amber);
        box-shadow: inset 0 0 8px var(--crt-glow), 0 0 8px var(--crt-glow);
      }

      [data-agents3-preset] [data-status="warning"], .agents3-preset-node[data-inactive] small { color: var(--crt-warning); }
      .agents3-preset-action { padding: 4px 8px; color: var(--crt-amber); font-size: 12px; }
      .agents3-preset-save:not(:disabled) { background: var(--crt-active); border-color: var(--crt-amber); }
      :is([data-agents3-preset], .agents3-preset-action, button.agents3-preset-node) { cursor: pointer; }
      :is([data-agents3-preset], .agents3-preset-action, button.agents3-preset-node):hover:not(:disabled) { border-color: var(--crt-amber); }
      [data-agents3-presets] button:disabled { cursor: default; opacity: .53; }
      [data-agents3-presets] :is(button, pre, summary, input, textarea, select):focus-visible { outline: 2px solid var(--crt-amber); outline-offset: 2px; }

      #agents3-preset-details, .agents3-preset-composition, .agents3-preset-editor { display: grid; min-inline-size: 0; gap: 11px; }
      .agents3-preset-command-strip { justify-content: space-between; padding-block-end: 7px; border-block-end: 1px solid var(--crt-border); }
      .agents3-preset-editor-fields, .agents3-preset-value-group { min-inline-size: 0; margin: 0; }
      .agents3-preset-editor-fields { display: grid; gap: 15px; border: 0; padding: 4px 0 0; }

      .agents3-preset-board {
        position: relative;
        min-inline-size: 0;
        padding: 0 9px 9px;
        border: 1px solid var(--crt-border);
        background: radial-gradient(circle, var(--crt-grid) .65px, transparent .85px) 1px 1px / 7px 7px, var(--crt-bg);
      }

      .agents3-preset-branch[data-branch="section"] > .agents3-preset-anchor { justify-content: start; }
      .agents3-preset-branch[data-branch="section"] > .agents3-preset-anchor > h4 {
        margin-top: -.68em;
        padding: 0 6px;
        background: var(--crt-bg);
        color: var(--crt-amber);
        font: 600 13px/1.3 var(--ds-font-family-code), monospace;
      }

      .agents3-preset-board > p { padding: 5px 5px 1px; }
      .agents3-preset-children > li:has(> [data-plugin-group]) { grid-column: 1 / -1; }

      .agents3-preset-branch { position: relative; min-inline-size: 0; }
      .agents3-preset-anchor { position: relative; z-index: 1; display: flex; justify-content: center; min-inline-size: 0; }
      .agents3-preset-node {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        align-items: baseline;
        gap: 2px 7px;
        min-block-size: 30px;
        padding: 4px 9px;
        background: var(--crt-card);
      }

      .agents3-preset-node > code { color: inherit; font-weight: 600; }
      .agents3-preset-node[data-node="plugin"] > code, .agents3-preset-module { color: var(--crt-plugin); }
      .agents3-preset-node > small { color: var(--crt-muted); font-size: 10px; }
      .agents3-preset-node[data-inactive] { color: var(--crt-muted); }
      .agents3-preset-children {
        position: relative;
        z-index: 1;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--crt-node-min, 164px)), 1fr));
        gap: 18px 8px;
        align-items: start;
        min-inline-size: 0;
        padding: 18px 10px 0;
        margin: 0;
        list-style: none;
      }

      .agents3-preset-children[data-layout="section"] { --crt-node-min: 176px; }
      .agents3-preset-children > li { min-inline-size: 0; }

      .agents3-preset-wires { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
      .agents3-preset-wires > span { position: absolute; }
      .agents3-preset-wires [data-axis="x"] {
        height: 4px;
        background: radial-gradient(circle, var(--crt-wire) .85px, transparent 1px) left center / 5px 4px repeat-x;
      }

      .agents3-preset-wires [data-axis="y"] {
        width: 4px;
        background: radial-gradient(circle, var(--crt-wire) .85px, transparent 1px) center top / 4px 5px repeat-y;
      }

      .agents3-preset-plugin { border: 1px solid var(--crt-border); min-inline-size: 0; background: var(--crt-panel); }
      .agents3-preset-plugin > summary { padding: 6px 8px; cursor: pointer; color: var(--crt-amber); overflow-wrap: anywhere; }
      .agents3-preset-plugin[open] > summary { background: var(--crt-active); }
      .agents3-preset-plugin-body {
        display: grid;
        gap: 7px;
        min-inline-size: 0;
        margin-block-start: 6px;
        padding: 7px 8px 9px;
        border: 1px solid var(--crt-border);
        background: var(--crt-panel);
      }

      .agents3-preset-plugin > .agents3-preset-plugin-body { margin: 0; border-width: 1px 0 0; }
      .agents3-preset-plugin-section { display: grid; min-inline-size: 0; gap: 6px; }
      .agents3-preset-plugin-section > h5 { padding-block-start: 6px; border-block-start: 1px solid var(--crt-border); font-size: 13px; }
      [data-agents3-presets] .agents3-preset-plugin-description { color: var(--crt-text); }
      .agents3-preset-sources { display: grid; min-inline-size: 0; gap: 5px; }
      .agents3-preset-sources > label { display: grid; gap: 4px; color: var(--crt-muted); }
      .agents3-preset-sources > pre {
        min-inline-size: 0;
        max-block-size: 22rem;
        overflow: auto;
        margin: 0;
        padding: 8px;
        border: 1px solid var(--crt-border);
        background: var(--crt-bg);
        color: var(--crt-text);
        font: inherit;
        tab-size: 2;
      }
      .agents3-preset-parameter-body { display: grid; gap: 6px; padding: 7px 8px; border-top: 1px solid var(--crt-border); }
      .agents3-preset-profile-skills { margin-top: 8px; }
      .agents3-preset-capabilities {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        padding: 0;
        margin: 4px 0 0;
        list-style: none;
      }
      .agents3-preset-capabilities li {
        display: grid;
        gap: 2px;
        min-inline-size: 0;
        max-inline-size: 100%;
        padding: 3px 6px;
        border: 1px solid var(--crt-border);
        color: var(--crt-green);
        overflow-wrap: anywhere;
      }
      .agents3-preset-capabilities li small { color: var(--crt-muted); }
      .agents3-preset-documented-fields { display: grid; gap: 4px; }
      .agents3-preset-parameter > summary { line-height: 1.45; }
      .agents3-preset-parameter > summary :is(code, small) { margin-inline-start: 7px; overflow-wrap: anywhere; }
      .agents3-preset-parameter > summary > code { color: var(--crt-text); }
      .agents3-preset-parameter > summary > small { color: var(--crt-muted); }
      .agents3-preset-edit-actions, .agents3-preset-fields-add { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; min-inline-size: 0; }
      .agents3-preset-edit-actions > small { color: var(--crt-muted); }
      .agents3-preset-fields-add :is(input, select) { flex: 1 1 9rem; min-inline-size: 0; }
      .agents3-preset-editor :is(input:not([type="checkbox"]), textarea, select) {
        box-sizing: border-box;
        max-inline-size: 100%;
        padding: 5px 7px;
        border: 1px solid var(--crt-border);
        border-radius: 0;
        background: var(--crt-bg);
        color: var(--crt-text);
        font: 12px/1.4 var(--ds-font-family-code), monospace;
      }

      .agents3-preset-editor textarea { resize: vertical; }
      .agents3-preset-field { display: flex; flex-wrap: wrap; gap: 5px; align-items: end; }
      .agents3-preset-field > label { display: grid; flex: 1 1 12rem; min-inline-size: 0; gap: 4px; }
      .agents3-preset-field > label:has(input[type="checkbox"]) { display: flex; align-items: center; }
      .agents3-preset-field > label > span, .agents3-preset-value-group > legend { color: var(--crt-muted); font-size: 12px; }
      .agents3-preset-field > small { flex: 1 1 100%; }
      .agents3-preset-field code { overflow-wrap: anywhere; }
      .agents3-preset-value-group { display: grid; gap: 6px; padding: 6px 7px; border: 1px solid var(--crt-border); }
      .agents3-preset-value-group > button { justify-self: start; }
      .agents3-subagent-default { display: grid; gap: 4px; color: var(--crt-muted); }
      .agents3-subagent-allowlist { display: flex; flex-wrap: wrap; gap: 5px 10px; min-inline-size: 0; margin: 0; padding: 0; border: 0; }
      .agents3-subagent-allowlist > label { display: flex; gap: 4px; align-items: center; }
      .agents3-subagent-allowlist > legend { padding: 0; margin-block-end: 4px; color: var(--crt-muted); }

      .agents3-preset-help > p, .agents3-preset-panel { padding: 8px 10px; }
      .agents3-preset-panel > h4 { color: var(--crt-amber); }
      .agents3-preset-panel-body { margin-block-start: 5px; overflow-wrap: anywhere; }
      .agents3-preset-example { display: grid; gap: 4px; margin-block-start: 8px; padding: 6px 8px; border-inline-start: 1px solid var(--crt-amber); }
      .agents3-preset-example blockquote { margin: 0; color: var(--crt-text); }
      .agents3-preset-example + p { margin-block-start: 8px; }
      .agents3-preset-yaml { border: 1px solid var(--crt-border); background: var(--crt-panel); }
      .agents3-preset-yaml-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        border-block-end: 1px solid var(--crt-border);
        font-size: 12px;
      }
      .agents3-preset-yaml pre {
        overflow: auto;
        max-block-size: max(260px, 65vh);
        margin: 0;
        padding: 10px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        tab-size: 2;
        color: var(--crt-text);
        font: 12px/1.55 var(--ds-font-family-code), monospace;
      }
    `

    function apply(ctx) {
      ctx.effect(() => {
        const sheet = document.createElement('style')
        sheet.dataset.plugin = 'agents3-preset-editor'
        sheet.textContent = styles
        document.head.append(sheet)
        return () => sheet.remove()
      })

      const slot = 'settings.section'
      const id = 'agent-presets'
      const t = ctx.locale.bind('settings.agentPreset')
      const readPreset = presetId => ctx.remote.agentPresets.read(presetId)
      // The profile document is the same file the stock settings header opens;
      // its action now lives beside the preset YAML, the only place preset
      // configuration is shown.
      const openProfile = () => ctx.remote.settings.openSettingsDocument()
      const readWorkspace = () => {
        try {
          const sessionId = JSON.parse(localStorage.getItem('dsh.sessions.current') ?? '{}').sessionId
          const items = ctx.workspaces?.list?.getSnapshot?.().items ?? []
          return items.find(item => item.sessionIds?.includes(sessionId))?.path ?? ''
        } catch { return '' }
      }
      const subscribeLocale = listener => ctx.locale.subscribe(listener)
      const language = () => ctx.locale.getSnapshot().active
      function Section(props) {
        return h(PresetPage, { ...props, readPreset, readWorkspace, openProfile, t, language: useSyncExternalStore(subscribeLocale, language) })
      }

      ctx.slots.inject(slot, () => {
        let native
        let disposeOverride
        const sync = () => {
          const current = ctx.slots.entries(slot).find(entry => entry.options.id === id
            && (entry.options.priority ?? 0) === 0 && entry.inject)
          if (current === native) return
          native = current
          disposeOverride?.()
          disposeOverride = current && ctx.slots.register({
            name: slot, id, priority: -10, order: current.options.order, label: current.options.label,
            locale: current.locale, inject: current.inject,
          }, Section)
        }
        const unsubscribe = ctx.slots.subscribe(slot, sync)
        sync()
        return () => {
          unsubscribe()
          disposeOverride?.()
        }
      })
    }

    return { name: 'agents3-preset-editor', inject: ['slots', 'locale', 'remote', 'remote.agentPresets', 'remote.settings', 'workspaces'], apply }
  },
})

# Design

## Overview

`speclevel` — один npm-пакет на ESM без зависимостей, работающий на встроенных модулях Node ≥ 20. Ключевое архитектурное решение: проверка спеки — это чистая функция над текстом файлов, отделённая от файловой системы и от вывода. Чекеры принимают строки и возвращают находки; команды читают диск, склеивают находки в отчёт и рендерят его в `text` или `json`. Поэтому каждую проверку можно протестировать без временного каталога, а одинаковый вход даёт побайтово одинаковый отчёт.

Второе решение: **каталог кодов находок — единственный источник правды**. Чекеры не пишут ни одного кода и ни одного уровня литералом, а берут их из `src/findings.js`. Тест `test/fixtures.test.js` обходит каталог и требует, чтобы у каждого кода была фикстура, которая его порождает. Так порт эталонного `check-spec.mjs` не теряет ни одного класса находок незамеченным.

## Architecture

```
speclevel/
├── package.json                 # ESM, bin, files, engines, без зависимостей
├── bin/speclevel.js             # shebang-обёртка, единственная точка входа пакета
├── src/
│   ├── cli.js                   # разбор argv, диспетчер команд, --help/--version
│   ├── exit.js                  # константы и таблица кодов возврата
│   ├── version.js               # чтение semver из package.json
│   ├── findings.js              # каталог кодов, конструктор находки, отчёт
│   ├── config.js                # .speclevel/config.json: чтение, валидация, дефолты
│   ├── fs-utils.js              # exists, readText, writeAtomic, isNonEmptyDir
│   ├── commands/
│   │   ├── init.js
│   │   ├── new.js
│   │   └── check.js
│   ├── checker/
│   │   ├── index.js             # оркестратор: спека -> отчёт
│   │   ├── discover.js          # поиск каталогов спек
│   │   ├── requirements.js
│   │   ├── tasks.js
│   │   ├── graph.js
│   │   ├── design.js
│   │   └── checklists.js
│   ├── render/
│   │   ├── text.js
│   │   └── json.js
│   └── agents/
│       └── conventions.js       # таблица «агент -> файл инструкций + каталог скиллов»
├── assets/
│   ├── templates/{requirements,design,tasks}.md
│   └── skills/{opencode,claude,codex}/speclevel/SKILL.md
├── test/                        # node:test
│   ├── fixtures/<case>/         # намеренно сломанные спеки
│   └── *.test.js
├── examples/todo-cli/           # спека + код + DEVIATIONS.md
└── .github/workflows/ci.yml
```

Границы модулей:

- `src/checker/*` не знает про `process`, `console` и файловую систему. На вход — тексты и имена файлов, на выход — массив находок.
- `src/commands/*` единственные, кто читает и пишет диск; они же выбирают код возврата.
- `src/render/*` не решает, падать ли процессу; они получают готовый отчёт и возвращают строку.
- `src/agents/conventions.js` — данные, а не логика: правка конвенции не требует правки команды.

## Contracts

Каждый блок ниже — контракт одной команды: запрос, ответ и полный список кодов ошибок с условием, которое их порождает. Контракт считается исполненным, если таблица `Errors` содержит колонки `Code`, `Condition` и `Exit`.

### Contract: `speclevel init`

**Request**

| Поле | Тип | Обязательно | По умолчанию | Значение |
| --- | --- | --- | --- | --- |
| `--agent` | `auto\|opencode\|claude\|codex\|all\|none` | нет | `auto` | Какие конвенции разложить |
| `--dir` | путь | нет | `.` | Корень проекта |
| `--force` | флаг | нет | выключен | Перезаписать отличающиеся файлы |
| `--dry-run` | флаг | нет | выключен | Ничего не писать, вывести план |
| `--json` | флаг | нет | выключен | Машиночитаемый отчёт вместо текста |

**Response**

Пишет `.speclevel/config.json`, `.speclevel/templates/{requirements,design,tasks}.md` и файлы выбранных конвенций. Каждый планируемый файл получает статус `created`, `unchanged`, `replaced` или `skipped`. Код возврата 0, если ни один файл не завершился ошибкой; 2 — при ошибке использования, конфига или ввода-вывода.

`--dry-run` печатает те же статусы, но с префиксом `plan:` и не трогает диск. Перезапись `skipped`-файла возможна только с `--force`; сам по себе `skipped` код возврата не меняет.

**Errors**

| Code | Condition | Exit |
| --- | --- | --- |
| `E_USAGE` | Неизвестное значение `--agent`, неизвестный флаг или лишний позиционный аргумент | 2 |
| `E_CONFIG` | Существующий `.speclevel/config.json` не парсится как JSON или не соответствует форме `Config` | 2 |
| `E_IO` | Ошибка чтения или записи: `EACCES`, `ENOSPC`, `EISDIR`, путь занят файлом | 2 |
| `E_NODE_VERSION` | Старшая версия Node ниже 20 | 2 |
| `E_INTERNAL` | Необработанное исключение в любой точке команды | 2 |

### Contract: `speclevel new`

**Request**

| Поле | Тип | Обязательно | По умолчанию | Значение |
| --- | --- | --- | --- | --- |
| `<name>` | строка | да | — | Slug спеки: `^[a-z0-9][a-z0-9-]{0,63}$` |
| `--dir` | путь | нет | `.` | Корень проекта |
| `--specs-dir` | путь | нет | из конфига, иначе `specs` | Каталог спек относительно `--dir` |
| `--force` | флаг | нет | выключен | Писать в непустой целевой каталог |
| `--json` | флаг | нет | выключен | Машиночитаемый отчёт вместо текста |

**Response**

Создаёт `<specsDir>/<name>/` и три файла из шаблонов. Источник шаблонов: `<dir>/.speclevel/templates/*.md`, если все три файла существуют, иначе встроенные `assets/templates/*.md`. Подстановка одноразовая: `{{name}}` → slug, `{{date}}` → `YYYY-MM-DD`; любой другой токен `{{...}}` остаётся как есть. Код возврата 0 при создании.

**Errors**

| Code | Condition | Exit |
| --- | --- | --- |
| `E_BAD_NAME` | Имя не соответствует slug-шаблону, включая `..`, `/`, `\`, ведущий дефис, пустую строку | 2 |
| `E_SPEC_EXISTS` | Целевой каталог содержит хотя бы один из трёх файлов спеки и `--force` не передан | 1 |
| `E_USAGE` | Отсутствует `<name>`, неизвестный флаг или лишний позиционный аргумент | 2 |
| `E_CONFIG` | `.speclevel/config.json` не парсится или задаёт нестроковый `specsDir` | 2 |
| `E_IO` | Ошибка чтения шаблона или записи файла | 2 |
| `E_NODE_VERSION` | Старшая версия Node ниже 20 | 2 |
| `E_INTERNAL` | Необработанное исключение | 2 |

Гарантия безопасности: `<name>` валидируется до любой операции с путём, поэтому запись вне `<specsDir>` невозможна по построению.

### Contract: `speclevel check`

**Request**

| Поле | Тип | Обязательно | По умолчанию | Значение |
| --- | --- | --- | --- | --- |
| `[path]` | путь | нет | все спеки под `specsDir` | Каталог спеки; если передан файл — берётся его каталог |
| `--specs-dir` | путь | нет | из конфига, иначе `specs` | Каталог спек для режима «все» |
| `--json` | флаг | нет | выключен | Единственный JSON-объект в stdout |
| `--fail-on` | `critical\|warn\|none` | нет | `critical` | Порог, при котором код возврата 1 |
| `--no-color` | флаг | нет | выключен | Отключить ANSI-цвета в тексте |

**Response**

Текст: для каждой спеки блок, затем находки, сгруппированные по уровню, каждая строкой `<file>:<line> <CODE> <message>`, и итоговая строка `<specs> specs, <critical> critical, <warn> warn, <info> info`. JSON: ровно один объект формы `Report` и ничего больше в stdout; диагностика — только в stderr.

Порядок детерминирован: спеки по пути по возрастанию, находки по файлу, затем по номеру строки, затем по коду. В отчёте нет времени генерации, абсолютных путей и случайных значений.

**Errors**

| Code | Condition | Exit |
| --- | --- | --- |
| `-` | Находок уровня, заданного `--fail-on`, нет | 0 |
| `-` | Есть хотя бы одна находка уровня `warn` или `critical` при `--fail-on=warn`, либо `critical` при `--fail-on=critical` | 1 |
| `E_NOT_FOUND` | Переданный `path` или `specsDir` не существует | 2 |
| `E_NOT_DIR` | `path` существует, но это не каталог | 2 |
| `E_USAGE` | Неизвестный флаг или неизвестное значение `--fail-on` | 2 |
| `E_CONFIG` | `.speclevel/config.json` не парсится или задаёт нестроковый `specsDir` | 2 |
| `E_IO` | Ошибка чтения файла спеки | 2 |
| `E_NODE_VERSION` | Старшая версия Node ниже 20 | 2 |
| `E_INTERNAL` | Необработанное исключение | 2 |

`--fail-on=none` означает «показывать находки, но не падать»: код возврата 0, если не было ошибки выполнения.

### Contract: `speclevel --version` и `speclevel --help`

**Request**

| Поле | Тип | Обязательно | По умолчанию | Значение |
| --- | --- | --- | --- | --- |
| `--version` | флаг | нет | — | Напечатать semver из `package.json` |
| `--help` | флаг | нет | — | Напечатать команды и глобальные флаги |

**Response**

`--version` печатает одну строку semver в stdout и завершается кодом 0. `--help` печатает список `init`, `new`, `check` с однострочным описанием каждого и завершается кодом 0. Оба флага обрабатываются до проверки версии Node и до любых операций с диском.

**Errors**

| Code | Condition | Exit |
| --- | --- | --- |
| `E_USAGE` | Команда не распознана, либо после команды передан неизвестный флаг | 2 |
| `E_NODE_VERSION` | Старшая версия Node ниже 20 | 2 |

## Components and Interfaces

```js
// src/findings.js
/** @typedef {'critical'|'warn'|'info'} Severity */
/** @typedef {{code:string, severity:Severity, file:string, line:number|null, message:string}} Finding */
/** @typedef {{code:string, severity:Severity, category:string, condition:string}} CatalogueEntry */
export const CATALOGUE;                       // CatalogueEntry[]
export function makeFinding(code, file, line, message);   // Finding, severity из CATALOGUE
export function createReport();               // { tool, version, checked: [], summary }
export function addSpecResult(report, specPath, findings);
export function sortReport(report);            // детерминированный порядок
export function summarize(report);             // {specs, critical, warn, info}

// src/checker/requirements.js
export function checkRequirements({ text, file });        // Finding[]

// src/checker/tasks.js
export function checkTasks({ text, requirementIds, file }); // { findings, tasks: Map, taskOrder: string[] }

// src/checker/graph.js
export function checkGraph({ lines, tasks, taskOrder, file }); // Finding[]

// src/checker/design.js
export function checkDesign({ text, file, exists });      // Finding[]

// src/checker/checklists.js
export function checkChecklists({ dirEntries, file });    // Finding[]

// src/checker/discover.js
export function discoverSpecs({ cwd, specsDir, target }); // { specs: string[] } | throws { code }

// src/checker/index.js
export function checkSpec({ specDir });                   // Finding[]
export function runCheck({ cwd, specsDir, target, failOn }); // { report, exitCode }

// src/render/text.js
export function renderText(report, { color });            // string
// src/render/json.js
export function renderJson(report);                        // string (JSON.stringify, 2 пробела)

// src/commands/init.js
export function runInit({ cwd, agent, force, dryRun, json });  // { actions, exitCode }
// src/commands/new.js
export function runNew({ cwd, name, specsDir, force, json });  // { created, exitCode }
// src/commands/check.js
export function runCheckCommand({ cwd, target, specsDir, json, failOn, color }); // { stdout, exitCode }

// src/config.js
export function readConfig(cwd);                          // Config (дефолты при отсутствии)
export function writeConfig(cwd, config);                 // void
export function resolveSpecsDir({ cwd, flag, config });    // string
export function resolveTemplates(cwd);                    // { dir: string, source: 'project'|'bundled' }

// src/agents/conventions.js
export const AGENTS;                                      // AgentConvention[]
export function resolveConventions({ cwd, agent });       // AgentConvention[]
export function upsertManagedBlock(existingText, payload);// string
```

Контракт чекеров жёсткий: на вход только строки и имена файлов, на выход только `Finding[]`. Никакой чекер не бросает исключение на плохом входе — плохой вход и есть находка.

## Data Models

```js
// Finding — единица результата проверки
{
  code: "TASK_DUP_NUMBER",   // код из CATALOGUE
  severity: "critical",       // берётся из CATALOGUE, не из вызова
  file: "tasks.md",           // имя файла относительно каталога спеки
  line: 23,                   // 1-based; null для находок уровня «нет файла»
  message: "номер задачи 3 повторяется..." // без перевода строки
}

// Report
{
  tool: "speclevel",
  version: "0.1.0",
  ok: false,
  checked: [
    { spec: "specs/store-admin", findings: [ /* Finding[] в детерминированном порядке */ ] }
  ],
  summary: { specs: 1, critical: 2, warn: 3, info: 4 }
}

// Config — .speclevel/config.json
{ version: 1, specsDir: "specs", agents: ["opencode"] }

// Graph — JSON из ## Task Dependency Graph
{
  waves: [ { id: 0, tasks: ["1","2"], dependsOn: [0] } ],
  after: { "9": ["8"] }
}

// AgentConvention
{
  id: "opencode",
  instructionsFile: "AGENTS.md",
  skillsDir: ".opencode/skills",
  skillName: "speclevel"
}

// TemplateSet
{ requirements: string, design: string, tasks: string, source: "project"|"bundled" }
```

Инварианты данных:

- `severity` находки всегда совпадает с уровнем её кода в `CATALOGUE`; расхождение — дефект, который ловит `test/findings.test.js`.
- `Report.checked` отсортирован по `spec`; `findings` — по `(file, line, code)`.
- `Config.specsDir` — строка без ведущего `./` и без `..`; проверяется при чтении.
- `Graph.waves[].id` уникален, `tasks` — массив строк, даже если в JSON были числа.
- Числа задач и требования сравниваются как строки: `"10"` не равно `"1"`, а `"1.10"` не равно `"1.1"`.

## Error Handling

Ошибки делятся на два семейства, и они никогда не смешиваются.

**Ошибки выполнения** — команда не смогла сделать запрошенное. Печатаются в stderr строкой `<CODE>: <человеческое описание>`, процесс завершается кодом 2 (кроме `E_SPEC_EXISTS` — код 1, потому что это не поломка, а отказ перезаписывать чужую работу).

**Находки проверки** — запрошенное выполнено, спека не прошла. Печатаются в stdout, код возврата зависит от `--fail-on`.

| Code | Severity | Condition |
| --- | --- | --- |
| `SPEC_EMPTY` | warn | Каталог не содержит ни одного из трёх файлов спеки |
| `REQ_FILE_MISSING` | warn | `requirements.md` отсутствует |
| `REQ_NO_SCOPE` | warn | Нет строки `Scope:` |
| `REQ_NO_NON_GOALS` | warn | Нет секции `## Non-Goals` |
| `REQ_NO_GRILLING` | warn | Нет секции `## Decisions from grilling` |
| `REQ_PLACEHOLDER` | critical | Строка содержит `NEEDS CLARIFICATION`, `TBD`, `TODO`, `FIXME` или `???` |
| `REQ_VAGUE_TERM` | info | Строка содержит оценочное прилагательное и не содержит цифры |
| `REQ_NONE_FOUND` | warn | Ни одного заголовка `### Requirement N:` |
| `REQ_NO_AC` | critical | У требования нет ни одного пронумерованного пункта в `#### Acceptance Criteria` |
| `TASK_NO_TASKS` | warn | Ни одной задачи формата `- [ ] N. Заголовок` |
| `TASK_DUP_NUMBER` | critical | Номер задачи повторяется |
| `TASK_MALFORMED_CHECKBOX` | warn | Чекбокс не соответствует формату задачи |
| `TASK_NO_REQUIREMENTS_REF` | warn | У задачи нет `_Requirements:` с хотя бы одним идентификатором |
| `TASK_UNKNOWN_REQUIREMENT` | critical | Ссылка на требование, которого нет в `requirements.md` |
| `TASK_NUMBER_GAP` | critical | В нумерации задач пропуск |
| `TASK_STATUS` | info | Счётчики статусов задач |
| `TASK_IN_PROGRESS` | warn | Есть задачи в статусе `[~]` |
| `COVERAGE_UNCOVERED_REQUIREMENT` | warn | Требование не упомянуто ни в одной задаче |
| `GRAPH_NO_HEADING` | warn | Нет секции `## Task Dependency Graph` |
| `GRAPH_NO_JSON` | critical | После заголовка нет JSON-объекта |
| `GRAPH_UNCLOSED_JSON` | critical | Фигурные скобки не сходятся |
| `GRAPH_INVALID_JSON` | critical | JSON не парсится |
| `GRAPH_UNKNOWN_TASK` | critical | Волна ссылается на несуществующую задачу |
| `GRAPH_TASK_IN_MULTIPLE_WAVES` | critical | Задача присутствует в двух волнах |
| `GRAPH_TASK_UNASSIGNED` | warn | Задача не упомянута ни в одной волне |
| `GRAPH_BLOCK_ORDER` | warn | Порядок блоков задач расходится с порядком волн |
| `GRAPH_AFTER_NOT_OBJECT` | critical | `after` не объект |
| `GRAPH_AFTER_NOT_ARRAY` | critical | Значение `after.<task>` не массив |
| `GRAPH_AFTER_UNKNOWN_TASK` | critical | `after` называет несуществующую задачу |
| `GRAPH_AFTER_SELF` | critical | Задача объявлена после самой себя |
| `GRAPH_AFTER_CONTRADICTS_WAVES` | critical | `after`-ребро противоречит порядку волн |
| `GRAPH_AFTER_CYCLE` | critical | Цикл в `after`-рёбрах |
| `GRAPH_AFTER_REDUNDANT` | info | `after`-ребро уже следует из порядка волн |
| `GRAPH_WAVE_UNKNOWN_DEPENDS_ON` | warn | `dependsOn` называет волну, которой нет в файле |
| `GRAPH_WAVE_CYCLE` | critical | Цикл между волнами |
| `DESIGN_FILE_MISSING` | info | `design.md` отсутствует |
| `DESIGN_NO_CONTRACTS` | warn | Нет секции `## Contracts` |
| `DESIGN_CONTRACT_EMPTY` | warn | Секция `## Contracts` без блоков `### Contract:` |
| `DESIGN_CONTRACT_NO_ERRORS` | warn | В блоке контракта нет таблицы кодов ошибок |
| `DESIGN_ERRORS_TABLE` | warn | В таблице кодов ошибок нет колонок `Code`, `Condition`, `Exit` |
| `DESIGN_NO_VERIFICATION` | warn | Нет секции `## Verification` |
| `DESIGN_VERIFICATION_EMPTY` | warn | В `## Verification` нет fenced-блока с командой |
| `CHECKLIST_OPEN_ITEMS` | warn | В `checklists/*.md` есть непомеченные пункты `CHK` |
| `CHECKLIST_ALL_DONE` | info | Все пункты чеклиста отмечены |

Правило уровней: `critical` ставится только там, где ломается машиночитаемый контракт спеки (дубль, пропуск, неизвестная ссылка, битый JSON, цикл). Прозаические дефекты — `warn`, а советы — `info`. Это правило одинаково для порта и для новых проверок `design.md`.

Порт обязан сохранить уровни эталонного `check-spec.mjs`: покрытие требования там `warn`, и в `speclevel` оно тоже `warn`. Поэтому фикстура на код возврата 1 берёт находку уровня `critical` (дубль номера), а не покрытие.

## Correctness Properties

### Property 1: Детерминизм отчёта

Два прогона `speclevel check --json` на неизменном дереве дают побайтово одинаковый stdout. В отчёте нет времени, имени машины и абсолютных путей.

**Validates: Requirements 8.3**

### Property 2: Паритет с портом

Для каждой фикстуры из `test/fixtures/parity/` множество пар `(severity, line)` находок `speclevel check` совпадает с множеством находок эталонного `check-spec.mjs` на том же входе для перенесённых классов.

**Validates: Requirements 4.1, 4.2, 4.3, 4.5, 4.6, 5.1, 5.2, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9**

### Property 3: Соответствие кодов возврата

Для любого отчёта код возврата равен 0 тогда и только тогда, когда нет находок уровня, заданного `--fail-on`; равен 1 при наличии такой находки; равен 2 только при ошибке выполнения.

**Validates: Requirements 1.5, 8.5**

### Property 4: Идемпотентность `init`

Повторный запуск `init` без `--force` на неизменном дереве не меняет ни одного байта и сообщает для каждого файла `unchanged` или `skipped`.

**Validates: Requirements 2.5, 2.6, 9.4**

### Property 5: Безопасность пути

Ни одна команда не пишет и не читает файл за пределами `<dir>` и `<specsDir>` при любом аргументе `name`, включая `..`, абсолютный путь и разделители.

**Validates: Requirements 3.2**

### Property 6: Полнота каталога находок

Каждый код из `CATALOGUE` порождается хотя бы одной фикстурой, и ни один чекер не возвращает код, которого нет в каталоге.

**Validates: Requirements 8.6**

## Testing Strategy

Все тесты — встроенный `node:test` с `node:assert/strict`, запуск `node --test --test-concurrency=4`. Внешних тестовых библиотек нет, как и зависимостей вообще.

| Уровень | Файлы | Что доказывает |
| --- | --- | --- |
| Юнит | `test/findings.test.js`, `test/render.test.js` | Уровень берётся из каталога, порядок детерминирован, JSON-форма отчёта |
| Чекеры | `test/checker/*.test.js` | Каждая находка на строке ожидаемого номера, отсутствие ложных срабатываний на чистой спеке |
| Фикстуры | `test/fixtures.test.js` | Полнота каталога, паритет с портом, каждая фикстура даёт ожидаемый набор кодов |
| Команды | `test/commands/*.test.js`, `test/agents.test.js`, `test/config.test.js` | Запись файлов, идемпотентность, managed block, шаблоны, конфиг |
| Сквозные | `test/e2e.test.js` | `init` → `new` → `check` зелёный; ломающая правка → код 1 с адресом строки; код возврата 2 на ошибке использования |
| Упаковка | `test/packaging.test.js` | Ноль зависимостей, `engines.node`, состав `npm pack --dry-run`, только встроенные импорты |

Фикстуры живут каталогами: `test/fixtures/<case>/requirements.md` и рядом. Тест обходит каталог, прогоняет чекер и сравнивает множество кодов с ожидаемым списком в `test/fixtures/<case>/expected.json`. Один тест — один класс находки; границы перечислены явно (номер строки, дубль, пропуск, цикл, противоречие), без случайной генерации и без golden-файлов целых отчётов.

## Verification

Перед сдачей любой задачи воркер обязан прогнать ровно эти команды из корня репозитория и получить указанный результат.

```bash
npm test
node bin/speclevel.js check .opencode/specs --fail-on=critical
node bin/speclevel.js check examples/todo-cli/specs --fail-on=critical
node bin/speclevel.js init --dry-run --dir "$(mktemp -d)"
```

Ожидаемо: `npm test` завершается кодом 0 без упавших тестов; оба вызова `check` печатают итог с нулём `critical` и завершаются кодом 0; `init --dry-run` печатает план и не создаёт файлов. Любая красная строка — повод не сдавать задачу, а не переписать тест.

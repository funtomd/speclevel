# Implementation Plan: speclevel-mvp

Mode: stabilize

## Overview

План строится снизу вверх: сначала каркас пакета и примитивы (находка, отчёт, конфиг), затем четыре независимых чекера одной волной, затем их сборка в команду `check` вместе с фикстурным корпусом, затем команды раскладки, затем пример, README и CI. Восемнадцать задач, пять волн, максимум четыре параллельных воркера в волне. Задачи разных волн не делят ни одного файла; внутри волны файловые наборы не пересекаются.

## Tasks

- [ ] 1. Каркас пакета, точка входа и диспетчер CLI
  - Files: `package.json`, `bin/speclevel.js`, `src/cli.js`, `src/exit.js`, `src/version.js`, `test/cli.test.js`, `test/packaging.test.js`
  - ESM (`"type": "module"`), `bin: { "speclevel": "bin/speclevel.js" }`, `files: ["bin", "src", "assets"]`, `engines.node: ">=20"`, поля `dependencies` и `devDependencies` отсутствуют, `scripts.test` = `node --test --test-concurrency=4`.
  - `bin/speclevel.js` — только shebang и вызов `main` из `src/cli.js`; вся логика в `src/`.
  - `src/cli.js` — разбор `argv`, глобальные `--help` и `--version` до проверки версии Node, диспетчер `init\|new\|check`, неизвестная команда → `E_USAGE` в stderr и код 2.
  - `src/exit.js` — константы `OK=0`, `FINDINGS=1`, `ERROR=2` и таблица кодов ошибок из `design.md`; `src/version.js` — чтение semver из `package.json` через `node:fs`.
  - `test/packaging.test.js` — ноль зависимостей, `engines.node`, состав `npm pack --dry-run`, отсутствие импортов вне `node:`.
  - `_Type: backend_`
  - `_Requirements: 1.1, 1.2, 1.3, 1.4, 12.1, 12.2, 12.3_`
  - `_Tests: mvp_`

- [ ] 2. Модель находки, каталог кодов и рендереры отчёта
  - Files: `src/findings.js`, `src/render/text.js`, `src/render/json.js`, `test/findings.test.js`, `test/render.test.js`
  - `CATALOGUE` — массив записей `{code, severity, category, condition}`; ни один чекер позже не пишет уровень литералом, только `makeFinding(code, ...)`.
  - `createReport`, `addSpecResult`, `sortReport`, `summarize`: порядок `spec` → `file` → `line` → `code`; в отчёте нет времени генерации.
  - `renderText` — группы `CRITICAL|WARN|INFO`, строка `<file>:<line> <CODE> <message>`, итог `<specs> specs, <critical> critical, <warn> warn, <info> info`; ANSI-цвет только при `color === true`.
  - `renderJson` — `JSON.stringify(report, null, 2)` без дополнительных полей.
  - `_Type: backend_`
  - `_Requirements: 8.2, 8.3_`
  - `_Tests: mvp_`

- [ ] 3. Конфиг проекта и файловые помощники
  - Files: `src/config.js`, `src/fs-utils.js`, `test/config.test.js`
  - `readConfig(cwd)` возвращает дефолт `{version: 1, specsDir: "specs", agents: []}` при отсутствии файла; при невалидном JSON или нестроковом `specsDir` бросает `{code: "E_CONFIG"}`.
  - `resolveSpecsDir({cwd, flag, config})` — приоритет `--specs-dir` → конфиг → `specs`; запрет `..` и абсолютного пути.
  - `resolveTemplates(cwd)` — `{dir, source}`: `.speclevel/templates/*.md` только если существуют все три файла, иначе `assets/templates` и `source: "bundled"`.
  - `fs-utils.js` — `readText`, `writeAtomic` (запись во временный файл + `rename`), `isNonEmptyDir`, `mkParent`.
  - `_Type: backend_`
  - `_Requirements: 2.1, 3.4_`
  - `_Tests: mvp_`

- [ ] 4. Чекер `requirements.md` (порт)
  - Files: `src/checker/requirements.js`, `test/checker/requirements.test.js`
  - Порт логики `parseRequirements` из эталонного `check-spec.mjs`: `REQ_FILE_MISSING`, `REQ_NO_SCOPE`, `REQ_NO_NON_GOALS`, `REQ_NO_GRILLING`, `REQ_PLACEHOLDER`, `REQ_VAGUE_TERM`, `REQ_NONE_FOUND`, `REQ_NO_AC`.
  - Список оценочных прилагательных и маркеров-заглушек переносится из эталона без сокращений.
  - Строки считаются с единицы; `line` попадает в каждую находку; оценочное прилагательное даёт не больше одной находки на строку.
  - Функция чистая: принимает `{text, file}`, возвращает `Finding[]`, не трогает диск и не бросает исключений.
  - `_Type: backend_`
  - `_Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_`
  - `_Tests: yes_`

- [ ] 5. Чекер `tasks.md`: нумерация, трассировка, покрытие (порт)
  - Files: `src/checker/tasks.js`, `test/checker/tasks.test.js`
  - Порт `parseTasks` в части нумерации и ссылок: `TASK_NO_TASKS`, `TASK_DUP_NUMBER`, `TASK_MALFORMED_CHECKBOX`, `TASK_NO_REQUIREMENTS_REF`, `TASK_UNKNOWN_REQUIREMENT`, `TASK_NUMBER_GAP`, `TASK_STATUS`, `TASK_IN_PROGRESS`, `COVERAGE_UNCOVERED_REQUIREMENT`.
  - Формат задачи — ровно `- [ ] N. Заголовок` с необязательным `*` после скобки; `_Requirements:` парсит идентификаторы вида `7.2` и `11.2a`.
  - Возвращает `{findings, tasks, taskOrder}` — карту задач и порядок блоков для чекера графа.
  - `_Type: backend_`
  - `_Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7_`
  - `_Tests: yes_`

- [ ] 6. Чекер графа волн
  - Files: `src/checker/graph.js`, `test/checker/graph.test.js`
  - Порт секции `## Task Dependency Graph`: извлечение JSON по балансу фигурных скобок, `GRAPH_NO_HEADING`, `GRAPH_NO_JSON`, `GRAPH_UNCLOSED_JSON`, `GRAPH_INVALID_JSON`, `GRAPH_UNKNOWN_TASK`, `GRAPH_TASK_IN_MULTIPLE_WAVES`, `GRAPH_TASK_UNASSIGNED`, `GRAPH_BLOCK_ORDER`.
  - `after`: `GRAPH_AFTER_NOT_OBJECT`, `GRAPH_AFTER_NOT_ARRAY`, `GRAPH_AFTER_UNKNOWN_TASK`, `GRAPH_AFTER_SELF`, `GRAPH_AFTER_CONTRADICTS_WAVES`, `GRAPH_AFTER_CYCLE`, `GRAPH_AFTER_REDUNDANT`.
  - `dependsOn`: `GRAPH_WAVE_UNKNOWN_DEPENDS_ON` (warn, не critical — волна может принадлежать другой спеке), `GRAPH_WAVE_CYCLE`.
  - Обход графа итеративный или с защитой от глубокой рекурсии; идентификаторы сравниваются как строки.
  - `_Type: backend_`
  - `_Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9_`
  - `_Tests: yes_`

- [ ] 7. Чекер `design.md`: контракты и раздел проверки
  - Files: `src/checker/design.js`, `test/checker/design.test.js`
  - `DESIGN_FILE_MISSING`, `DESIGN_NO_CONTRACTS`, `DESIGN_CONTRACT_EMPTY`, `DESIGN_CONTRACT_NO_ERRORS`, `DESIGN_ERRORS_TABLE`.
  - Секция `## Contracts` обрезается по следующему заголовку второго уровня; блок контракта начинается с `### Contract:`; таблица кодов ошибок — первая таблица в блоке, обязательные колонки `Code`, `Condition`, `Exit`.
  - `DESIGN_NO_VERIFICATION`, `DESIGN_VERIFICATION_EMPTY`: секция `## Verification` должна содержать fenced-блок с хотя бы одной непустой строкой.
  - `_Type: backend_`
  - `_Requirements: 7.1, 7.2, 7.3, 7.4_`
  - `_Tests: yes_`

- [ ] 8. Оркестратор проверки и команда `check`
  - Files: `src/checker/index.js`, `src/checker/discover.js`, `src/commands/check.js`, `src/checker/checklists.js`, `test/checker/index.test.js`
  - `discoverSpecs`: без `path` — все непосредственные подкаталоги `specsDir`, содержащие хотя бы один из трёх файлов; с `path` — этот каталог (если передан файл — его каталог); пустой каталог даёт `SPEC_EMPTY`.
  - `checkSpec` склеивает находки пяти чекеров в порядке файлов; `runCheck` применяет `--fail-on` и возвращает `{report, exitCode}`.
  - `src/commands/check.js` — единственное место, где читается диск для проверки; `E_NOT_FOUND`, `E_NOT_DIR`, `E_IO`; `--json` печатает ровно один объект.
  - `checklists.js` — `CHECKLIST_OPEN_ITEMS`, `CHECKLIST_ALL_DONE` из `checklists/*.md`.
  - `_Type: backend_`
  - `_Requirements: 1.5, 8.1, 8.4, 8.5_`
  - `_Tests: yes_`

- [ ] 9. Фикстурный корпус и паритет с портом
  - Files: `test/fixtures/**` (по каталогу на класс находки плюс `parity/`), `test/fixtures.test.js`
  - Минимум по одной фикстуре на каждый класс: дубль номера, пропуск номера, неизвестное требование, непокрытое требование, задача в двух волнах, цикл волн, цикл `after`, `after` против волн, порядок блоков, битый JSON, незакрытые скобки, контракт без ошибок, пустой `## Verification`.
  - Каждый каталог фикстуры содержит `expected.json` со списком ожидаемых кодов и номеров строк; тест сравнивает множества, а не текст сообщений.
  - `test/fixtures.test.js` обходит `CATALOGUE` и падает, если у кода нет порождающей фикстуры (`Property 6`), и сравнивает `(severity, line)` с эталонным `check-spec.mjs` на `parity/` (`Property 2`).
  - `_Type: backend_`
  - `_Requirements: 8.6_`
  - `_Tests: yes_`

- [ ] 10. Встроенные шаблоны спеки
  - Files: `assets/templates/requirements.md`, `assets/templates/design.md`, `assets/templates/tasks.md`
  - Русский текст, самодостаточный без агента: в каждом файле комментарии-подсказки, что заполнить, и один пример строки на каждый обязательный элемент.
  - `requirements.md` — `Scope:`, `## Introduction`, `## Glossary`, `## Non-Goals`, `## Decisions from grilling`, `### Requirement N:` с `#### Acceptance Criteria`.
  - `design.md` — `## Overview`, `## Architecture`, `## Contracts` с блоком `### Contract:` и таблицей `Code | Condition | Exit`, `## Error Handling`, `## Verification` с fenced-блоком команд.
  - `tasks.md` — `Mode:`, задачи `- [ ] N.` с `_Type:`, `_Requirements:`, `_Tests:`, `## Task Dependency Graph` с примером `waves` и `after`.
  - Шаблоны не должны проходить `check` вслепую: плейсхолдеры-подсказки в тексте оформлены так, чтобы их нельзя было принять за готовую спеку.
  - `_Type: docs_`
  - `_Requirements: 2.2_`
  - `_Tests: no_`

- [ ] 11. Конвенции агентов и payload скилла
  - Files: `src/agents/conventions.js`, `assets/skills/opencode/speclevel/SKILL.md`, `assets/skills/claude/speclevel/SKILL.md`, `assets/skills/codex/speclevel/SKILL.md`, `test/agents.test.js`
  - `AGENTS` — три записи: `opencode` (`AGENTS.md`, `.opencode/skills`), `claude` (`CLAUDE.md`, `.claude/skills`), `codex` (`AGENTS.md`, `.codex/skills`).
  - `resolveConventions({cwd, agent})`: `all` — все три; конкретный id — одна; `auto` — конвенции, чей каталог или файл инструкций уже существует, иначе `opencode`; `none` — пустой список.
  - `upsertManagedBlock` заменяет текст между `<!-- speclevel:begin -->` и `<!-- speclevel:end -->`, добавляет блок в конец при отсутствии маркеров и не меняет остальной файл ни на байт.
  - Скилл каждой конвенции описывает формат трёх файлов, `## Task Dependency Graph`, раздел проверки и команды `init`/`new`/`check` — один и тот же текст, три обёртки.
  - `_Type: backend_`
  - `_Requirements: 9.1, 9.2, 9.3, 9.4_`
  - `_Tests: yes_`

- [ ] 12. Команда `init`
  - Files: `src/commands/init.js`, `test/commands/init.test.js`
  - Пишет `.speclevel/config.json`, три шаблона в `.speclevel/templates/`, затем файлы выбранных конвенций; каждый файл получает статус `created`, `unchanged`, `replaced` или `skipped`.
  - `--dry-run` печатает те же статусы с префиксом `plan:` и не трогает диск; `--force` переводит `skipped` в `replaced`.
  - `skipped` печатается с уровнем `warn` и код возврата не меняет; `E_CONFIG`, `E_IO`, `E_USAGE` — код 2.
  - `--json` отдаёт `{sortedActions: [...], exitCode}` в виде одного объекта.
  - `_Type: backend_`
  - `_Requirements: 2.3, 2.4, 2.5, 2.6_`
  - `_Tests: mvp_`

- [ ] 13. Команда `new`
  - Files: `src/commands/new.js`, `test/commands/new.test.js`
  - Валидация имени до любой операции с путём: `^[a-z0-9][a-z0-9-]{0,63}$`, иначе `E_BAD_NAME` и код 2 без единой записи.
  - Создаёт `<specsDir>/<name>/` с тремя файлами; непустой целевой каталог без `--force` → `E_SPEC_EXISTS` и код 1.
  - Источник шаблонов — `resolveTemplates`; подстановка `{{name}}` и `{{date}}` (`YYYY-MM-DD`), неизвестные токены без изменений.
  - `_Type: backend_`
  - `_Requirements: 3.1, 3.3, 3.4, 3.5_`
  - `_Tests: mvp_`

- [ ] 14. Сквозные тесты CLI
  - Files: `test/e2e.test.js`
  - `fs.mkdtemp` + `child_process.execFile` на `bin/speclevel.js`: `init` → `new demo` → `check` даёт код 0; правка задачи на дубль номера даёт код 1 и адрес строки в выводе; неизвестная команда даёт код 2; `--json` парсится и содержит сводку.
  - Проверяет сквозную согласованность кодов возврата (`Property 3`) и неизменность дерева при `--dry-run`.
  - `_Type: backend_`
  - `_Requirements: 1.5, 2.5, 3.1_`
  - `_Tests: yes_`

- [ ] 15. Пример: полная спека `examples/todo-cli`
  - Files: `examples/todo-cli/specs/todo-cli/requirements.md`, `examples/todo-cli/specs/todo-cli/design.md`, `examples/todo-cli/specs/todo-cli/tasks.md`
  - Русская спека маленького CLI-приложения: требования с критериями приёмки, `## Non-Goals`, `## Decisions from grilling`, контракт команды с таблицей кодов ошибок и раздел `## Verification` с командами.
  - `tasks.md` — задачи с `_Type:`, `_Requirements:`, `_Tests:` и корректным `## Task Dependency Graph`.
  - Обязательное условие приёмки: `speclevel check examples/todo-cli/specs` даёт код 0.
  - `_Type: docs_`
  - `_Requirements: 10.1_`
  - `_Tests: no_`

- [ ] 16. Пример: код по спеке и `DEVIATIONS.md`
  - Files: `examples/todo-cli/package.json`, `examples/todo-cli/src/cli.js`, `examples/todo-cli/src/store.js`, `examples/todo-cli/test/store.test.js`, `examples/todo-cli/DEVIATIONS.md`
  - Код реализует контракт из спеки примера; `DEVIATIONS.md` перечисляет каждое расхождение с указанием, чем оно вызвано.
  - `examples/todo-cli/package.json` — без зависимостей, `node --test` как скрипт.
  - `_Type: backend_`
  - `_Requirements: 10.2_`
  - `_Tests: mvp_`

- [ ] 17. README: позиционирование и быстрый старт
  - Files: `README.md`
  - Сохраняет текущий питч и добавляет: быстрый старт `npm i -D speclevel` → `npx speclevel init` → `npx speclevel new <name>` → `npx speclevel check`, таблицу «почему не spec-kit» с числами замера, ссылку на `examples/todo-cli`, список кодов возврата.
  - `_Type: docs_`
  - `_Requirements: 11.1, 11.2_`
  - `_Tests: no_`

- [ ] 18. GitHub Actions
  - Files: `.github/workflows/ci.yml`
  - Node 20 и 22 в матрице, `npm test`, `node bin/speclevel.js check .opencode/specs --fail-on=critical`, `node bin/speclevel.js check examples/todo-cli/specs --fail-on=critical`.
  - Работа падает на коде 1; `--json` не нужен, текст читаемее в логе.
  - `_Type: docs_`
  - `_Requirements: 10.3_`
  - `_Tests: no_`

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2", "3"] },
    { "id": 1, "tasks": ["4", "5", "6", "7"], "dependsOn": [0] },
    { "id": 2, "tasks": ["8", "9", "10", "11"], "dependsOn": [1] },
    { "id": 3, "tasks": ["12", "13", "14"], "dependsOn": [0, 2] },
    { "id": 4, "tasks": ["15", "16", "17", "18"], "dependsOn": [3] }
  ],
  "after": {
    "9": ["8"],
    "17": ["15"],
    "18": ["16", "17"]
  }
}
```

## Notes

Зависимости на уровне спек: нет. Это первая спека репозитория, она не потребляет контрактов других спек и не делит с ними файлов. Спека не блокирует ни одну будущую спеку, кроме `speclevel-gate` (второй релиз), которую можно резать от `master` после мержа этой.

Порядок ревью: спека целиком, затем волны по возрастанию. Внутри волны диффы независимы; единственная реальная последовательность — `after`-рёбра выше.

Общие файлы и ограничения:

- `package.json` правит только задача 1. Задачи 10 и 11 добавляют файлы в `assets/`, которые уже покрыты полем `files`, поэтому пакетный манифест они не трогают.
- `README.md` правит только задача 17; `AGENTS.md`/`CLAUDE.md` в корне репозитория не создаются — их пишет `init` в проекте пользователя, а не мы в своём.
- `.opencode/specs/speclevel-mvp/` — артефакт архитектора; воркеры его не редактируют. Исключение: задача 18 читает его в CI.
- Задачи 15 и 16 — один пример в двух задачах; файловые наборы не пересекаются, но 16 проверяется только после мержа 15.
- Тесты запускаются как `node --test --test-concurrency=4`; выше четырёх параллельных тестовых процессов не поднимать ни в одном воркфлоу.
- Все задачи бэкенда пишут код без зависимостей: только `node:fs`, `node:path`, `node:url`, `node:process`, `node:child_process`, `node:test`, `node:assert`.
- Рабочий язык артефактов: код и идентификаторы — английский, шаблоны, пример и README — русский.

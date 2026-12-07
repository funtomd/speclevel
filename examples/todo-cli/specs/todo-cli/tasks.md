Mode: stabilize

# Tasks: todo-cli

Задача — единица работы, которую один исполнитель доводит до проверяемого результата. В каждом
блоке названы файлы, которые задача трогает, что она создаёт, что читает и какие проверки это
доказывают. Заголовок с `[M]` отмечает ручную работу: её выполняет человек, и агент такую задачу не
берёт, не закрывает и не освобождает.

- [ ] 1. Хранилище задач
  - Files: `examples/todo-cli/src/store.js`
  - Outputs: `examples/todo-cli/src/store.js`
  - Inputs: `examples/todo-cli/specs/todo-cli/contracts/cli.md`
  - Читает и атомарно перезаписывает `tasks.json`: отсутствующий файл читается как пустой массив, запись идёт во временный файл и переименование, следующий номер берётся на единицу больше наибольшего существующего, неразбираемый файл даёт отказ `E_STORE_UNREADABLE` без перезаписи.
  - _Type: backend_
  - _Requirements: 2.1, 3.1, 3.2, 4.1, 4.2, 4.3_
  - _Tests: yes_

- [ ] 2. Тесты хранилища
  - Files: `examples/todo-cli/test/store.test.js`
  - Outputs: `examples/todo-cli/test/store.test.js`
  - Inputs: `examples/todo-cli/src/store.js`, `examples/todo-cli/specs/todo-cli/contracts/cli.md`
  - Один тест на поведение: добавление в отсутствующий файл, список в порядке номера, повторная отметка, удаление середины списка, пустой массив после последней задачи, отказ на неразбираемом файле. Каждый тест работает во временном каталоге и удаляет его за собой.
  - _Type: backend_
  - _Requirements: 2.1, 2.2, 3.1, 3.2, 4.1, 4.2, 4.3_
  - _Tests: mvp_

- [ ] 3. Интерфейс команд и манифест пакета
  - Files: `examples/todo-cli/src/cli.js`, `examples/todo-cli/package.json`
  - Outputs: `examples/todo-cli/src/cli.js`, `examples/todo-cli/package.json`
  - Inputs: `examples/todo-cli/src/store.js`, `examples/todo-cli/specs/todo-cli/contracts/cli.md`
  - Разбирает аргументы, вызывает хранилище и печатает результат по формам контракта; неизвестная подкоманда даёт `E_USAGE` с кодом 2, пустой текст — `E_EMPTY_TEXT` с кодом 2, нечисловой номер — `E_BAD_ID` с кодом 2. Манифест объявляет команду `todo-cli` и точку входа `src/cli.js`.
  - _Type: backend_
  - _Requirements: 1.2, 2.1, 2.2, 2.3, 2.4, 3.3, 3.4_
  - _Tests: mvp_

- [ ] 4. Документация пакета
  - Files: `examples/todo-cli/README.md`
  - Outputs: `examples/todo-cli/README.md`
  - Inputs: `examples/todo-cli/package.json`, `examples/todo-cli/specs/todo-cli/contracts/cli.md`
  - Описывает установку, подкоманды, файл хранилища и таблицу ошибок; примеры вызова повторяют формы из `contracts/cli.md`, а строка про пустой список совпадает с выводом команды.
  - _Type: docs_
  - _Requirements: 1.1, 2.3, 4.3_
  - _Tests: no_

- [ ] 5. [M] Опубликовать пакет в реестре
  - Files: `examples/todo-cli/package.json`
  - Outputs: none
  - Inputs: `examples/todo-cli/package.json`, `examples/todo-cli/README.md`
  - Человек публикует пакет в реестре npm и подтверждает, что установка из реестра даёт команду `todo-cli`; агент эту задачу не берёт и не закрывает, и всё, что зависит от неё, ждёт человека.
  - _Type: docs_
  - _Requirements: 1.1_
  - _Tests: no_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2"], "dependsOn": [] },
    { "id": 1, "tasks": ["3", "4", "5"], "dependsOn": [0] }
  ],
  "after": { "2": ["1"], "4": ["3"], "5": ["3", "4"] }
}
```

Первая волна даёт хранилище и его тесты: тесты идут после кода внутри волны, потому что читают его
интерфейс. Вторая волна строит команды поверх готового хранилища, затем документацию поверх
манифеста и последней — публикацию, которая ждёт и манифест, и README. Задача в волне начинается
после каждой волны из `dependsOn` и после более ранней волны, когда `dependsOn` не указан; порядок
внутри волны задаёт `after`, и блоки в этом файле идут в порядке волн.

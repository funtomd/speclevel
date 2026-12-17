# Glossary

The project's one glossary. A specification may use a term written here and may not define it; a term this table
does not hold is nobody's to redefine. Each owner cell names the module and the exported symbol that fix the meaning,
so a reader can check a row without asking anybody.

| Term | Meaning | Owner |
| --- | --- | --- |
| kind | The declared lane of a specification, `heavy` or `light`, from which the required artifact set and the lane findings are read. | src/checker/kind.js::checkKind |
| artifact | One file a specification is made of — an intent, an architecture, a contract, the plan, the grill, the review or the brief — and the set each lane demands. | src/checker/discover.js::ARTIFACTS |
| finding | One reported defect: its code and its level, critical, warn or info, read from the catalogue and never from the caller. | src/findings.js::makeFinding |
| task | One numbered block of a plan: the `- [marker] n. title` line with the metadata lines written beneath it. | src/markers.js::parseTaskLine |
| wave | One group of a plan's tasks that its Task Dependency Graph runs together. | src/checker/graph.js::parseGraph |
| decision table | The entry skill's general rule table that maps free text in any language to one verb by what the request carries, before the one confirmation question. | assets/skills/entry/SKILL.md |
| deterministic helper | The `resolve` verb: a read-only phrase-table and keyword reading of free text that writes nothing and is not the only allowed mapping. | src/commands/resolve.js |
| proof parity | The rule that the four closing-critical proof findings are judged alike by the authoring check, finalize, close and the merge gate. | src/commands/check.js::assertCheckIsGreen |
| quality-critical warning | One of the three advisory authoring warnings that allow exactly one targeted fix pass: `CONTRACT_ERROR_NO_CRITERION`, `SOURCE_CLAUSE_UNCOVERED` and `EDGE_MATRIX_UNSTATED`. | src/orchestration/flow-authoring.js::QUALITY_WARNING_CODES |
| guard receipt | The JSON object recording the result of one flow guard step; every state transition is preceded by a passing one. | src/orchestration/guards.js::receipt |
| approved guide | The complete approved specification guide given once to a fresh implementation worker, with drafts, failed review rounds and process artifacts excluded. | src/execution/implementation-context.js::approvedWorkerGuide |
| implementation slice | The compact slice of target files, symbols, contracts, callers and tests given to the implementation worker beside the approved guide. | src/execution/implementation-context.js::implementationSliceText |
| principles register | The shipped six project rules, five to nine accepted, that a plan answers in its Constitution Check: every rule on heavy, only those marked `(light)` on light. | assets/templates/principles.md |

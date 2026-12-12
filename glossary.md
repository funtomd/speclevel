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

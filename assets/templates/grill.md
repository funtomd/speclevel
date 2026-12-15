# Grill: {{name}}

<!-- One short line each: Q, Recommended, Answer, Change. A heavy specification needs three answered questions in this log before the grill is done; a round asks at most four. -->

### Q1. Does the first command write into an existing project or only into an empty directory?

**Recommended.** Only into an empty directory - a second run reports each file unchanged.
**Answer.** NEEDS CLARIFICATION
**Change.** Narrows Requirement 1 criterion 1.1, the empty-directory scope line.

### Q2. Which data does a second run keep, and which does it rebuild?

**Recommended.** Keep what it wrote and rebuild only what is missing.
**Answer.** TBD
**Change.** Moves the architecture.md Data Model line and Requirement 2 criterion 2.1.

### Q3. What does the project refuse rather than fix?

**Recommended.** Refuse a second specification in the same directory.
**Answer.** ???
**Change.** Adds the refusal row to the contracts/tasks.md error table.

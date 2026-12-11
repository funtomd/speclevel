# Retro: fix-order

## Finding 1

- **Kind.** mechanical
- **Evidence.** `examples/todo-cli/specs/fix-order/review.md:11` — строка вердикта несёт `mode light`, но
  ни один чекер не сверяет режим круга с `kind: light` брифа, поэтому светлый бриф мог бы закрыться
  тяжёлым кругом, и `check` промолчал бы.
- **Proposal.** checker rule `REVIEW_MODE_MATCHES_KIND`

## Finding 2

- **Kind.** judgement
- **Evidence.** `examples/todo-cli/specs/fix-order/review.md:19` — круг доказывает вердикт только
  строками брифа и не цитирует ни одной строки правки, которую одобрил, так что по журналу нельзя
  увидеть, что `src/store.js` прочитан.
- **Proposal.** reviewer standard "does a closing round cite at least one line of the diff it approved?"

# Architecture: demo

## Components

One command module.

## Data Model

No stored data.

## Error Model

One error code.

## CLI Surface

One command.

The command is specified in `contracts/core.md`.

## Seams

### Seam 1: the command surface

- **Interface.** `demo run` and the one table its arguments are read from.
- **Catches.** A call the table refuses.
- **Status.** unconfirmed

## Testing

One owning test for the one behaviour.

#!/usr/bin/env node
// The published entry point is a thin wrapper: the dispatcher owns every decision.

import { main } from '../src/cli.js';

process.exitCode = await main(process.argv.slice(2));

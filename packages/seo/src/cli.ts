#!/usr/bin/env node
import { run } from './live/command.js';

process.exitCode = await run(process.argv.slice(2), (text) => process.stdout.write(text));

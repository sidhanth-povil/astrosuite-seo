#!/usr/bin/env node
import { NOT_CHECKED, run } from './live/command.js';

// `check ... | head` closes the pipe before the end.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error;
  process.exit(NOT_CHECKED);
});

process.exitCode = await run(process.argv.slice(2), (text) => process.stdout.write(text));

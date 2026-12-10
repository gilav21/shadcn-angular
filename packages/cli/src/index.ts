#!/usr/bin/env node
import chalk from 'chalk';
import { createProgram } from './program.js';

try {
    await createProgram().parseAsync();
} catch (error) {
    // A command refusing to run (a damaged components.json or lockfile) is a message, not a stack trace.
    console.error(chalk.red(`Error: ${error instanceof Error ? error.message : String(error)}`));
    process.exit(1);
}

#!/usr/bin/env node
import { runCli } from '../src/cli.ts';

process.exit(await runCli(process.argv.slice(2), process.env, { out: console.log, err: console.error }));

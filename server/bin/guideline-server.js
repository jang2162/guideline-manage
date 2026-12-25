#!/usr/bin/env node
// 텔레메트리의 훅을 먼저 걸고 서버를 불러온다.
import { telemetry } from '../src/instrument.ts';

const { runCli } = await import('../src/cli.ts');
const code = await runCli(process.argv.slice(2), process.env, { out: console.log, err: console.error });
await telemetry.shutdown();
process.exit(code);

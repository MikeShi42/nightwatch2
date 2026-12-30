import { runLive } from './runner.ts';
import { jobCase } from './scenarios/job.ts';

const [job = 'inbox', details = '', model = 'gemma4:e4b', mode] =
  process.argv.slice(2);
try {
  if (!(await runLive([jobCase(job, details, mode === 'main')], model)))
    process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

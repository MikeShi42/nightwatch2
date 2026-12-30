import { jobs } from '@nightwatch/shared';
import type { EvalCase } from '../runner.ts';

export function jobCase(
  job: string,
  details: string,
  askMain: boolean,
): EvalCase {
  if (!jobs.some(each => each.id === job))
    throw new Error(`Pick one of: ${jobs.map(each => each.id).join(', ')}`);
  return {
    name: `job/${job}`,
    start: new Date().toISOString(),
    realWeb: true,
    async run({ harness: h, setupJob, settle }) {
      const agentId = await setupJob(job, details);
      await h.api.runAgent({ agentId });
      await settle(`Running the ${job} job`);
      const state = h.api.state();
      console.log('First run', state.setup.firstRun);
      for (const held of state.held)
        console.log(
          held.title,
          '|',
          held.reason,
          '|',
          held.items.map(({ label, body }) => `${label}: ${body}`),
          held.rows ?? '',
          held.link ?? '',
        );
      console.log(
        `${state.agents.length} agents. Memory:`,
        (await h.api.agent({ agentId })).memory,
      );
      if (state.setup.firstRun?.error)
        throw new Error(state.setup.firstRun.error);
      if (askMain) {
        if (state.setup.stage === 'agent') await h.api.finishSetup();
        await h.api.send({ agentId: 'main', text: 'What is waiting for me?' });
        await settle('Waiting for Main');
      }
    },
  };
}

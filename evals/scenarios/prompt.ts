import type { EvalCase } from '../runner.ts';

export function promptCase(options: {
  text: string;
  job: string;
  details: string;
  agent: string;
  expected: string[];
}): EvalCase {
  return {
    name: `prompt/${options.agent}`,
    async run({ harness: h, setupJob, settle, check }) {
      const firstAgent = await setupJob(options.job, options.details);
      await h.api.finishSetup();
      const agentId = options.agent === 'job' ? firstAgent : options.agent;
      await h.api.send({ agentId, text: options.text });
      await settle(`Waiting for ${agentId}`);
      const { entries } = await h.api.conversation({ agentId });
      const reply = entries.findLast(entry => entry.kind === 'agent');
      const error = entries.findLast(entry => entry.kind === 'error');
      if (error) throw new Error(error.text);
      for (const expected of options.expected)
        check(
          reply?.text.includes(expected) === true,
          `Reply contains ${JSON.stringify(expected)}`,
        );
    },
  };
}

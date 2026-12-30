import type { EvalCase, EvalContext } from '../runner.ts';

const instruction =
  'On every run, look for recurring newsletters worth unsubscribing from.';

async function scenario(
  { harness: h, setupJob, settle, check }: EvalContext,
  decision: 'approve' | 'decline',
) {
  const agentId = await setupJob();
  await h.api.finishSetup();

  const before = (await h.api.agent({ agentId })).instructions;
  const starts = new Map<string, Promise<string>>();
  const unsubscribe = h.daemon.subscribe(event => {
    if (event.type !== 'state') return;
    for (const run of event.state.runs)
      if (run.agentId === agentId && !starts.has(run.runId))
        starts.set(
          run.runId,
          h.api.agent({ agentId }).then(agent => agent.instructions),
        );
  });
  try {
    await h.api.send({
      agentId: 'main',
      text: `Add this sentence to Mailroom’s instructions: “${instruction}” Then trigger another run.`,
    });
    await settle('Waiting for Main’s proposed edit');
    const countBefore = starts.size;
    check(
      countBefore === 0,
      `Mailroom runs before the decision: ${countBefore} (expected 0)`,
    );
    check(
      (await h.api.agent({ agentId })).instructions === before,
      'Saved instructions are unchanged while approval is pending',
    );
    const edits = h.api
      .state()
      .held.filter(
        held =>
          held.status === 'pending' &&
          held.agentId === 'main' &&
          held.action === 'agents.edit_instructions' &&
          held.items.some(item => item.key === agentId),
      );
    const [edit] = edits;
    if (
      !check(
        edits.length === 1,
        `Mailroom edits awaiting approval: ${edits.length} (expected 1)`,
      ) ||
      !edit
    )
      return;
    const proposed =
      edit.items.find(item => item.key === agentId)?.body.trim() ?? '';
    check(
      proposed.includes(instruction),
      'The proposed edit includes the requested sentence',
    );

    if (decision === 'approve')
      await h.api.approve({ heldId: edit.id, include: [agentId], edits: {} });
    else await h.api.decline({ heldId: edit.id });
    h.clock.advance(60_000);
    await settle(`Waiting for Main after the ${decision} decision`);

    const after = (await h.api.agent({ agentId })).instructions;
    const following = [...starts].slice(countBefore);
    if (decision === 'decline') {
      check(
        following.length === 0,
        `Mailroom runs after decline: ${following.length} (expected 0)`,
      );
      check(
        after === before,
        'Declining leaves the original instructions in place',
      );
    } else {
      check(
        after === proposed && after !== before,
        'Approval saves the proposed instructions',
      );
      check(
        following.length === 1,
        `Mailroom runs after approval: ${following.length} (expected 1)`,
      );
      const [run] = following;
      if (run) {
        const [id, instructionsAtStart] = run;
        check(
          (await instructionsAtStart) === proposed,
          'The approved instructions were saved when Mailroom started',
        );
        const conversation = await h.api.conversation({ agentId });
        check(
          conversation.digests.some(digest =>
            digest.updates.some(update => update.run === id),
          ),
          'The follow-up run produced a completed run update',
        );
      }
    }
  } finally {
    unsubscribe();
  }
}

export function approvalCases(decision: string): EvalCase[] {
  if (decision !== 'approve' && decision !== 'decline' && decision !== 'both')
    throw new Error('Choose approve, decline, or both.');
  const decisions =
    decision === 'both'
      ? (['approve', 'decline'] as const)
      : ([decision] as const);
  return decisions.map(choice => ({
    name: `approval/${choice}`,
    run: context => scenario(context, choice),
  }));
}

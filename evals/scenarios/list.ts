import type { EvalCase } from '../runner.ts';

const ask = {
  call: 'ask_user',
  args: {
    title: 'Pick a hotel',
    reason: 'Held until Sunday',
    topic: 'hotel',
    answers: [{ name: 'Hotel Alma' }, { name: 'Casa Verde' }],
  },
};
const rent = {
  call: 'remind_user',
  args: { title: 'Pay rent', reason: 'Due January 5', topic: 'rent' },
};

/** One message, as if dictated, that answers two items. */
const listCase: EvalCase = {
  name: 'list/one-message',
  async prepare(h) {
    await h.setUpInbox();
    await h.api.finishSetup();
    h.model.script('Mailroom', [ask, rent], 'Two things.');
    await h.api.runAgent({ agentId: 'inbox' });
    await h.daemon.idle();
  },
  async run({ harness: h, settle, check }) {
    const item = (topic: string) =>
      h.api.state().held.find(held => held.topic === topic);
    const ids = ['hotel', 'rent'].flatMap(topic => item(topic)?.id ?? []);
    await h.api.send({
      agentId: 'main',
      text: 'Number one, Casa Verde. Number two, remind me tomorrow.',
      items: ids,
    });
    await settle('Waiting for Main');
    const [hotel, later] = [item('hotel'), item('rent')];
    const reply = hotel?.plan?.reply;
    check(
      reply?.does === 'answer' && reply.answer === 'Casa Verde',
      'Item 1 is answered with Casa Verde',
    );
    check(later?.plan?.reply?.does === 'later', 'Item 2 waits until tomorrow');
    check(
      hotel?.status === 'pending' && later?.later === undefined,
      'Nothing happened before Do',
    );
  },
};

export default listCase;

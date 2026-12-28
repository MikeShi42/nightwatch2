import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const events: Record<string, string> = {
  review: `UID:review@fernhill.example
DTSTART:20261231T220000Z
DTEND:20261231T230000Z
SUMMARY:Design review
LOCATION:Room 4
DESCRIPTION:Bring the flow.
ORGANIZER;CN=Priya Raman:mailto:priya@fernhill.example
ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:maya@fernhill.example
ATTENDEE;CN=Sam;PARTSTAT=ACCEPTED:mailto:sam@fernhill.example
X-KEPT:yes`,
  standup: `UID:standup@fernhill.example
DTSTART;TZID=America/Los_Angeles:20261228T090000
DTEND;TZID=America/Los_Angeles:20261228T091500
RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR
EXDATE;TZID=America/Los_Angeles:20261230T090000
SUMMARY:Standup`,
  holiday: `UID:holiday@fernhill.example
DTSTART;VALUE=DATE:20270101
DTEND;VALUE=DATE:20270102
SUMMARY:New Year`,
  // Eleven at night here is already the next day in UTC.
  late: `UID:late@fernhill.example
DTSTART:20261230T070000Z
DTEND:20261230T073000Z
SUMMARY:Late call`,
  cancelled: `UID:cancelled@fernhill.example
DTSTART:20261231T170000Z
DTEND:20261231T180000Z
STATUS:CANCELLED
SUMMARY:Cancelled lunch`,
};
const zone = `BEGIN:VTIMEZONE
TZID:America/Los_Angeles
BEGIN:STANDARD
TZOFFSETFROM:-0700
TZOFFSETTO:-0800
TZNAME:PST
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE
`;

/** A calendar in a folder, for the real Calendula program. */
export async function calendarFixture() {
  const root = await mkdtemp(join(tmpdir(), 'nw-calendar-'));
  const folder = join(root, 'calendars', 'personal');
  await mkdir(folder, { recursive: true });
  for (const [id, body] of Object.entries(events))
    await writeFile(
      join(folder, `${id}.ics`),
      `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//fixture//EN
${id === 'standup' ? zone : ''}BEGIN:VEVENT
DTSTAMP:20261201T000000Z
${body}
END:VEVENT
END:VCALENDAR
`.replaceAll('\n', '\r\n'),
    );
  const configPath = join(root, 'calendula.toml');
  await writeFile(
    configPath,
    `[accounts.fixture]\nvdir.home-dir = ${JSON.stringify(join(root, 'calendars'))}\ncalendar.default = "personal"\n`,
  );
  return {
    account: {
      address: 'maya@fernhill.example',
      account: 'fixture',
      configPath,
    },
    /** What is stored, long lines joined. */
    async stored() {
      const files = await readdir(folder);
      const texts = await Promise.all(
        files.map(name => readFile(join(folder, name), 'utf8')),
      );
      return texts.map(text => text.replaceAll(/\r?\n[ \t]/g, ''));
    },
    [Symbol.asyncDispose]: () => rm(root, { recursive: true, force: true }),
  };
}

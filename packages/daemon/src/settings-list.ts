import * as v from 'valibot';
import {
  NavModeSchema,
  plural,
  type NavMode,
  type Settings,
} from '@nightwatch/shared';

const onOff = (value: boolean) => (value ? 'On' : 'Off');
const toSwitch = (text: string) => {
  if (/^(on|yes|true)$/i.test(text)) return true;
  if (/^(off|no|false)$/i.test(text)) return false;
  throw new Error('Say on or off.');
};
const toNumber = (text: string, low: number, high: number) => {
  const number = Number(/\d+/.exec(text)?.[0]);
  if (!(number >= low && number <= high))
    throw new Error(`Give a number from ${low} to ${high}.`);
  return number;
};

interface Setting<T> {
  title: string;
  /** For the agent, what it does and what it takes. */
  about: string;
  read: (settings: Settings) => T;
  write: (settings: Settings, value: T) => Settings;
  parse: (text: string) => T;
  words: (value: T) => string;
}
const setting = <T>(each: Setting<T>) => each as unknown as Setting<unknown>;

const schedule = <K extends keyof Settings['schedule']>(
  key: K,
  rest: Omit<Setting<Settings['schedule'][K]>, 'read' | 'write'>,
) =>
  setting<Settings['schedule'][K]>({
    ...rest,
    read: ({ schedule: own }) => own[key],
    write: (settings, value) => ({
      ...settings,
      schedule: { ...settings.schedule, [key]: value },
    }),
  });
const list = <K extends keyof Settings['list']>(
  key: K,
  rest: Omit<Setting<Settings['list'][K]>, 'read' | 'write'>,
) =>
  setting<Settings['list'][K]>({
    ...rest,
    read: ({ list: own }) => own[key],
    write: (settings, value) => ({
      ...settings,
      list: { ...settings.list, [key]: value },
    }),
  });

/** Settings available to Main, for changing them by chat. */
export const settingsList: Record<string, Setting<unknown>> = {
  nav: setting<NavMode>({
    title: 'Agent navigation',
    about: 'list or constellations',
    read: ({ appearance }) => appearance.nav,
    write: (settings, nav) => ({
      ...settings,
      appearance: { ...settings.appearance, nav },
    }),
    parse(text) {
      const nav = v.safeParse(NavModeSchema, text.trim().toLowerCase());
      if (!nav.success) throw new Error('Say list or constellations.');
      return nav.output;
    },
    words: value => (value === 'list' ? 'List' : 'Constellations'),
  }),
  idleMinutes: schedule('idleMinutes', {
    title: 'Start after your Mac is idle for',
    about: 'minutes, 0 to 240',
    parse: text => toNumber(text, 0, 240),
    words: value => plural(value, 'minute'),
  }),
  onlyWhenPluggedIn: schedule('onlyWhenPluggedIn', {
    title: 'Only when plugged in',
    about: 'on or off',
    parse: toSwitch,
    words: onOff,
  }),
  keepAwake: schedule('keepAwake', {
    title: 'Keep your Mac awake while agents work',
    about: 'on or off',
    parse: toSwitch,
    words: onOff,
  }),
  startAtLogin: schedule('startAtLogin', {
    title: 'Start when you log in',
    about: 'on or off',
    parse: toSwitch,
    words: onOff,
  }),
  quietAfterDays: list('quietAfterDays', {
    title: 'If you don’t answer',
    about: 'days until the list goes quiet, 1 to 14',
    parse: text => toNumber(text, 1, 14),
    words: value => `Goes quiet after ${plural(value, 'day')}`,
  }),
  ideasEveryDays: list('ideasEveryDays', {
    title: 'Ideas for new agents',
    about: 'days between ideas, 1 to 60, or 0 for none',
    parse: text => toNumber(text, 0, 60),
    words: value =>
      value === 0
        ? 'None'
        : value === 7
          ? 'One a week at most'
          : `One every ${plural(value, 'day')} at most`,
  }),
};

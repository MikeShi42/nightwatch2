import * as v from 'valibot';
import {
  NavModeSchema,
  CloudSearchProviderSchema,
  SearchProviderSchema,
  plural,
  searchProviderNames,
  type NavMode,
  type CloudSearchProvider,
  type SearchProvider,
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
  autoStartModelServer: setting<boolean>({
    title: 'Start local model servers automatically',
    about: 'on or off',
    read: settings => settings.autoStartModelServer,
    write: (settings, autoStartModelServer) => ({
      ...settings,
      autoStartModelServer,
    }),
    parse: toSwitch,
    words: onOff,
  }),
  searchProvider: setting<SearchProvider>({
    title: 'Local model search',
    about:
      'DuckDuckGo, Parallel, or Exa. Also used when a cloud model has no built-in search.',
    read: settings => settings.searchProvider,
    write: (settings, searchProvider) => ({ ...settings, searchProvider }),
    parse(text) {
      const provider = v.safeParse(
        SearchProviderSchema,
        text.trim().toLowerCase(),
      );
      if (!provider.success)
        throw new Error('Say DuckDuckGo, Parallel, or Exa.');
      return provider.output;
    },
    words: value => searchProviderNames[value],
  }),
  cloudSearchProvider: setting<CloudSearchProvider>({
    title: 'Cloud model search',
    about:
      'model for built-in search when available, or DuckDuckGo, Parallel, or Exa',
    read: settings => settings.cloudSearchProvider,
    write: (settings, cloudSearchProvider) => ({
      ...settings,
      cloudSearchProvider,
    }),
    parse(text) {
      const provider = v.safeParse(
        CloudSearchProviderSchema,
        text.trim().toLowerCase(),
      );
      if (!provider.success)
        throw new Error('Say model, DuckDuckGo, Parallel, or Exa.');
      return provider.output;
    },
    words: value =>
      value === 'model'
        ? 'Built-in when available'
        : searchProviderNames[value],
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

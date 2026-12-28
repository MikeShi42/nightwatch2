import * as v from 'valibot';
import { settingsList } from './settings-list.ts';
import { tool } from './tool.ts';
import type { ToolContext } from './tools.ts';

/** Changing Nightwatch by chat. Each change shows up with an Undo button. */
export const settingsTools = ({ settings }: ToolContext) => [
  tool({
    name: 'see_settings',
    description:
      'See Nightwatch’s settings as they are now, and the models there are to pick from.',
    input: v.object({}),
    run: () => settings.see(),
  }),
  tool({
    name: 'change_setting',
    description:
      'Change one of Nightwatch’s settings, only when the user asks for it.',
    input: v.object({
      setting: v.picklist(['model', ...Object.keys(settingsList)]),
      value: v.pipe(
        v.string(),
        v.description(
          'Such as on, 20, or a model’s name as see_settings shows it',
        ),
      ),
    }),
    run: ({ setting, value }) => settings.change(setting, value),
  }),
];

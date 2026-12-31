# Nightwatch agent guidance

## Settings pages

- Follow the settings control rules on General, Instructions, Permissions,
  Memory, and app-wide settings, including connection management.
- Use the shared `Menu` for choices, `Button` for actions and disclosures,
  `TextField` for editable values, and `Switch` for on/off settings. Import them
  from `@nightwatch/components`. Use the `settings-controls` scope for settings
  button styles.
- Use `--primary` with `--on-primary` for main buttons and the selected Allow
  choice. Use `--ask` with `--on-control` for the selected Ask choice. Don’t mix
  one-off tints.
- Keep other interactive labels white and give controls a visible shape at rest.
  Rows that expand are the exception: use `Button` with `nw-accordion`, which
  has a chevron and a transparent background. Keep grey descriptions, status
  text, and summaries outside click targets. Align row controls at the right
  edge. Use white, bold section headings.
- Use native controls and accessible names. Keep a visible white keyboard focus
  ring. Support arrow keys, Home, and End in tab lists. Move focus into an
  opened editor or form and return it to the opening control when the form
  closes.
- Add a failing test before changing settings behavior or interaction. Exercise
  keyboard activation and focus in Playwright, and keep existing choices and
  persistence unless the user requests a change. Run
  `pnpm e2e e2e/settings-controls.spec.ts` and the affected workflow tests.
- See [the settings design notes](docs/design/agent-settings.md) for the
  reference exports and the behavior differences General preserves.

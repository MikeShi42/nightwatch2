/**
 * The colors a component on a page can use. The app fills them in when it
 * draws the page, so a component that uses them fits however the app looks.
 */
export const colorNames = {
  '--page': 'the background behind your component',
  '--panel': 'the background of a card or box',
  '--line': 'borders and dividers',
  '--text': 'main text',
  '--soft': 'longer text',
  '--muted': 'labels and notes',
  '--chart': 'bars and lines',
  '--accent': 'the one thing to notice',
  '--on-accent': 'text on --accent',
  '--good': 'good news, as text',
  '--warn': 'a warning, as text',
  '--bad': 'bad news, as text',
};
export type PageColors = Record<keyof typeof colorNames, string>;
export type Scheme = 'dark' | 'light';

export const pageColors: Record<Scheme, PageColors> = {
  dark: {
    '--page': '#131417',
    '--panel': '#1d1e22',
    '--line': '#2b2c31',
    '--text': '#efeff1',
    '--soft': '#c9cad0',
    '--muted': '#a6a6ad',
    '--chart': '#c9cad0',
    '--accent': '#2de2f5',
    '--on-accent': '#001417',
    '--good': '#7fcf9a',
    '--warn': '#e3b86b',
    '--bad': '#f0918a',
  },
  light: {
    '--page': '#ffffff',
    '--panel': '#f3f3f5',
    '--line': '#dcdce1',
    '--text': '#17181b',
    '--soft': '#3f4046',
    '--muted': '#62636b',
    '--chart': '#55575f',
    '--accent': '#00707c',
    '--on-accent': '#ffffff',
    '--good': '#1d7a45',
    '--warn': '#8a5a00',
    '--bad': '#b3261e',
  },
};

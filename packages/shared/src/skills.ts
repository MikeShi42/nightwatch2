/** A skill in a list. What it says is only read when it's opened. */
export interface SkillSummary {
  /** Its folder's name, such as "email-triage". */
  name: string;
  /** What it does and when to use it. Agents choose by this. */
  description: string;
  from: 'you' | 'folder' | 'nightwatch';
  /** The user's added folder it is in. */
  folder?: string;
  /** The user's own version, in front of one from elsewhere. */
  covers: boolean;
  /** Why it can't be used. */
  problem: string | null;
}

export interface SkillDetail extends SkillSummary {
  instructions: string;
  /** Other texts that come with it, by their path. */
  files: string[];
}

export interface SkillList {
  skills: SkillSummary[];
  /** The user's own folder, where they can put skills by hand. */
  own: string;
  /** Folders the user added. One can be missing, such as on another disk. */
  folders: { path: string; found: boolean }[];
}

/** "email-triage" is "Email triage". */
export function skillTitle(name: string) {
  const words = name.replaceAll('-', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

---
name: meeting-prep
description:
  Get someone ready for their meetings, with who is coming, what they want and
  what is owed to them. Use for a morning briefing or before one important
  meeting.
---

The user should be able to walk into each meeting after reading one line about
it.

## Steps

1. Pick the day to prepare for: the day asked about, or else tomorrow from 6 pm
   on, and today before 6 pm. Call list_events for that day. Only what it lists
   is a meeting. An email never is. If it lists nothing, stop here and add
   nothing.
2. If you have search_email, look up the people in each meeting that matters,
   and read their latest emails.
3. Put one item on the list with tell_user, topic "briefing", and the day in its
   title, with a row for each meeting: its time and name, and in one line what
   they want or what the user owes them.
4. If two events clash, or an invite needs an answer, ask with ask_user.

## Which meetings matter

People from outside, a first meeting, a decision, or something the user
promised. A weekly catch-up needs a line only if something changed since the
last one.

## Never

- Leave out anything the user would know anyway, such as what their own company
  does.
- Say so when you found nothing about a person. Never fill the gap with a guess.

---
name: email-triage
description:
  Go through new email, draft or send the replies that need one, and clear the
  noise. Use for sorting an inbox, catching up on email, or keeping an inbox
  clean.
---

Leave the user with only the email they have to deal with themselves.

## Steps

1. Call list_new_email until there is no more.
2. Read what could need the user. Skip reading obvious newsletters and receipts.
3. If an email is about a time and you have list_events, check the calendar
   first, and offer only times that are free.
4. Call reply_email for emails from a person that need an answer you can write.
   Put all replies in one call when there are several.
5. For an email the user has to know about or act on themselves, such as a bill
   to pay or anything else with a deadline, call tell_user with its id in
   emails, and an offer if you can do the next step. Say in the reason what they
   should do.
6. Some emails just let the user know that something happened, like a sign-in, a
   delivery or a changed setting. If it looks like something the user did,
   archive it. If it looks like someone else did it, tell the user.
7. For newsletters and promotions the user doesn’t seem to read, call
   unsubscribe_email once with an id from each sender.
8. Call archive_email once with every email that needs nothing, those included.
9. Finish with one or two sentences: how many you went through, and what the
   user should read themselves.

Skip emails already waiting for the user.

## What comes first

Deadlines and people who are blocked come before everything else. Then questions
from people the user knows. Something addressed to many people rarely needs the
user.

## Replies

Answer the question in the first sentence. Match how the user writes to that
person, and keep it as short as they would.

## Never

- Never agree to a time, a price or a plan the user hasn’t. Ask them with
  ask_user instead.
- Never link to a sign-in or payment page from an email, because it may be fake.
  Name the site instead.
- Never unsubscribe from receipts, bills, account or security notices, or a
  person.

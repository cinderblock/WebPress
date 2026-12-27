# Known issues

## Two people can share a draft by accident

The editor names a draft branch after the part of the email before the `@`, so `jane@one.example` and `jane@two.example` get the same `draft/jane/master`. Each sees and can discard the other's edits.

To reproduce: sign in to one editor as each of them, and save something as both.

It matters once an editor has people from more than one email domain.

## The editor's date and time fields are the browser's own

Dates and times in the editor use `<input type="date">` and its relatives (`editor/web/frontmatter.tsx`, `recurrence-field.tsx`, and `wizard.tsx`). They look and behave differently in each browser, and Safari's give little help with an incomplete date.

It matters because dates are most of what an event is, and the rest of the editor's controls are its own.

## A venue can't be edited in the editor's form

Frontmatter that holds more than one value, such as an event's `venue`, shows as read-only JSON under "More details". Changing it takes git.

To reproduce: open an event that has a venue.

It matters because the form for a new event asks for a place, and a typo in it can't be fixed there.

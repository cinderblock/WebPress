# Known issues

## Two people can share a draft by accident

The editor names a draft branch after the part of the email before the `@`, so `jane@one.example` and `jane@two.example` get the same `draft/jane/master`. Each sees and can discard the other's edits.

To reproduce: sign in to one editor as each of them, and save something as both.

It matters once an editor has people from more than one email domain.

## The editor's date and time fields are the browser's own

Dates and times in the editor use `<input type="date">` and its relatives (`editor/web/frontmatter.tsx`, `recurrence-field.tsx`, and `wizard.tsx`). They look and behave differently in each browser, and Safari's give little help with an incomplete date.

It matters because dates are most of what an event is, and the rest of the editor's controls are its own.

## A venue with an address can't be edited in the editor's form

A venue that's only a name is a text field. One with an address or a city shows as read-only JSON under "More details", and changing it takes git.

To reproduce: open the launch event in the starter content.

It matters because events imported from WordPress have whole addresses.

## Much of the screen goes to the repeat controls

Opening an event that repeats shows all the controls for its dates, which leaves little room for its text on a laptop, and puts it a long way down on a phone.

To reproduce: open a repeating event in a window 720 pixels tall.

It matters because the text is what people edit most.

# Known issues

## A branch can't go live from an editor that publishes directly

On a site set to publish straight away, **Publish** on any branch but the live one says "Add to <branch>", and puts the draft there. Nothing in the editor then takes that branch to the live site.

To reproduce: on such a site, save a file someone else has just changed, choose "Save mine to a new branch", and try to publish it.

It matters because the people on these sites have no GitHub account to merge the branch with.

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

# Workspace navigation and UI contract

| Entry | Authorized behavior |
|---|---|
| / | Open /month-end-review using the saved selection. |
| /month-end-review | Display selected company, English month/year, transaction count and supporting document count. An unused period displays zero for each. Feature 002 extends this route with period controls, uploads and transaction review. |
| /company-setup | Show Add company and expandable company panels. The active company is open for editing. Each summary includes company and contact. Switch to company activates an inactive entry. |

Both pages render the same sidebar, current page indicator, verified accountant identity and role, and “Synthetic demo data”. Link the two available pages. Future Documents, Client request and Activity consumers use the same selection and authorization contract. Signed-out navigation uses Sites sign-in with a same-origin return path. A different signed-in accountant sees an access-denied view before the shell renders.

When `ACCOUNTANT_USER_ID` is unset, a signed-in visitor sees their own verified Sites account ID as selectable text and instructions to configure the variable. The setup view does not load the workspace or grant access to its APIs.

**Picker.** Follow the green palette and layout in the [reference](../../../design-reference/index.html). The “Switch company” button opens the popover and focuses a labelled search field. Filter on case-insensitive name substring. Results show initials from the first two words and a checkmark plus accessible selected state. Keep “Manage companies” available for empty results. Tab and Enter or Space operate native buttons. Escape dismisses and returns focus to the opener. Selecting keeps the current route. Manage companies navigates to /company-setup.

**Form.** Use labelled Company name, Full name, Email and Phone number fields. Explain “Details are saved to this workspace.” Add company opens a dialog. Cancel and Escape discard the unsaved add and restore focus to the trigger. Keep edits in the form, associate errors with fields, focus the first invalid field, and announce confirmed saves or failures. The same-name case uses contacts in panel summaries to distinguish profiles. Use visible focus indicators and an accessible current-page label.

**State ownership.** The workspace provider bootstraps from the server snapshot. Commit a new snapshot only on a confirmed mutation. Serialize in-flight mutations within a tab and ignore superseded reads. On cross-device writes, reread on page entry or window refocus and preserve dirty form values for conflict handling. Counts and selection update together. A failure retains the prior confirmed snapshot and offers retry. On successful add, stay on Company setup with the new company expanded. The sidebar opens its empty review landing.

**UI unit fixtures.** Include the three seeds, a same-name company with a different contact, two distinct populated company-months, an empty month, delayed and failed writes, a stale-profile response and a no-results query. Use synthetic contacts throughout.

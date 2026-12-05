# Feature Specification: Initial Setup

**Created**: 2026-12-05

**Status**: Draft

**Input**: Establish the accountant workspace and Company setup page for Kino so each company can start and resume its own month-end review.

[PRD, pp. 3–4, 11, 13 and 18](../../Kino-PRD.pdf) · [Workspace and Company setup design](../../design-reference/index.html)

## Clarifications

### Session 2026-12-05

- Q: How does the accountant sign in? → A: Visitors can open a public Kino login page. One fixed username and password unlock the existing accountant workspace. No ChatGPT sign-in is required.
- Q: Who can access the MVP portal? → A: Only the designated accountant account can access the portal and its companies.
- Q: Where should the accountant land when Initial Setup is available but the full Month-End Review page is still being built? → A: Open a minimal Month-end review screen showing the selected company and period. Uploads and transaction review come with the Month-End Review feature.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Enter a company workspace (Priority: P1)

As a freelance accountant, I want to see which company and review month I am working on as soon as I open Kino so I can start in the right workspace.

**Why this priority**: Every import and review decision needs a company and month before it can be saved.

**Independent Test**: Open a newly initialized demo workspace and follow its navigation without importing anything.

**Acceptance Scenarios**

1. **Given** a newly initialized demo workspace with Initial Setup available, **when** I sign in to Kino, **then** the workspace identifies the accountant and synthetic demo, selects Seng Hin Trading Sdn Bhd and November 2026, and opens a minimal Month-end review screen showing that company and period with zero transactions and zero supporting documents. The picker also lists Meranti Services Sdn Bhd and Bayu Retail Sdn Bhd. (FR-001, FR-002)
2. **Given** an active company, **when** I open the sidebar company picker and type part of a company name, **then** matching entries show their initials and names, the active entry has a checkmark, and a query with zero matches shows a no-results message. (FR-003)
3. **Given** the company picker is open, **when** I activate Manage companies, **then** Company setup opens and shows the current company and contact in an expanded panel. (FR-004)

### User Story 2 - Add and update a company profile (Priority: P1)

As a freelance accountant, I want to add a company and maintain its primary contact so my workspace and client requests use the right information.

**Why this priority**: The company profile determines the workspace identity and which contact is used for client requests.

**Independent Test**: Add a synthetic company, edit its profile and reopen the hosted workspace from a second browser.

**Acceptance Scenarios**

1. **Given** Company setup, **when** I choose Add company and save a name and primary contact name with email and phone blank, **then** I see confirmation and the new company is selected in Company setup and in the picker. **When** I open Month-end review, **then** it shows the new company and its empty month. (FR-002, FR-005, FR-006)
2. **Given** the active company has existing monthly records, **when** I edit and save its name, primary contact name, email and phone, **then** the saved details and picker name are visible when I reopen the workspace from a second browser, and the monthly records are still available under that company. (FR-006, FR-007, FR-009)
3. **Given** a profile form, **when** I submit a whitespace-only required field or an invalid supplied email, **then** I see the field to correct and can retry with the other entered values intact. **When** I cancel Add company, no company is created. (FR-006)
4. **Given** saving fails, **when** I submit valid details, **then** I see a save error, can retry, and the previously saved directory and profile remain authoritative. (FR-007)

### User Story 3 - Switch companies without mixing monthly records (Priority: P1)

As a freelance accountant, I want to switch companies and return to saved work so I can keep each client's files, requests and decisions separate.

**Why this priority**: Transactions and proof from one client must stay in that client's month.

**Independent Test**: Use two synthetic companies with distinct saved monthly records for the same period and a second period for one company.

**Acceptance Scenarios**

1. **Given** two companies with different November records, **when** I switch companies through the picker or from Company setup, **then** the selected company changes, November remains selected, and the workspace shows only that company's November records. **When** I switch back, its original records are available. (FR-008, FR-009)
2. **Given** the workspace has a saved company and period, **when** I navigate between Company setup and the Month-end review landing screen, **then** both use the same company and period. **When** I reopen Kino as the same accountant in another browser, the last selected company and period return. (FR-009, FR-010)
3. **Given** I use the keyboard, **when** I open the picker, search, choose a company or dismiss the picker without choosing, **then** I can complete each action, see where focus is and identify the active company without relying on colour. (FR-003, FR-011)
4. **Given** the demo directory and acceptance fixtures, **when** I review the data they contain and the available activity records, **then** the demo data is synthetic, test records are synthetic or redacted, and private client data and credentials are absent from versioned files, logs and fixtures. (FR-012)
5. **Given** the portal is assigned to one accountant account, **when** that accountant opens Kino, **then** they can access its companies. **When** a signed-out visitor or a different signed-in account tries to open the portal or retrieve a profile, monthly record or file directly, **then** Kino denies access. (FR-013)

### Edge Cases

- A saved company selection refers to an unavailable profile. Open the default demo company and show its own records.
- Two profiles have the same company name. Keep them as separate companies with independent records and show their primary contacts in Company setup.
- The accountant cancels adding a company or receives a save error. The previous active selection and last saved data stay in use.
- A company exists without an email address. Its profile is valid and the review email handoff can use a blank recipient.
- A company has zero records for the selected month. It opens in the empty review state and retains its own profile.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** — Kino MUST provide the accountant's English-language workspace shell for a laptop browser, with a sidebar company picker, page navigation, a current page indicator and a synthetic demo indicator.
- **FR-002** — On first use, Kino MUST make the synthetic Seng Hin Trading Sdn Bhd, Meranti Services Sdn Bhd and Bayu Retail Sdn Bhd profiles available, select Seng Hin Trading and November 2026, and open Month-end review. Initial Setup MUST provide this destination as a minimal screen showing the selected company and period. An unused company-month MUST show zero transactions and zero supporting documents. The Month-End Review feature adds month and year controls, uploads and transaction review to the same destination.
- **FR-003** — The sidebar picker MUST show the current company and let the accountant find companies using a case-insensitive partial name search. Results MUST show initials, company names and a checkmark for the active entry. The picker MUST provide a no-results state and a Manage companies action.
- **FR-004** — Company setup MUST be available from the sidebar and Manage companies. Its Add company action and expandable company panels MUST follow the design reference. Each panel MUST show the company and primary contact, with the active company's details open for editing.
- **FR-005** — The accountant MUST be able to add a company or edit the active company's name, primary contact full name, email and phone. A successful add MUST select the new company and make it immediately available in the picker.
- **FR-006** — Saving MUST require a company name and primary contact full name after trimming surrounding whitespace. Email and phone are optional. When supplied, email MUST have a valid address format. Invalid fields MUST be identified with a correction path that retains entered values. Canceling Add company MUST leave the directory unchanged.
- **FR-007** — Kino MUST save profiles in the hosted workspace, show confirmation only after a successful save, and keep the last saved profile and directory available if a write fails. The form MUST explain that details are saved to the workspace.
- **FR-008** — The accountant MUST be able to activate any listed company from the picker or Company setup. Switching MUST keep the selected month and year and load that company's data for the period.
- **FR-009** — Kino MUST give each company a stable identity independent of its editable name and keep each set of monthly records separate by company and period in the hosted workspace. The designated accountant MUST be able to reopen saved files, transactions, decisions, request drafts and sign-off state from another browser or device using the same account.
- **FR-010** — Kino MUST save and restore the designated accountant's last valid company and period across sessions. Month-end review, Documents, Client request and Activity MUST use the same active selection when available. Month and year are selected on Month-end review. The active company's primary contact name and optional email MUST be available to that period's request flow.
- **FR-011** — Setup and navigation MUST use the green palette and clear labels from the design reference, show visible keyboard focus, expose an active-company indicator independent of colour and allow the picker and forms to be operated by keyboard. Dismissing the picker without selecting MUST return focus to its opener.
- **FR-012** — Demo profiles MUST be synthetic. Acceptance fixtures MUST be synthetic or appropriately redacted. Private client details and credentials MUST stay out of version control, logs and test fixtures.
- **FR-013** — Kino MUST grant access to the MVP portal, its company profiles, all company-month records and their files to a single designated accountant account. Kino MUST deny access for signed-out visitors and every other account, including direct requests for records and files. Company contacts receive client requests by email through the accountant and have no portal account.

- **FR-014** — Anyone with the URL can open the login page. Correct credentials establish an expiring Kino session. Incorrect credentials return generic feedback and repeated attempts are throttled. Logout revokes the session. Direct requests to protected pages lead to login and unauthenticated API calls return 401. Previously saved companies and selections remain available after the login change.

### Key Entities

- **Company profile** — Stable company identity, company name and one primary contact with full name, optional email and optional phone.
- **Active workspace selection** — The company and calendar month/year in use for accountant workspace pages.
- **Company-month workspace** — The selected company's record set for one period, including uploaded files, transactions, decisions, draft requests and sign-off state.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001** — At least 4 of 5 representative accountant walkthroughs add a company and reach its empty Month-end review landing screen without assistance within two minutes. This outcome is verifiable with Initial Setup alone.
- **SC-002** — In a verification matrix of two companies across two periods, the designated accountant can retrieve all four distinct sets of records after switching, renaming a company and reopening from a second browser. Signed-out visitors and other accounts gain access to zero protected pages, records or files in the matrix.
- **SC-003** — All four profile fields are available from a second browser after a confirmed save. Each invalid required-name or malformed-email case in the acceptance scenarios identifies the field and leaves the saved profile intact.
- **SC-004** — A keyboard-only walkthrough completes four actions with visible focus throughout: find a company, switch company, open Company setup and save valid details. The active company is identifiable without colour.

## Assumptions

- Initial Setup covers the accountant workspace and the Company setup page shown in the reference. Kino hosts its own public login form on ChatGPT Sites. The operator provisions one fixed credential pair. Self-registration and company sharing are outside the MVP.
- [Month-End Review](../002-month-end-review/spec.md) extends the landing screen using the selected company, primary contact and period. It owns period selection, imports, transaction checks and review. Documents, the standalone Client request and client phone upload pages, Activity and the simplified collection schedule and reminders can receive their own page specs.
- The [Kino constitution](../../.specify/memory/constitution.md) defines hosted persistence for the workspace. Access from a second device uses saved workspace data. Company deletion and a practice-wide dashboard are outside the setup scope.
- The design's prefilled profiles and November selection provide a repeatable first-launch demo. Sample transactions and proof are loaded through a separate action in Month-end review.

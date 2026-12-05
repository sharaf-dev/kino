# Kino Constitution

## Core Principles

### I. Specified Behavior

Each feature MUST have a specification that describes its intended behavior and
testable acceptance criteria. Changes to agreed behavior MUST be reflected in the
specification before implementation is accepted.

### II. Focused Changes

Changes MUST stay within their stated scope. New dependencies or abstractions MUST
address a requirement or remove duplication that would otherwise make the change
harder to verify or maintain. The change description MUST record that reason.

### III. Verification

Changes MUST be verified against their acceptance criteria or stated bug fix.
Behavioral fixes MUST have regression coverage when existing checks would miss
the failure and an automated test is practical. When verification relies on a
manual check, the change description MUST record the steps and result.

### IV. Compatibility

Changes MUST preserve documented behavior for existing callers and existing data
unless the specification explicitly approves a breaking change. A breaking
change MUST document who is affected, what changes, and how to migrate.

### V. Safe Handling of Data and Credentials

Credentials and private data MUST stay out of version control, logs, and test
fixtures. Tests that need representative data MUST use synthetic or appropriately
redacted fixtures.

## Project Constraints

Changes MUST follow repository conventions where those conventions are documented
or established in existing code. A change that intentionally replaces a convention
MUST explain its reason and update the affected project guidance.

## Development Workflow

Feature plans MUST identify applicable principles and describe how the work will
be verified. Before accepting a change, the reviewer MUST check that the
implementation meets its acceptance criteria, inspect the verification results,
and resolve any unmet constitutional requirement.

## Governance

This constitution governs Kino's project specifications, plans, implementations,
and reviews. When project guidance conflicts with the constitution, the
constitution takes precedence.

Amendments MUST document their rationale, identify affected work, and receive
maintainer approval. If an amendment makes existing work noncompliant, it MUST
include a migration plan. Feature plans and change reviews MUST identify
applicable requirements and record how they were met.

Use a MAJOR version for incompatible removals or redefinitions of governance or
principles, a MINOR version for additions or material expansions, and a PATCH
version for wording corrections and clarifications that preserve meaning. Record
the amendment date when the constitution changes and retain the original
ratification date.

**Version**: 1.0.0 | **Ratified**: TODO(RATIFICATION_DATE) | **Last Amended**: 2026-12-05

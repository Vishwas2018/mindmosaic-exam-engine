# ADR-018: Owner-authorised automated content approval

- **Status:** Accepted
- **Date:** 2026-12-11
- **Authorised by:** Vishwas Joshi, platform owner (authorisation `OA-2026-12-11`)
- **Drafted and executed by:** Claude (Anthropic), under that authorisation
- **Amends:** AGENTS.md rule 8; `docs/REVIEW_INDEPENDENCE_POLICY.md`

## Context

Rule 8 required a named person to sign every question. It is an internal policy of this repository, not an external
obligation. By 2026-12-11 the bank held 1,873 questions and 129 were being served, so most subjects could not open.
The platform owner authorised content to be approved by independent automated checks, without reading each question.

## Decision

A question may be published on a `human_publication_approval` **or** an `owner_authorised_automated_approval`.

### Three things the audit trail keeps apart

| What happened | Where it is recorded |
| --- | --- |
| The owner authorised the process | `OWNER_AUTHORISATIONS` in `owner-authorised-approval.ts`, named by each batch's `authorisationId` |
| Automated checks validated this exact content | a record in `content/automated-approvals/*.json`, with provider, model, method and date of each check |
| A person reviewed this question | `content/publication-approvals/*.json` only |

An automated batch carries `humanReviewed: false` and has no `approvedBy`. Naming the owner as authoriser does not say
the owner reviewed a question, and nothing in the product may present it that way.

### What a question needs

1. An objective answer key. Person-marked items are refused; a writing prompt needs a read-through by both providers.
2. A blind solve, without the key, by a model from a provider that did not write the question, agreeing with the key.
3. Where the author is not recorded, checks by two providers (Anthropic and OpenAI), so at least one is independent.
4. No unresolved ambiguity, accuracy, age or originality concern from any check.

A question that fails any of these stays unapproved. A disagreement is not settled by preferring the key: the question is
corrected and checked again, or it is left out.

### Binding and withdrawal

Each record is bound to the question's content hash, revision and source manifest. Changing the question closes it. Bad,
altered, duplicated or orphaned evidence is a publication problem, and the gate then serves nothing. Setting an
authorisation's `active` flag to false closes every question it opened. A human approval always takes precedence.

### Limits

- Not honoured when `deployEnv()` is `production`. Opening production on this basis is a separate owner decision.
- Not evidence of educator or curriculum-authority review, and must not be described as such.
- It does not change ADR-017. Unknown authorship remains unknown.
- It does not change the question-factory stages, whose manifests still require a human approval.

## Consequences

Two models can share a blind spot, and a check with the key in view is weaker than a blind solve. The accepted risk is a
higher chance of a wrong or unclear item than with a person reading each one, limited to non-production use.

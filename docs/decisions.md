# Decisions

Decisions taken on twake-drive-mobile, oldest first. Append only: a decision that changes gets a new entry that replaces the old one and cites it. Entry format: the `twake-decisions` skill of [linagora/twake-guidelines](https://github.com/linagora/twake-guidelines/blob/main/skills/twake-decisions/SKILL.md).

Categories: UX, UI, Product, Architecture, Infra, Tech.

## 2026-11-28, [UI] The buttons of the share screen hug their label

- Decision: on the share screen, "Add a recipient" and "Close" take the width of their label instead of the full width; "Add a recipient" sits on the left under the recipients, "Close" on the right like the Cancel and Send buttons above it. Both stay outlined.
- Decided by: design review ([#704](https://github.com/linagora/twake-drive-mobile/issues/704)), alignment chosen by agent ([#705](https://github.com/linagora/twake-drive-mobile/pull/705)), to be confirmed by the designer.
- Why: full-width buttons left a lot of empty space at the bottom of the screen.
- Scope: mobile, share screen.

# Ask Chef Rung — Phase 1 development review

Based on Phase 0 PR #180 and latest main including item availability and Som Tam. This is a separate development branch; do not merge until reviewed.

- Optional secondary homepage button opens a native, keyboard-accessible dialog. Normal ordering is unchanged.
- Actual live catalogue prices and permitted modifier IDs. 43 draft profiles; flavour tags still need Chef Rung's approval.
- Availability checked on each recommendation search and again before opening existing customisation; failed requests and unavailable dishes block handoff. No live protein availability API yet; integrate when the Admin protein availability work is ready.
- Allergy/intolerance selection stops recommendations, never claims a dish is safe. Selected battered chicken wheat notice is explicit; complete allergen information remains in the menu and existing customisation. No dietary suitability inference.
- Customise uses existing guarded menu/customisation controls and selects the matching protein chip; customer confirms the order themselves. No direct basket injection, order writes, payment, loyalty or scheduler changes.
- Budget is per dish before extras; a from price may increase if another protein is selected. Spice matches explicit catalogue defaults only. No match never silently relaxes constraints.
- Phase 2 AI and analytics are out of scope. No personal data collection.

Acceptance: desktop/mobile, keyboard Escape and focus, matching/empty/error results, blocked item after search, allergy referral, actual modifier price and basket; normal checkout regression. Chef Rung to approve taste tags before launch.

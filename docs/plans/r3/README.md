# R3 plans

Shared rules and cross-plan ownership: [BRIEF.md](BRIEF.md). Research notes: [research/](research/).

| # | Feature | Plan | Wave | Depends on |
|---|---|---|---|---|
| 01 | Shortcuts reference + keymap registry | [01](01-shortcuts-reference.md) | 1 (merge core first) | — |
| 02 | Cmd/Ctrl-click multi-select + selection shortcuts | [02](02-multi-select.md) | 1 | 01 |
| 03 | Connect selected shapes (L) / group button | [03](03-connect-or-group.md) | 1 | 01, 02 (click order) |
| 04 | Theme hover effects + theme default node | [04](04-theme-hover-default.md) | 1 | default-styles thread |
| 05 | Auto-align: tidy up, auto-layout, Arrange menu | [05](05-auto-align.md) | 1 | 01 |
| 06 | GIF embed (assumed reading of "embed gi") | [06](06-gif-embed.md) | 1 | 04 motion helper |
| 07 | Flow play-through animation | [07](07-flow-playthrough.md) | 2 | 01, 04 motion helper |
| 08 | Fast build mode (Alt+Arrow / branch) | [08](08-fast-build.md) | 2 | 01, 03 |
| 09 | Text commands (#swimlane etc.) | [09](09-text-commands.md) | 2 | 01 |
| 10 | "+" on arrow end to add shape | [10](10-arrow-add-shape.md) | 3 | 08 placeNext |
| 11 | Guided tutorial | [11](11-guided-tutorial.md) | 3 (last) | all |

In-flight overlaps: default styles (04, 03, 08), elbow/fixed connection points (03, 05, 10), version history (minor), audience engagement PR #56 (07 v2 sync, 02 voting clicks), toolbar customization (11 anchors via data-tb-id).

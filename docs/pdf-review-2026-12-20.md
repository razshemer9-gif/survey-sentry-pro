# PDF review, 20.12.2026

First full run of the `report-pdf-qa` skill: 13 types, 69 pages, sample reports from
`qa/pdf` (8 findings each), read page by page by four reviewers. Branch `claude/site-design`.

Nothing was cut across a page, no `undefined` / `NaN` / `Invalid Date`, no reversed numbers
or dates, Heebo on every page.

## To fix (real defects)

| # | Types | What | Severity | Where |
|---|---|---|---|---|
| 1 | accessibility, general_safety (shared cover) | Cover photo stretched: fixed 400px height, full width, no fit. ~14% in real use (editor crops 698×400, printed 794 wide), worse for other shapes; also upscaled, so soft. | high | `PrintableReport.tsx:3157-3163`, crop size `ReportEditor.tsx:356` |
| 2 | education, form 8, welfare, bus stop, safety controller, element stability, risk | Table column headers print only on the first page of a table; continuation pages open on bare rows. | medium | header rows at `PrintableReport.tsx:2932`, `:1002`, `:2598`, `:1848`, `:2180`, `:1159`, `:2294`; the engine has no repeat |
| 3 | accessibility, general_safety | On every continuation page a square full-width rule is drawn over the first rounded card / priority band (orange-yellow bar on priority bands). | medium | `pdf-slices.ts:328-329` (`atHead`), drawn at `pdf-generate.ts:522-527` |
| 4 | welfare | State emblem in the ministry footer has black triangles in its bottom corners (PNG with no transparency) and is soft. | medium | asset `welfare-logos.ts:7` |
| 5 | accessibility_form_8_event | "שם המורשה:          חתימת המורשה" — the spaces collapse, so it reads as one label. | medium | `PrintableReport.tsx:604` |
| 6 | construction_ronit_farm | With no elements, the blank line of item 1 aligns to the far left (bidi of underscores). | medium | `PrintableReport.tsx:1553`, `:1653` |
| 7 | bus_stop | A row with two photos may break 8px into its top edge: empty framed strip at the foot of a page. Row numbers print ".1" in two-photo rows and "2." in others. | medium / low | `PrintableReport.tsx:1866-1871`, `:1843` |
| 8 | several | Smaller: double inner grid lines (education, form 8, 8b); green borders on the blue education header; dangling "—" / "מ.ר." with empty values (form 8); soft section drawing (bus stop); form 8 static text "מ-1001-10.000"; uneven table borders (welfare). | low | see reviewers' notes in the session |

## Questions for the owner

- Footer email on element stability, bus stop, Ronit and playground: `Info@shemerl.co.il`, next to
  `www.shemersafety.co.il` (`src/lib/element-stability.ts:40`). Is the address right?
- Safety controller prints nothing in "מצב" for not-applicable and pending (by design, tested);
  should it say "לא רלוונטי" like bus stop?
- Element stability: the heading "המתקנים נמצאו יציבים" follows a switch, not the rows, so it can
  sit above "לא תקין" rows. Derive it from the rows, or warn?
- Risk survey prints only the first photo of a hazard. Can a hazard hold more than one?
- Many reports put one finding per page (accessibility: 8 findings on 7 pages, 35-50% blank).
  Smaller photos / tighter cards, or keep as is?
- Form 8 types print the service מורשה's address/phone/email from the מתו"ס expert's fields.
- Welfare page 1 has no ministry footer while the others do; bus stop and welfare print no
  page numbers. As in the official forms?

## Gaps in the check page (fix in `qa/pdf/main.tsx`, not in the app)

- `signatureDate` must be in the app's format (`toLocaleDateString("he-IL")`), not ISO.
- Fill `includeInCost` so cost summaries print; a signature/stamp in settings and
  `form8ExpertSignature` so form 8 stamps print; form 8 fields.
- Playground reads `playFacilities` / `playDefects`, Ronit reads `ronitElements`: fill them.
- Element stability and safety controller statuses are binary: use compliant / non_compliant.
- Long title only when the template has none: force one long title for every type.
- The text on the placeholder photos is clipped on narrow shapes.

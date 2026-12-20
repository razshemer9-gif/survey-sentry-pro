---
name: report-pdf-qa
description: Check the quality of the PDF reports this app produces (all 13 survey types: accessibility, education safety, general safety, welfare, element stability, Ronit farm, risk survey, form 8 and its variants, bus stop, safety controller, playground 1498). Draws a sample report of every type with the app's own printable layout and PDF engine, shows each page, and walks a fixed checklist (Hebrew RTL, page breaks, photos, signatures, header and footer, file size). Use it before and after any change to PrintableReport, lib/pdf*, report types, banners, stamps or fonts, whenever the owner says a PDF looks wrong, and before merging anything that touches what a report prints.
---

# Report PDF check

A report is what the client receives. A change that looks fine in the editor can cut a
row in half on page 4 of a report type nobody opened. This skill makes every type, every
time, and looks at every page.

## 1. Draw the samples

```
npm run qa:pdf
```

Opens the check page at http://127.0.0.1:8094 (in the desktop app's Browser pane: the
launch entry `pdf-qa`). It runs in `--mode test`, on the dummy database address from
`.env.test`: nothing is read from or written to any real database, and the content is
made up. Never load a real client report into it without the owner's say-so.

**The page must be visible while it draws** (pane shown, tab in front). The PDF engine
waits for animation frames, and a hidden tab never gets them: the page then stops at
the type it is on.

Options in the address:

| | |
|---|---|
| `?type=general_safety` | one type only |
| `?items=20` | more findings (default 8): use 20+ to test long reports and many page breaks |
| `?empty=1` | the report exactly as a new one opens, nothing filled: shows how empty fields print |

When the title of the tab ends in "הסתיים", `window.__pdfQa.results` holds, per type:
pages, file size (KB), time (ms) and an error if the type failed.

Every page is also saved as `qa/pdf/out/<type>/page-NN.jpg` (not committed). Read them
as images to review; for a full review, split the types among a few subagents, each
reading its own folders, so the Browser pane is not shared.

## 2. Compare with the last good run

`qa/pdf/baseline.md` holds pages and size per type from the last approved run. A
difference is not a fault, but every difference needs a reason that the change
explains. A type that failed, or lost or gained pages that nothing explains, is
looked at first.

## 3. Look at every page

Zoom into each page image (the Browser pane's zoom on the figure, or open the image).
Check, for each type:

**Hebrew and direction**
- Text runs right to left; numbers, dates, phone numbers, ID and licence numbers are not
  reversed (`050-0000000`, `20.12.2026`, `12345`).
- Punctuation sits at the end of the Hebrew sentence (left side), not at its start.
- Mixed Hebrew/English/numbers in one line (an email, "1600×1000", a standard number such
  as ת"י 1498) reads in the right order.
- Quotation marks in abbreviations are right: מתו"ס, בע"מ, ת"ז.

**Page breaks**
- No line of text, table row, photo or signature is cut across two pages.
- A heading is never the last thing on a page with its content on the next one.
- A table that runs over a page repeats its column headers, where the type has them.
- No large empty area in the middle of the report unless the page really ends a part
  (cover, signature page).

**Header, footer, cover**
- The type's banner/header is on every page it belongs on, the footer too; page numbers
  where the type prints them, in order.
- The cover shows place, client, address, date, and the type's title as in
  `SURVEY_TYPES` (`pdfTitle`).
- The company logo and the type's own logo (welfare: the state emblem and the ministry
  logo) are sharp, not stretched.

**Content**
- Every finding filled in the sample appears, with its status, notes, field notes, cost
  and quantity where the type prints them; totals add up.
- Photos keep their shape (landscape stays landscape, portrait stays portrait, square
  stays square), are not blurred, and each photo's note is under its own photo.
- The signature and stamps print where the type puts them, once, at a readable size.
- Dates are Israeli (dd.mm.yyyy), money is ₪ with thousands separators.
- With `?empty=1`: an empty field prints as empty or as the type's own blank (e.g. a line
  to fill by hand). It never prints "undefined", "null", "NaN", "Invalid Date", or a made-up
  value.

**File**
- Every file well under **30 MB** (owner's rule for anything sent). At `?items=20` a
  type over ~10 MB is worth a note.
- Time per report: a type that takes far longer than the others is worth a note (phones
  are slower than this computer).

## 4. Report

To the owner, in short Hebrew, one line per problem: the type, the page, what is wrong,
and a screenshot of that page (zoomed). Then what you fixed and what is left. When a run
is approved, update `qa/pdf/baseline.md` with its numbers and the date.

## Where things are

- Printable layout: `src/components/PrintableReport.tsx` (all types).
- PDF engine: `src/lib/pdf-generate.ts` (html2canvas + jsPDF, A4 slices),
  `src/lib/pdf-slices.ts` (where pages break, what may not be cut: `data-pdf-no-break`),
  `src/lib/pdf-crisp.ts` (photos embedded sharp).
- Types and their titles: `SURVEY_TYPES` in `src/lib/types.ts`; how a new report starts:
  `newReport` in `src/lib/storage.ts`.
- The check page: `qa/pdf/` (`main.tsx` builds the samples).
- Tests for breaks and slices: `src/lib/pdf-slices.test.ts`, `src/lib/pdf.test.ts`. A fix
  to where pages break gets a test there too.

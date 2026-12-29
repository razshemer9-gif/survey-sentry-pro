import { describe, expect, it } from "vitest";
import { A4_H_MM, PX_PER_MM, a4ContentHeightPx, computeSlices, keepWithNext, openFrames, type FrameBox, type SliceInput } from "./pdf-slices";

const run = (patch: Partial<SliceInput>) =>
  computeSlices({ contentHeight: 1000, pageH: 400, noBreaks: [], pageBreaks: [], ...patch });

const covers = (slices: { top: number; height: number }[], contentHeight: number) => {
  let at = 0;
  for (const s of slices) {
    expect(s.top).toBe(at);
    expect(s.height).toBeGreaterThan(0);
    at = s.top + s.height;
  }
  expect(at).toBeGreaterThanOrEqual(contentHeight);
};

describe("computeSlices", () => {
  it("walks the document in order, leaving no gap and no overlap", () => {
    covers(run({}), 1000);
  });

  it("starts a new slice at every forced break", () => {
    const slices = run({ contentHeight: 900, pageH: 800, pageBreaks: [300, 600] });
    expect(slices.map((s) => s.top)).toEqual([0, 300, 600]);
  });

  it("honours a forced break even when the rest would fit in one slice", () => {
    const slices = run({ contentHeight: 200, pageH: 1000, pageBreaks: [120] });
    expect(slices.map((s) => s.top)).toEqual([0, 120]);
  });

  it("pulls a break back out of a card rather than splitting it", () => {
    const slices = run({ contentHeight: 1000, pageH: 400, noBreaks: [{ top: 380, bottom: 450 }] });
    expect(slices[0].height).toBe(380);
  });

  it("keeps pulling back when the move lands inside the card above", () => {
    // 395 sits inside the lower card; its top, 360, sits inside the upper one.
    const slices = run({
      contentHeight: 1000,
      pageH: 400,
      noBreaks: [{ top: 300, bottom: 370 }, { top: 360, bottom: 450 }],
    });
    expect(slices[0].height).toBe(300);
    for (const s of slices) {
      for (const card of [{ top: 300, bottom: 370 }, { top: 360, bottom: 450 }]) {
        const end = s.top + s.height;
        expect(card.top < end && card.bottom > end, `break at ${end} splits a card`).toBe(false);
      }
    }
  });

  it("lets a card taller than a page overflow rather than cutting it", () => {
    const slices = run({ contentHeight: 1000, pageH: 400, noBreaks: [{ top: 0, bottom: 520 }] });
    expect(slices[0].height).toBe(520);
  });

  // The regression that hung the tab: rounding could land the slice back on
  // the cursor it started from, so the loop never advanced and "הפק PDF" did
  // nothing at all.
  it("always advances, even when a break sits a fraction of a pixel ahead", () => {
    const slices = run({ contentHeight: 50.6, pageH: 400, noBreaks: [{ top: 0.2, bottom: 50.4 }], pageBreaks: [0.3] });
    covers(slices, 50.6);
    expect(slices.length).toBeLessThan(10);
  });

  it("advances through a run of cards that all start on fractions", () => {
    const noBreaks = Array.from({ length: 30 }, (_, i) => ({ top: i * 33.4, bottom: i * 33.4 + 33.1 }));
    const slices = computeSlices({ contentHeight: 1002, pageH: 200, noBreaks, pageBreaks: [100.2, 400.7] });
    covers(slices, 1002);
    expect(slices.length).toBeLessThan(40);
  });

  it("returns whole-pixel boundaries", () => {
    for (const s of run({ contentHeight: 997.3, pageH: 333.7 })) {
      expect(Number.isInteger(s.top)).toBe(true);
      expect(Number.isInteger(s.height)).toBe(true);
    }
  });

  // Form 8 ended on a page carrying nothing but the closing identification
  // block: it must not be split, so a break landing inside it pushed the whole
  // thing onto a page of its own with nothing after it.
  describe("a page with nothing but the closing block", () => {
    // A document of 1100 over pages of 500 breaks at 500 and 1000, and the
    // block at 1000..1100 is left alone on the third page.
    const base = { contentHeight: 1100, pageH: 500, pageBreaks: [] as number[] };
    const closing = { top: 1000, bottom: 1100 };
    const before = { top: 900, bottom: 1000 };

    it("pulls the card before it down, so the closing page is not a stub", () => {
      const slices = computeSlices({ ...base, noBreaks: [before, closing] });
      expect(slices.map((x) => x.top)).toEqual([0, 500, 900]);
      expect(slices[slices.length - 1].height).toBe(200);
      covers(slices, 1100);
    });

    it("leaves it alone when the closing page already carries content", () => {
      const slices = computeSlices({ ...base, contentHeight: 1400, noBreaks: [before] });
      expect(slices[slices.length - 1].height).toBeGreaterThanOrEqual(500 * 0.25);
      covers(slices, 1400);
    });

    it("never crosses a forced break to do it", () => {
      const slices = computeSlices({ ...base, pageBreaks: [1000], noBreaks: [before, closing] });
      expect(slices[slices.length - 1].top).toBe(1000);
      covers(slices, 1100);
    });

    it("never makes the closing page taller than a page", () => {
      // The card before the closing block is itself nearly a page tall, so
      // pulling it down would overflow — leave the pages as they are.
      const tall = { top: 520, bottom: 1000 };
      const slices = computeSlices({ ...base, noBreaks: [tall, closing] });
      expect(slices[slices.length - 1].top).toBe(1000);
      covers(slices, 1100);
    });
  });

  // Measured on a filled Form 8 (iPhone, pageH 2932): the two faults below
  // both produced a page ONE PIXEL tall, and the second of them was what kept
  // the stub page alive — the orphan fix looks at the page before the closing
  // one for a card to pull down, and a one-pixel page has none.
  describe("the pixel grid", () => {
    it("honours a fractional forced marker once, not twice", () => {
      // The marker at 932.03 ended its page at 932, then still read as ahead
      // of the cursor and opened a second page one pixel tall.
      const slices = run({ contentHeight: 3446, pageH: 2932, pageBreaks: [610.6875, 932.03125] });
      expect(slices.map((s) => s.top)).toEqual([0, 611, 932]);
      covers(slices, 3446);
    });

    it("does not page off a closing card that ends past the reported height", () => {
      // scrollHeight is rounded down, so the closing block ended 0.34px below
      // it: the end of the document read as a break inside the block, and the
      // block was pushed onto a page of its own.
      const closing = { top: 3676.359, bottom: 3810.344 };
      const slices = run({
        contentHeight: 3810,
        pageH: 2932,
        pageBreaks: [610.6875, 932.03125],
        noBreaks: [{ top: 3613.359, bottom: 3672.359 }, closing],
      });
      expect(slices.map((s) => s.top)).toEqual([0, 611, 932]);
      expect(slices[slices.length - 1].height).toBeGreaterThan(2932 * 0.25);
    });

    it("never emits a page too short to hold anything", () => {
      // A sweep over the real card list at every length the responses grow to.
      const cards = (n: number) => Array.from({ length: n }, (_, i) => ({
        top: 1139 + i * 55.375,
        bottom: 1139 + i * 55.375 + 55.375,
      }));
      for (let n = 1; n <= 40; n++) {
        const noBreaks = cards(n);
        const height = noBreaks[n - 1].bottom;
        const slices = computeSlices({
          contentHeight: Math.floor(height),
          pageH: 2932,
          noBreaks,
          pageBreaks: [610.6875, 932.03125],
        });
        for (const s of slices) {
          const forced = s.top === 0 || s.top === 611 || s.top === 932;
          expect(forced || s.height > 1, `page ${s.top}+${s.height} with n=${n}`).toBe(true);
        }
        covers(slices, Math.floor(height));
      }
    });
  });
});

describe("the A4 sheet", () => {
  it("fills a sheet without ever exceeding it", () => {
    const h = a4ContentHeightPx();
    expect(h).toBe(1122);
    // The whole point: a slice of this many pixels must fit on 297mm.
    expect(h / PX_PER_MM).toBeLessThanOrEqual(A4_H_MM);
    // And it must not waste a visible band at the foot of every page either.
    expect(h / PX_PER_MM).toBeGreaterThan(A4_H_MM - 1);
  });

  it("keeps room for the running header and footer on every page", () => {
    // A 123px banner and a 60px footer, each with its 6px gap.
    const reserved = 123 + 6 + 60 + 6;
    expect(a4ContentHeightPx(reserved)).toBe(1122 - reserved);
    expect((a4ContentHeightPx(reserved) + reserved) / PX_PER_MM).toBeLessThanOrEqual(A4_H_MM);
  });

  it("still returns a usable page when the bands are absurdly tall", () => {
    // A measurement gone wrong must not produce a zero- or negative-height
    // page: that is the slice height the capture loop spins on forever.
    expect(a4ContentHeightPx(5000)).toBe(200);
  });

  it("cuts a long report into whole sheets, the same way on every device", () => {
    // The accessibility survey that printed as ONE 1231mm page on a desktop
    // and as two pages on a phone. The page height no longer comes from the
    // device, so both now get the same sheets.
    const slices = computeSlices({
      contentHeight: 4654,
      pageH: a4ContentHeightPx(),
      noBreaks: [],
      pageBreaks: [],
    });
    expect(slices.length).toBe(5);
    covers(slices, 4654);
    for (const s of slices) expect(s.height).toBeLessThanOrEqual(a4ContentHeightPx());
  });

  it("lets a card taller than a sheet overrun it rather than cutting it", () => {
    // pdf-generate scales such a page down to fit the sheet; what matters
    // here is that the card is still handed over whole.
    const pageH = a4ContentHeightPx();
    const slices = computeSlices({
      contentHeight: 1600,
      pageH,
      noBreaks: [{ top: 0, bottom: 1600 }],
      pageBreaks: [],
    });
    expect(slices.length).toBe(1);
    expect(slices[0].height).toBe(1600);
    expect(slices[0].height).toBeGreaterThan(pageH);
  });
});

describe("keepWithNext", () => {
  const row = (top: number, h: number) => ({ top, bottom: top + h });

  it("joins a heading to the box that follows it", () => {
    const boxes = keepWithNext([row(100, 60)], [row(60, 36)], 1000);
    expect(boxes).toContainEqual({ top: 60, bottom: 160 });
  });

  it("moves the heading down with its first row rather than leaving it at the foot of a page", () => {
    // Column headers at 370–400, the first row at 404–470, a page of 400:
    // without the join the break falls at 400, right under the headers.
    const head = row(370, 30), first = row(404, 66);
    const alone = computeSlices({ contentHeight: 900, pageH: 400, noBreaks: [head, first], pageBreaks: [] });
    expect(alone[0].height).toBe(400);
    const joined = computeSlices({ contentHeight: 900, pageH: 400, noBreaks: keepWithNext([first], [head], 400), pageBreaks: [] });
    expect(joined[0].height).toBe(370);
  });

  it("chains headings: column headers, band, first row", () => {
    const head = row(300, 30), band = row(338, 40), first = row(380, 90);
    const boxes = keepWithNext([first], [head, band], 1000);
    expect(boxes).toContainEqual({ top: 338, bottom: 470 }); // band + row
    expect(boxes).toContainEqual({ top: 300, bottom: 470 }); // headers + band + row
  });

  it("does not build a box taller than a page", () => {
    const head = row(0, 30), huge = row(34, 990);
    const boxes = keepWithNext([huge], [head], 1000);
    expect(boxes).not.toContainEqual({ top: 0, bottom: 1024 });
    expect(boxes).toContainEqual(head); // still never cut itself
  });

  it("leaves a heading alone when nothing follows closely", () => {
    const head = row(0, 30);
    expect(keepWithNext([row(400, 50)], [head], 1000)).toEqual([row(400, 50), head]);
  });

  it("is not confused by the cells inside the heading or the box around it", () => {
    // A cell of the header row itself, and a wrapper that holds everything.
    const head = row(100, 30), cell = row(104, 20), wrapper = row(90, 600), first = row(134, 50);
    const boxes = keepWithNext([cell, wrapper, first], [head], 1000);
    expect(boxes).toContainEqual({ top: 100, bottom: 184 });
  });
});

describe("dropBlank", () => {
  // A 972px card that cannot follow the 55px of margin left above it: the
  // accessibility survey printed that margin as a sheet of its own, blank
  // but for the banner.
  const card = { top: 1048, bottom: 2020 };
  const input = { contentHeight: 2020, pageH: 993, noBreaks: [{ top: 0, bottom: 990 }, card], pageBreaks: [] };

  it("does not give a leftover margin a page of its own", () => {
    expect(computeSlices(input).map((s) => s.top)).toEqual([0, 993, 1048]);
    expect(computeSlices({ ...input, dropBlank: true })).toEqual([
      { top: 0, height: 993 },
      { top: 1048, height: 972 },
    ]);
  });

  it("keeps a short page that has something on it", () => {
    const withLine = { ...input, noBreaks: [...input.noBreaks, { top: 1000, bottom: 1020 }], dropBlank: true };
    expect(computeSlices(withLine).map((s) => s.top)).toEqual([0, 993, 1048]);
  });

  it("keeps a tall empty stretch, which the layout left open on purpose", () => {
    const slices = computeSlices({ contentHeight: 1500, pageH: 1000, noBreaks: [{ top: 0, bottom: 100 }, { top: 1400, bottom: 1500 }], pageBreaks: [400], dropBlank: true });
    // 400–1400 holds no box at all, but it is a whole page tall: it stays.
    expect(slices).toEqual([{ top: 0, height: 400 }, { top: 400, height: 1000 }, { top: 1400, height: 100 }]);
  });

  it("drops the margin after the last box rather than end on a blank sheet", () => {
    const slices = computeSlices({ contentHeight: 1040, pageH: 1000, noBreaks: [{ top: 0, bottom: 995 }], pageBreaks: [], dropBlank: true });
    expect(slices).toEqual([{ top: 0, height: 1000 }]);
  });

  it("still returns one page for a document with nothing in it", () => {
    expect(computeSlices({ contentHeight: 120, pageH: 1000, noBreaks: [], pageBreaks: [], dropBlank: true })).toEqual([{ top: 0, height: 120 }]);
  });
});

describe("frames a page break cuts through", () => {
  const table: FrameBox = { top: 100, bottom: 1500, left: 56, right: 738, color: "rgb(30, 58, 138)", width: 1 };

  it("closes a table at the foot of the sheet it leaves and opens it on the next", () => {
    expect(openFrames([table], 0, 900)).toEqual({ top: [], bottom: [table] });
    expect(openFrames([table], 900, 1800)).toEqual({ top: [table], bottom: [] });
  });

  it("leaves alone a frame that is on the other side of the cut", () => {
    expect(openFrames([table], 0, 100)).toEqual({ top: [], bottom: [] });
    expect(openFrames([table], 1500, 2000)).toEqual({ top: [], bottom: [] });
    expect(openFrames([table], 0, 1600).bottom).toEqual([]);
    expect(openFrames([table], 0, 50).bottom).toEqual([]);
  });

  it("draws again the rule of a table that ends right at the cut, which the cut may have taken", () => {
    // The last row's rule lies across the cut (1500.47 against 1500).
    expect(openFrames([{ ...table, bottom: 1500.47 }], 0, 1500).bottom).toHaveLength(1);
    expect(openFrames([table], 0, 1500).bottom).toHaveLength(1);
    expect(openFrames([table], 0, 1501).bottom).toHaveLength(1);
    // And the first row's on the sheet that follows.
    expect(openFrames([table], 100, 900).top).toHaveLength(1);
    expect(openFrames([table], 99.6, 900).top).toHaveLength(1);
  });

  it("does not add a rule a frame never had", () => {
    const sides: FrameBox = { ...table, ruledTop: false, ruledBottom: false };
    expect(openFrames([sides], 0, 1500).bottom).toEqual([]);
    expect(openFrames([sides], 100, 900).top).toEqual([]);
    // A cut through it still closes it.
    expect(openFrames([sides], 0, 900).bottom).toEqual([sides]);
  });

  it("draws the outer frame last, over a cell inside it", () => {
    const cell: FrameBox = { ...table, left: 100, right: 400, color: "rgb(226, 232, 240)" };
    expect(openFrames([table, cell], 0, 900).bottom).toEqual([cell, table]);
  });
});

describe("a part that ends at a forced break", () => {
  it("does not leave its closing block alone on a sheet", () => {
    // Rows fill the first sheet; the part's footer (60px) spills over, and a
    // forced break follows it.
    const rows = [0, 300, 600].map((top) => ({ top, bottom: top + 300 }));
    const footer = { top: 920, bottom: 980 };
    const slices = computeSlices({ contentHeight: 2000, pageH: 950, noBreaks: [...rows, footer], pageBreaks: [1000] });
    // The last row is taken down to the footer's sheet.
    expect(slices[0]).toEqual({ top: 0, height: 600 });
    expect(slices[1]).toEqual({ top: 600, height: 400 });
    expect(slices[2].top).toBe(1000);
  });
});

describe("a break above a card whose top is fractional", () => {
  it("ends the sheet on the whole pixel above the card, not inside it", () => {
    const slices = computeSlices({
      contentHeight: 1600, pageH: 900,
      noBreaks: [{ top: 0, bottom: 500 }, { top: 514.6, bottom: 1300 }],
      pageBreaks: [],
    });
    expect(slices[0]).toEqual({ top: 0, height: 514 });
  });
});

describe("a soft page break", () => {
  const base = { pageH: 1000, noBreaks: [], pageBreaks: [] };

  it("starts a page when the part before it fitted one", () => {
    expect(computeSlices({ ...base, contentHeight: 1500, softPageBreaks: [900] })).toEqual([
      { top: 0, height: 900 },
      { top: 900, height: 600 },
    ]);
  });

  it("is passed over when the part before it ran onto a second page", () => {
    // The part is 1100 tall: what ran over is followed by the next part on
    // the same page, instead of standing alone on one.
    expect(computeSlices({ ...base, contentHeight: 1600, softPageBreaks: [1100] })).toEqual([
      { top: 0, height: 1000 },
      { top: 1000, height: 600 },
    ]);
  });

  it("counts from the forced break before it", () => {
    expect(computeSlices({ ...base, contentHeight: 2600, pageBreaks: [500], softPageBreaks: [1300] })).toEqual([
      { top: 0, height: 500 },
      { top: 500, height: 800 },
      { top: 1300, height: 1000 },
      { top: 2300, height: 300 },
    ]);
  });
});

describe("a block kept whole only when that is cheap", () => {
  const input = (card: { top: number; bottom: number }, inner: { top: number; bottom: number }[]): SliceInput => ({
    contentHeight: card.bottom, pageH: 1000, noBreaks: inner, pageBreaks: [], softNoBreaks: [card],
  });

  it("moves to the next page when it leaves little room behind", () => {
    // Starts at 800 of 1000: moving it on leaves a fifth of the page empty.
    expect(computeSlices(input({ top: 800, bottom: 1300 }, [{ top: 800, bottom: 1050 }, { top: 1050, bottom: 1300 }]))).toEqual([
      { top: 0, height: 800 },
      { top: 800, height: 500 },
    ]);
  });

  it("runs over the break, between its own boxes, when moving it would leave the page mostly empty", () => {
    // Starts at 500: moving it on would leave half the page empty.
    expect(computeSlices(input({ top: 500, bottom: 1400 }, [{ top: 500, bottom: 900 }, { top: 900, bottom: 1400 }]))).toEqual([
      { top: 0, height: 900 },
      { top: 900, height: 500 },
    ]);
  });

  it("is not moved when it could not fit a page anyway", () => {
    expect(computeSlices(input({ top: 800, bottom: 2000 }, []))[0]).toEqual({ top: 0, height: 1000 });
  });
});

describe("a block with marked parts inside it, before a short closing page", () => {
  it("is not cut to give the closing page company", () => {
    // Clauses inside a box that must not split, then a sign-off that spilled over.
    const box = { top: 500, bottom: 940 };
    const clauses = [520, 660, 800].map((top) => ({ top, bottom: top + 130 }));
    const signOff = { top: 960, bottom: 1060 };
    const slices = computeSlices({ contentHeight: 1060, pageH: 1000, noBreaks: [...clauses, box, signOff], pageBreaks: [] });
    expect(slices).toEqual([{ top: 0, height: 500 }, { top: 500, height: 560 }]);
  });
});

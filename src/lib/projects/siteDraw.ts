/**
 * The site map's marks drawn on a 2D canvas: on the board (screen) and on the saved "photo with the marks" image.
 */
import type { Px } from "./geo";
import { noteText, type Mark, type MarkKind } from "./siteMarks";

/** Marks on a 2D context; `sp` maps photo pixels to the target. `scale` grows lines and text for the saved image. */
export function drawMarks(g: CanvasRenderingContext2D, marks: Mark[], byId: Map<string, MarkKind>, sp: (p: Px) => Px,
  o: { selected?: string | null; drawing?: string | null; scale: number; numbers?: Map<string, number> }) {
  const s = o.scale;
  for (const m of marks) {
    const k = byId.get(m.kind);
    if (!k || m.px.length === 0) continue;
    const pts = m.px.map(sp);
    const hi = m.id === o.selected || m.id === o.drawing;
    g.lineJoin = "round";
    if (k.shape !== "point" && pts.length > 1) {
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      if (k.shape === "ring" && m.id !== o.drawing && pts.length > 2) {
        g.closePath();
        g.fillStyle = k.color + (m.block ? "55" : "33");
        g.fill();
      }
      g.lineWidth = (hi ? 4 : 3) * s;
      g.strokeStyle = "#ffffff";
      g.stroke();
      g.lineWidth = (hi ? 2.5 : 1.8) * s;
      g.strokeStyle = k.color;
      g.stroke();
    }
    if (k.shape === "point" || m.id === o.drawing) {
      const r = (k.shape === "point" ? 8 : 4.5) * s;
      for (const p of pts) {
        g.beginPath();
        g.arc(p.x, p.y, r, 0, Math.PI * 2);
        g.fillStyle = k.color;
        g.fill();
        g.lineWidth = 2 * s;
        g.strokeStyle = "#fff";
        g.stroke();
      }
    } else if (!m.block) {
      // An area or a line: small corner dots, so its shape reads on the saved image.
      for (const p of pts) { g.beginPath(); g.arc(p.x, p.y, 2.5 * s, 0, Math.PI * 2); g.fillStyle = k.color; g.fill(); }
    }
    const label = [o.numbers?.get(m.id), noteText(k, m.text)].filter(Boolean).join(" ");
    if (label) {
      const at = k.shape === "ring"
        ? { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length }
        : { x: pts[0].x, y: pts[0].y - 12 * s };
      g.font = `bold ${13 * s}px Arial, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "bottom";
      g.direction = "rtl";
      g.lineWidth = 3.5 * s;
      g.strokeStyle = "#000";
      g.strokeText(label, at.x, at.y);
      g.fillStyle = "#fff";
      g.fillText(label, at.x, at.y);
    }
  }
}

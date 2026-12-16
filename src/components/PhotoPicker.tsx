import { useEffect, useRef, useState } from "react";
import { Camera, Maximize2, Upload, X } from "lucide-react";
import { fileToCompressedDataUrl } from "@/lib/image";
import { Button } from "@/components/ui/button";
import { PhotoEditor } from "@/components/PhotoEditor";
import { cn } from "@/lib/utils";

interface Props {
  value?: string;
  onChange?: (dataUrl: string | undefined) => void;
  /**
   * Append mode: the picker holds no photo of its own and hands over every
   * file that was picked, so the consultant can take one photo after another
   * — or choose a whole run of them out of the gallery in one go. Several
   * files arrive as ONE call, because a call per file would each be built on
   * the same stale list and only the last would survive.
   *
   * `large` says, photo by photo, which were marked to print enlarged.
   */
  onAdd?: (dataUrls: string[], large?: boolean[]) => void;
  className?: string;
  label?: string;
  aspect?: "video" | "square";
  removable?: boolean;
  /**
   * A single photo, taken or chosen, opens in the editor before it is added:
   * marked up, cropped, saved to the phone. A run of photos from the gallery
   * goes straight in — each can be opened afterwards from the report.
   */
  editable?: boolean;
  /** The editor offers to print the photo enlarged. Append mode only. */
  allowLarge?: boolean;
  /**
   * A stamp or a signature rather than a photograph: kept larger and with
   * far less JPEG loss. A photograph hides compression in its texture; the
   * fine print of a stamp — a licence number, a date — is exactly where it
   * shows, and the PDF now prints a stamp from these very pixels.
   */
  lineArt?: boolean;
  /**
   * No empty frame while there is no photo: the two buttons alone. Inside a
   * finding the frame was a third of the card's height and did nothing the
   * buttons under it do not do.
   */
  compact?: boolean;
}

export function PhotoPicker({
  value, onChange, onAdd, className, label = "הוסף תמונה", aspect = "video", removable = true, editable, allowLarge, lineArt, compact,
}: Props) {
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  /** A photo in the editor: one just picked, or the one already here. */
  const [editing, setEditing] = useState<{ src: string; fresh: boolean } | null>(null);
  // Whether this picker is still on screen. A photo takes a moment to be
  // made smaller, and in that moment its card can be folded or the editor
  // turned to another step.
  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => { onScreen.current = false; };
  }, []);

  async function handle(files?: FileList | null) {
    const picked = Array.from(files ?? []);
    if (picked.length === 0) return;
    const urls: string[] = [];
    for (const f of picked) urls.push(await (lineArt ? fileToCompressedDataUrl(f, 1800, 0.92) : fileToCompressedDataUrl(f)));
    // The photo editor opens on a photo just taken — but only a picker that
    // is still there can open it. One that has gone hands the photo over as
    // it is, so that a photo taken is never a photo lost.
    if (editable && urls.length === 1 && onScreen.current) {
      setEditing({ src: urls[0], fresh: true });
      return;
    }
    if (onAdd) onAdd(urls);
    else onChange?.(urls[0]);
  }

  function done(url: string, large: boolean) {
    setEditing(null);
    if (onAdd) onAdd([url], [large]);
    else onChange?.(url);
  }

  return (
    <div className={cn("space-y-2", className)}>
      {value ? (
        <div className={cn("relative w-full overflow-hidden rounded-2xl border border-border bg-muted", aspect === "video" ? "aspect-video" : "aspect-square")}>
          {editable ? (
            <button type="button" onClick={() => setEditing({ src: value, fresh: false })} className="block h-full w-full" aria-label="עריכת התמונה">
              <img src={value} alt="" className="h-full w-full object-cover" />
            </button>
          ) : (
            <img src={value} alt="" className="h-full w-full object-cover" />
          )}
          {removable && (
            <button
              type="button"
              onClick={() => onChange?.(undefined)}
              className="absolute top-2 left-2 grid h-9 w-9 place-items-center rounded-full bg-background/90 text-foreground shadow-elev"
              aria-label="הסר תמונה"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      ) : compact ? null : (
        <div className={cn("grid w-full place-items-center rounded-2xl border-2 border-dashed border-border bg-primary-soft/40 text-muted-foreground", aspect === "video" ? "aspect-video" : "aspect-square")}>
          <span className="text-sm">{label}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={() => camRef.current?.click()} className="gap-2">
          <Camera className="h-4 w-4" />
          מצלמה
        </Button>
        <Button type="button" variant="outline" onClick={() => galRef.current?.click()} className="gap-2">
          <Upload className="h-4 w-4" />
          גלריה
        </Button>
      </div>

      <input
        ref={camRef}
        type="file"
        accept="image/jpeg,image/png"
        capture="environment"
        className="hidden"
        onChange={(e) => { handle(e.target.files); e.target.value = ""; }}
      />
      <input
        ref={galRef}
        type="file"
        accept="image/*"
        multiple={!!onAdd}
        className="hidden"
        onChange={(e) => { handle(e.target.files); e.target.value = ""; }}
      />

      {editing && (
        <PhotoEditor
          src={editing.src}
          mode={editing.fresh ? "capture" : "edit"}
          allowLarge={allowLarge && !!onAdd}
          onCancel={() => setEditing(null)}
          onDone={done}
        />
      )}
    </div>
  );
}

/** The mark on a thumbnail that tells the photo prints enlarged. */
export function LargePhotoBadge() {
  return (
    <span
      className="pointer-events-none absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10.5px] font-semibold text-white"
      aria-label="מוגדלת בדוח"
    >
      <Maximize2 className="h-3 w-3" />
      מוגדלת
    </span>
  );
}

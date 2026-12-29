import { useRef, useState } from "react";
import { Camera, Images, Loader2, X } from "lucide-react";
import { fileToCompressedDataUrl } from "@/lib/image";
import { LargePhotoBadge } from "@/components/PhotoPicker";

const TILE =
  "flex h-16 w-16 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-border " +
  "text-muted-foreground hover:border-primary/50 hover:text-primary disabled:opacity-60";

/**
 * A row's photos as a strip of thumbnails, with two small tiles to add more:
 * the camera and the gallery.
 *
 * For forms with many rows (בקר בטיחות has over thirty), where PhotoPicker's
 * full-width box and two buttons on every row would bury the text. Tapping a
 * thumbnail opens it in the editor.
 *
 * There used to be one tile, which left it to the phone to offer the camera.
 * An iPhone does; a recent Android opens the gallery alone, and no photo could
 * be taken from the report (owner, 29.12.2026). So the camera is asked for by
 * name (`capture`), as PhotoPicker does.
 */
export function PhotoStrip({
  photos, large, onAdd, onEdit, onRemove, alt,
}: {
  photos: string[];
  large?: boolean[];
  onAdd: (urls: string[]) => void;
  onEdit: (index: number) => void;
  onRemove: (index: number) => void;
  alt: string;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function handle(files: FileList | null) {
    const picked = Array.from(files ?? []);
    if (!picked.length) return;
    setBusy(true);
    try {
      const urls: string[] = [];
      for (const f of picked) urls.push(await fileToCompressedDataUrl(f));
      onAdd(urls);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {photos.map((p, i) => (
        <div key={i} className="relative">
          <button type="button" onClick={() => onEdit(i)} aria-label="עריכת התמונה" className="block">
            <img src={p} alt={`${alt} ${i + 1}`} className="h-16 w-16 rounded-lg border border-border bg-muted object-cover" />
          </button>
          {large?.[i] && <LargePhotoBadge />}
          <button
            type="button"
            onClick={() => onRemove(i)}
            className="absolute -top-1.5 -left-1.5 grid h-6 w-6 place-items-center rounded-full bg-background text-foreground shadow-elev"
            aria-label="הסר תמונה"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
      <button type="button" disabled={busy} onClick={() => camera.current?.click()} className={TILE} aria-label="צילום תמונה">
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
        <span className="text-[11px] font-semibold leading-none">מצלמה</span>
      </button>
      <button type="button" disabled={busy} onClick={() => gallery.current?.click()} className={TILE} aria-label="בחירה מהגלריה">
        <Images className="h-5 w-5" />
        <span className="text-[11px] font-semibold leading-none">גלריה</span>
      </button>
      <input
        ref={camera}
        type="file"
        accept="image/jpeg,image/png"
        capture="environment"
        className="hidden"
        onChange={(e) => { handle(e.target.files); e.target.value = ""; }}
      />
      <input
        ref={gallery}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => { handle(e.target.files); e.target.value = ""; }}
      />
    </div>
  );
}

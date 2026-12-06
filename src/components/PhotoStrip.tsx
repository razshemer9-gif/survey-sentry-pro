import { useRef, useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import { fileToCompressedDataUrl } from "@/lib/image";
import { LargePhotoBadge } from "@/components/PhotoPicker";

/**
 * A row's photos as a strip of thumbnails, with one small tile to add more.
 *
 * For forms with many rows (בקר בטיחות has over thirty), where PhotoPicker's
 * full-width box and two buttons on every row would bury the text. The phone
 * offers camera or gallery from the one tile. Tapping a thumbnail opens it
 * in the editor.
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
  const input = useRef<HTMLInputElement>(null);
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
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className="grid h-16 w-16 place-items-center rounded-lg border-2 border-dashed border-border text-muted-foreground hover:border-primary/50 hover:text-primary disabled:opacity-60"
        aria-label="צרף תמונה"
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => { handle(e.target.files); e.target.value = ""; }}
      />
    </div>
  );
}

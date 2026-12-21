import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // An older phone, or a page the browser will not give the clipboard to.
    const box = document.createElement("textarea");
    box.value = text;
    box.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(box);
    box.select();
    const done = document.execCommand?.("copy") ?? false;
    box.remove();
    return done;
  }
}

/**
 * A report's number, SH-2026-00001. A tap copies it.
 *
 * A span and not a button, because in the lists it sits inside the link that
 * opens the report, where a button may not be; the tap is kept from the link.
 */
export function ReportNumberTag({ value, className, plain }: {
  value: string | null | undefined;
  className?: string;
  /** Only shown: where a tap already means something else. */
  plain?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!value) return null;
  const base = "inline-flex w-fit items-center gap-1 whitespace-nowrap font-semibold tabular-nums";
  if (plain) return <span dir="ltr" data-report-no={value} className={cn(base, className)}>{value}</span>;

  const copy = async (e: MouseEvent | KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!(await copyText(value))) { toast.error("לא ניתן היה להעתיק"); return; }
    setCopied(true);
    toast.success(`מספר הדוח הועתק: \u2066${value}\u2069`, { duration: 1500 });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };
  const Icon = copied ? Check : Copy;
  return (
    <span
      dir="ltr"
      role="button"
      tabIndex={0}
      data-report-no={value}
      aria-label={`העתקת מספר הדוח ${value}`}
      onClick={copy}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") void copy(e); }}
      className={cn(base, "relative cursor-pointer rounded-md after:absolute after:-inset-x-2 after:-inset-y-2 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current", className)}
    >
      {value}
      <Icon aria-hidden className="h-3 w-3 shrink-0 opacity-70" />
    </span>
  );
}

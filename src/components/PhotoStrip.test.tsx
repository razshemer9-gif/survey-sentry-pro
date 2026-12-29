import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/lib/image", () => ({ fileToCompressedDataUrl: vi.fn(async (f: File) => `data:${f.name}`) }));

import { PhotoStrip } from "./PhotoStrip";

const setup = () => {
  const onAdd = vi.fn();
  const { container } = render(<PhotoStrip photos={[]} alt="מתקן" onAdd={onAdd} onEdit={() => {}} onRemove={() => {}} />);
  const [camera, gallery] = [...container.querySelectorAll<HTMLInputElement>('input[type="file"]')];
  return { onAdd, camera, gallery };
};

describe("adding photos to a row", () => {
  // Android opens the gallery alone unless the camera is asked for by name.
  it("opens the camera from its own tile", () => {
    const { camera } = setup();
    expect(camera.getAttribute("capture")).toBe("environment");
    const click = vi.spyOn(camera, "click");
    fireEvent.click(screen.getByRole("button", { name: "צילום תמונה" }));
    expect(click).toHaveBeenCalled();
  });

  it("opens the gallery, several photos at a time, from the other", () => {
    const { gallery } = setup();
    expect(gallery.hasAttribute("capture")).toBe(false);
    expect(gallery.multiple).toBe(true);
    const click = vi.spyOn(gallery, "click");
    fireEvent.click(screen.getByRole("button", { name: "בחירה מהגלריה" }));
    expect(click).toHaveBeenCalled();
  });

  it("adds the photo that was taken", async () => {
    const { camera, onAdd } = setup();
    fireEvent.change(camera, { target: { files: [new File(["x"], "shot.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(["data:shot.jpg"]));
  });
});

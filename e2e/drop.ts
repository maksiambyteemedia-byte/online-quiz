import type { Locator } from "@playwright/test";

type FileSpec = { name: string; mimeType: string; buffer: Buffer };

/** What the browser sends when files are dragged onto an element, or pasted into it. */
async function send(target: Locator, files: FileSpec[], types: string[]) {
  const data = files.map((f) => ({ ...f, buffer: f.buffer.toString("base64") }));
  return target.evaluate(
    (element, { data, types }) => {
      const transfer = new DataTransfer();
      for (const f of data) {
        const bytes = Uint8Array.from(atob(f.buffer), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], f.name, { type: f.mimeType }));
      }
      const init = { bubbles: true, cancelable: true };
      return types.map((type) => {
        const event =
          type === "paste"
            ? new ClipboardEvent(type, { ...init, clipboardData: transfer })
            : new DragEvent(type, { ...init, dataTransfer: transfer });
        element.dispatchEvent(event);
        // Not prevented = the browser would open the file and leave the page.
        return event.defaultPrevented;
      });
    },
    { data, types },
  );
}

export const dragOver = (target: Locator, files: FileSpec[]) => send(target, files, ["dragover"]);
export const drop = (target: Locator, files: FileSpec[]) =>
  send(target, files, ["dragover", "drop"]);
export const paste = (target: Locator, files: FileSpec[]) => send(target, files, ["paste"]);

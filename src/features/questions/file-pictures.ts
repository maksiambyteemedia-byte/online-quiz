import type { FilePicture } from "@/lib/domain/question-file";
import { uploadQuestionImage } from "@/lib/images/upload-question-image";

/**
 * Takes the pictures of a question paper out of the file the teacher chose, in the browser: the
 * server only says where they are. They are then uploaded like any picture a teacher adds.
 */

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
};
/** Longest side of a drawing cut out of a PDF. */
const DRAWN_SIDE = 1500;

type Cut = (picture: FilePicture) => Promise<File>;

async function openDocx(bytes: Uint8Array): Promise<Cut> {
  const { unzipSync } = await import("fflate");
  return async (picture) => {
    if (picture.kind !== "docx") throw new Error("Not a Word picture");
    const data = unzipSync(bytes, { filter: (f) => f.name === picture.path })[picture.path];
    if (!data) throw new Error("Picture not found");
    const type = TYPES[picture.path.split(".").pop()!.toLowerCase()];
    const file = new File([new Uint8Array(data)], "picture", { type });
    return type === "image/bmp" ? toPng(await createImageBitmap(file)) : file;
  };
}

async function openPdf(bytes: Uint8Array): Promise<Cut> {
  const { getDocument } = await import("unpdf/pdfjs");
  const pdf = await getDocument({ data: bytes, verbosity: 0 }).promise;
  return async (picture) => {
    if (picture.kind !== "pdf") throw new Error("Not a PDF picture");
    const page = await pdf.getPage(picture.page);
    const [left, bottom, right, top] = picture.box;
    const scale = Math.min(4, DRAWN_SIDE / Math.max(right - left, top - bottom));
    const viewport = page.getViewport({ scale });
    const [x0, y0] = viewport.convertToViewportPoint(left, bottom) as [number, number];
    const [x1, y1] = viewport.convertToViewportPoint(right, top) as [number, number];
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(Math.abs(x1 - x0));
    canvas.height = Math.ceil(Math.abs(y1 - y0));
    await page.render({
      canvas,
      viewport,
      background: "#ffffff",
      transform: [1, 0, 0, 1, -Math.min(x0, x1), -Math.min(y0, y1)],
    }).promise;
    return canvasFile(canvas);
  };
}

function toPng(bitmap: ImageBitmap): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvasFile(canvas);
}

const canvasFile = (canvas: HTMLCanvasElement) =>
  new Promise<File>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(new File([blob], "picture.png", { type: "image/png" }))
          : reject(new Error("The picture could not be drawn")),
      "image/png",
    ),
  );

/** Reports the id of each uploaded picture; null = it could not be taken over. */
export async function copyPictures(
  file: File,
  wanted: readonly { key: string; picture: FilePicture }[],
  onDone: (key: string, imageId: string | null) => void,
): Promise<void> {
  let cut: Cut;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    cut = await (wanted[0]?.picture.kind === "pdf" ? openPdf(bytes) : openDocx(bytes));
  } catch (error) {
    console.error("Pictures of the question file could not be opened", error);
    for (const { key } of wanted) onDone(key, null);
    return;
  }
  for (const { key, picture } of wanted) {
    try {
      const result = await uploadQuestionImage(await cut(picture));
      onDone(key, result.ok ? result.id : null);
    } catch (error) {
      console.error("A picture of the question file could not be copied", error);
      onDone(key, null);
    }
  }
}

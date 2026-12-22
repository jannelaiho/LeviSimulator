const NAME = () => `greetings-from-levi-${Date.now()}.png`;

export function downloadPhoto(url: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = NAME();
  a.click();
}

export function photoFile(url: string): File {
  const bytes = Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
  return new File([bytes], NAME(), { type: "image/png" });
}

const SHEET_OPEN_OR_CLOSED = ["InvalidStateError", "AbortError"];

/** iPhones ask about every download, and only the share sheet can put a picture in Photos. */
export async function keepPhoto(url: string): Promise<void> {
  const files = [photoFile(url)];
  if (!navigator.canShare?.({ files })) return downloadPhoto(url);
  try {
    await navigator.share({ files });
  } catch (e) {
    if (!SHEET_OPEN_OR_CLOSED.includes((e as Error)?.name)) downloadPhoto(url);
  }
}

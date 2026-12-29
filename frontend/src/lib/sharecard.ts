/** A picture of a result, drawn in the browser: nothing is uploaded and no server is involved. */
export type ShareCard = {
  kicker: string;
  title: string;
  /** the one number or short phrase to remember */
  big: string;
  lines: string[];
  color?: string;
  file: string;
};

const W = 1200;
const H = 630;
const PAD = 72;

/** Break text into lines no wider than `max`, using the given measure. The last line allowed is cut with an ellipsis. */
export function wrap(text: string, max: number, limit: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (!line || measure(next) <= max) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length <= limit) return out;
  let last = out[limit - 1];
  while (last && measure(`${last}…`) > max) last = last.slice(0, -1);
  return [...out.slice(0, limit - 1), `${last.trimEnd()}…`];
}

export function draw(canvas: HTMLCanvasElement, card: ShareCard): void {
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("canvas is not available");
  const accent = card.color ?? "#ef4444";
  const sans = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  c.fillStyle = "#050505";
  c.fillRect(0, 0, W, H);
  const glow = c.createRadialGradient(W, H, 0, W, H, 760);
  glow.addColorStop(0, accent);
  glow.addColorStop(1, "transparent");
  c.globalAlpha = 0.32;
  c.fillStyle = glow;
  c.fillRect(0, 0, W, H);
  c.globalAlpha = 0.12; // speed lines, the site's own motif
  c.strokeStyle = "#ffffff";
  c.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    c.beginPath();
    c.moveTo(620 + i * 70, H);
    c.lineTo(860 + i * 70, 0);
    c.stroke();
  }
  c.globalAlpha = 1;
  c.fillStyle = accent;
  c.fillRect(0, 0, 12, H);

  const put = (text: string, font: string, colour: string, y: number) => {
    c.font = font;
    c.fillStyle = colour;
    c.fillText(text, PAD, y);
  };
  put(card.kicker.toUpperCase(), `600 24px ${sans}`, "#a1a1aa", 92);
  c.font = `italic 900 58px ${sans}`;
  const title = wrap(card.title, W - PAD * 2, 2, (s) => c.measureText(s).width);
  title.forEach((line, i) => put(line, `italic 900 58px ${sans}`, "#ffffff", 164 + i * 62));
  let y = 164 + title.length * 62 + 74;
  put(card.big, `900 104px ${sans}`, accent, y);
  y += 60;
  for (const text of card.lines.slice(0, 3)) {
    c.font = `400 30px ${sans}`;
    const [line] = wrap(text, W - PAD * 2, 1, (s) => c.measureText(s).width);
    put(line, `400 30px ${sans}`, "#d4d4d8", y);
    y += 42;
  }
  put("F1 for F1 · unofficial fan project", `600 22px ${sans}`, "#a1a1aa", H - 44);
}

export type ShareOutcome = "shared" | "saved" | "cancelled";

/** Opens the phone's share sheet where there is one, otherwise saves the picture. */
export async function share(card: ShareCard, url: string): Promise<ShareOutcome> {
  const canvas = document.createElement("canvas");
  draw(canvas, card);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("the picture could not be made");
  const file = new File([blob], `${card.file}.png`, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: card.title, text: `${card.title}: ${card.big}`, url });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      // sharing was refused (for example inside an embedded page): saving still works
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return "saved";
}

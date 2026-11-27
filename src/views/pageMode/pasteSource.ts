// What the clipboard holds as files to import. Safari often copies a web image or PDF as a link or as HTML rather
// than as the file itself: then the file is downloaded (through Obsidian, so no CORS limits).

/** Downloads a URL (the host's requestUrl). */
export type FetchUrl = (url: string) => Promise<{ data: ArrayBuffer; type: string }>;

const sniff = (b: Uint8Array): string | null =>
  b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46
    ? 'application/pdf'
    : b[0] === 0x89 && b[1] === 0x50
      ? 'image/png'
      : b[0] === 0xff && b[1] === 0xd8
        ? 'image/jpeg'
        : b[0] === 0x47 && b[1] === 0x49
          ? 'image/gif'
          : b[8] === 0x57 && b[9] === 0x45
            ? 'image/webp'
            : null;

const nameFor = (type: string): string => (type === 'application/pdf' ? 'clipboard.pdf' : `clipboard.${type.split('/')[1] ?? 'png'}`);

/** A link in copied text or HTML: an image's source first, then any http(s) or data: URL. */
export function linkIn(html: string, text: string): string | null {
  const img = /<img[^>]+src\s*=\s*["']([^"']+)["']/i.exec(html)?.[1];
  if (img) return img.replace(/&amp;/g, '&');
  const a = /<a[^>]+href\s*=\s*["']([^"']+)["']/i.exec(html)?.[1];
  if (a && /^https?:/i.test(a)) return a.replace(/&amp;/g, '&');
  const url = /(https?:\/\/\S+|data:[a-z/+.-]+;base64,[A-Za-z0-9+/=]+)/i.exec(text)?.[1];
  return url ?? null;
}

async function download(url: string, fetchUrl: FetchUrl | undefined): Promise<File | null> {
  let data: ArrayBuffer;
  let type: string;
  if (url.startsWith('data:')) {
    const res = await fetch(url);
    data = await res.arrayBuffer();
    type = res.headers.get('content-type') ?? '';
  } else if (fetchUrl) ({ data, type } = await fetchUrl(url));
  else return null;
  const kind = sniff(new Uint8Array(data.slice(0, 12))) ?? (/^(image\/|application\/pdf)/.test(type) ? type.split(';')[0] : null);
  return kind ? new File([data], nameFor(kind), { type: kind }) : null;
}

/** Images and PDFs on the clipboard (navigator.clipboard.read; needs a tap to allow it on iOS). */
export async function clipboardFiles(fetchUrl?: FetchUrl): Promise<File[]> {
  const files: File[] = [];
  let html = '';
  let text = '';
  for (const item of await navigator.clipboard.read()) {
    const type =
      item.types.find((t) => t === 'application/pdf' || t === 'com.adobe.pdf') ??
      item.types.find((t) => t.startsWith('image/'));
    if (type) {
      const blob = await item.getType(type);
      const kind = type === 'com.adobe.pdf' ? 'application/pdf' : type;
      files.push(new File([blob], nameFor(kind), { type: kind }));
      continue;
    }
    if (item.types.includes('text/html')) html += await (await item.getType('text/html')).text();
    for (const t of ['text/uri-list', 'text/plain'])
      if (item.types.includes(t)) text += `${await (await item.getType(t)).text()}\n`;
  }
  if (files.length === 0) {
    const link = linkIn(html, text);
    const file = link ? await download(link, fetchUrl) : null;
    if (file) files.push(file);
  }
  return files;
}

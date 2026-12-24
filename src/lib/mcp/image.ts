import { lookup } from "node:dns/promises";
import { BlockList, isIPv6 } from "node:net";
import { createHash } from "node:crypto";
import { UserError } from "./store";

const MAX_BYTES = 15 * 1024 * 1024;

// The server downloads a URL someone typed, so it must never reach internal addresses.
const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) blocked.addSubnet(net, bits, "ipv4");
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

async function assertPublic(url: URL) {
  if (url.protocol !== "https:" || url.port || url.username) throw new UserError("Use a normal https:// image link.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const ips = await lookup(host, { all: true }).catch(() => []);
  if (!ips.length) throw new UserError(`Could not find the site ${url.hostname}.`);
  for (const { address } of ips)
    if (isIPv6(address) ? !publicV6.check(address, "ipv6") : blocked.check(address, "ipv4"))
      throw new UserError("That address is not a public website.");
}

async function download(link: string): Promise<Buffer> {
  // A Google Drive share link points at a viewer page; ask for the file itself.
  const drive = link.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/)?.[1];
  let url = new URL(drive ? `https://drive.google.com/uc?export=download&id=${drive}` : link);
  for (let hop = 0; hop < 5; hop++) {
    await assertPublic(url);
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), cache: "no-store" });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      url = new URL(next, url);
      continue;
    }
    if (!res.ok || !res.body) throw new UserError(`The image link answered with an error (${res.status}).`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new UserError("The image is larger than 15 MB.");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  throw new UserError("The image link redirects too many times.");
}

/** Download an image and turn it into a web-sized WebP. */
export async function fetchImage(link: string, name: string) {
  const input = await download(link);
  const sharp = (await import("sharp")).default;
  const img = sharp(input);
  const meta = await img.metadata().catch(() => null);
  if (!meta || !["jpeg", "png", "webp", "heif", "avif"].includes(meta.format ?? ""))
    throw new UserError("That link is not a JPG, PNG, WebP or AVIF photo. For Google Drive, share it as 'Anyone with the link'.");
  const { data, info } = await img
    .rotate()
    .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true });
  const file = `${name}-${createHash("sha256").update(data).digest("hex").slice(0, 8)}.webp`;
  return { path: `/uploads/${file}`, data, width: info.width, height: info.height };
}

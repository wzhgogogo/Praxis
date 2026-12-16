import sharp from "sharp";
import type { SharedRestaurantResults } from "../application/shared-restaurant-results.js";

const width = 1200;
const height = 630;
const defaultImagePath = "/assets/og-default.png";
const brandDescription = "Ask Keenway for restaurant options across Japan and verified booking details.";
const font = "DejaVu Sans, Noto Sans CJK JP, Hiragino Sans, IPA Gothic, sans-serif";

export function escapePreview(value: string): string {
  return value.replace(/[&<>"']/g, character => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[character]!));
}

export function socialPreview(input: {
  origin: string; canonicalOrigin?: string; path: string; title: string; description: string;
  type?: "article" | "website"; image?: string; imageAlt?: string;
}): string {
  const url = new URL(input.path, input.canonicalOrigin ?? input.origin).href;
  const image = new URL(input.image ?? defaultImagePath, input.origin).href;
  const alt = input.imageAlt ?? "Keenway, restaurant planning in Japan";
  const tags = {
    "og:site_name":"Keenway", "og:title":input.title, "og:description":input.description, "og:url":url,
    "og:type":input.type ?? "website", "og:image":image, "og:image:width":String(width), "og:image:height":String(height), "og:image:alt":alt,
    "twitter:card":"summary_large_image", "twitter:title":input.title, "twitter:description":input.description, "twitter:image":image, "twitter:image:alt":alt,
  };
  return `<link rel="canonical" href="${escapePreview(url)}">\n` + Object.entries(tags).map(([name,value]) =>
    `<meta ${name.startsWith("og:") ? "property" : "name"}="${name}" content="${escapePreview(value)}">`).join("\n");
}

export function sharedDescription(snapshot: SharedRestaurantResults): string {
  const count = snapshot.restaurants.length;
  return `${count} ${count === 1 ? "restaurant" : "restaurants"} shared on Keenway. See the original results and check current availability.`;
}

export function shareJst(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Tokyo",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value)) + " JST";
}

function line(value: string, max: number): string {
  const characters = Array.from(value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim());
  return escapePreview(characters.length > max ? characters.slice(0,max-1).join("")+"…" : characters.join(""));
}

export function previewSvg(snapshot?: SharedRestaurantResults): string {
  const items = snapshot?.restaurants.slice(0,3).map((restaurant,index) => {
    const y=292+index*71;
    const summary=restaurant.slots[0]
      ? "Past result · "+shareJst(restaurant.slots[0].dateTime)
      : "Restaurant recommendation";
    return `<text x="84" y="${y}" font-size="32" font-weight="600">${line(restaurant.name, 31)}</text>
<text x="85" y="${y+29}" fill="#5F6275" font-size="21">${line(summary,63)}</text>`;
  }).join("") ?? `<text x="80" y="365" fill="#5F6275" font-size="31">${line(brandDescription, 66)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#fff"/><rect width="1200" height="12" fill="#3D5AFE"/>
<g font-family="${font}" fill="#15172B">
  <text x="80" y="111" font-size="42" font-weight="700">Keenway</text>
  <rect x="294" y="75" width="9" height="37" fill="#3D5AFE"/>
  <text x="80" y="${snapshot ? 206 : 290}" font-size="49" font-weight="700">${line(snapshot?.title ?? "Restaurant planning in Japan", 43)}</text>
  ${items}
  <path d="M80 535 H1120" stroke="#E3E5EC"/>
  <text x="80" y="583" fill="#3D5AFE" font-size="25">keenway.app</text>
  ${snapshot && snapshot.restaurants.some(restaurant => restaurant.slots.length) ? '<text x="1120" y="583" text-anchor="end" fill="#5F6275" font-size="23">Availability may have changed</text>' : ""}
</g></svg>`;
}

let defaultImage: Promise<Buffer> | undefined;
export function defaultPreviewImage(): Promise<Buffer> {
  return defaultImage ??= sharp(Buffer.from(previewSvg())).png().toBuffer().catch(error => {
    defaultImage = undefined;
    throw error;
  });
}

const images = new Map<string, Promise<Buffer>>();
export function sharedPreviewImage(token: string, snapshot: SharedRestaurantResults): Promise<Buffer> {
  const image = images.get(token) ?? sharp(Buffer.from(previewSvg(snapshot))).png().toBuffer().catch(error => {
    images.delete(token);
    throw error;
  });
  images.delete(token);
  images.set(token, image);
  if (images.size > 64) images.delete(images.keys().next().value!);
  return image;
}

export const JAPAN_PREFECTURE_SLUGS = (
  "hokkaido aomori iwate miyagi akita yamagata fukushima ibaraki tochigi gunma saitama chiba tokyo kanagawa "
  + "niigata toyama ishikawa fukui yamanashi nagano gifu shizuoka aichi mie shiga kyoto osaka hyogo nara wakayama "
  + "tottori shimane okayama hiroshima yamaguchi tokushima kagawa ehime kochi fukuoka saga nagasaki kumamoto oita miyazaki kagoshima okinawa"
).split(" ");

type AddressComponent = { longText: string; shortText?: string; types: readonly string[] };
type AddressObservation = { addressComponents?: readonly AddressComponent[]; formattedAddress?: string; location?: {latitude?: number; longitude?: number} };
const japanesePrefectureNames = (
  "北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 "
  + "新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 "
  + "鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県"
).split(" ");
const japanesePrefectures = new RegExp("^(" + japanesePrefectureNames.join("|") + ")", "u");
const prefectureSlugs = JAPAN_PREFECTURE_SLUGS.join("|");
const prefecture = new RegExp("^(" + prefectureSlugs + ")(?:[ -]?(?:ken|fu|to)| prefecture)?$", "iu");
const englishPrefectureAddress = new RegExp("(?:^|[,\\s])(" + prefectureSlugs + ")(?:[ -]?(?:ken|fu|to)| prefecture)?(?=,|\\s|$)", "iu");
const japaneseCountry = /^(?:JP|Japan|日本)$/iu;

export function observedJapanCountry(addressComponents?: readonly AddressComponent[]): boolean | undefined {
  const countries = addressComponents?.filter(component => component.types.includes("country")) ?? [];
  if (!countries.length) return undefined;
  return countries.every(country => japaneseCountry.test((country.shortText ?? country.longText).normalize("NFKC").trim()));
}

/** Unknown or conflicting address evidence must not exclude an observed outlet. */
export function observedJapanPrefectureSlug(address: string): string | undefined {
  const normalized = address.normalize("NFKC").trim();
  const postalPrefix = /^(?:〒?\s*\d{3}-?\d{4}[、,\s]*)/u;
  const japanese = japanesePrefectures.exec(normalized.replace(/^(?:日本|Japan)[、,\s]*/iu, "").replace(postalPrefix, ""))?.[1];
  const parts = normalized.normalize("NFKD").replace(/\p{M}/gu, "").split(/[,、]/u);
  const slugs = new Set(parts.flatMap(part => {
    const locality = part.trim().replace(postalPrefix, "").replace(/\s+\d{3}-?\d{4}$/u, "").trim();
    const match = prefecture.exec(locality);
    return match ? [match[1]!.toLowerCase()] : [];
  }));
  if (japanese) slugs.add(JAPAN_PREFECTURE_SLUGS[japanesePrefectureNames.indexOf(japanese)]!);
  return slugs.size === 1 ? [...slugs][0] : undefined;
}

export function inJapan({addressComponents, formattedAddress, location}: AddressObservation): boolean {
  if (location?.latitude !== undefined && location.longitude !== undefined
    && !possiblyJapaneseCoordinates({ latitude: location.latitude, longitude: location.longitude })) return false;
  const country = observedJapanCountry(addressComponents);
  if (country !== undefined) return country;
  const admin = addressComponents?.filter(component => component.types.includes("administrative_area_level_1")) ?? [];
  if (admin.some(({longText}) => prefecture.test(longText.normalize("NFKC").trim()) || japanesePrefectures.test(longText.trim()))) return true;
  const address = formattedAddress?.normalize("NFKC").trim() ?? "";
  return /(?:^|[\s,])Japan(?=[\s,]|$)|日本|〒/iu.test(address)
    || japanesePrefectures.test(address.replace(/^\d{3}-?\d{4}\s*/u,""))
    || englishPrefectureAddress.test(address);
}

/** A rejection bound only. A point inside the rectangle has no inferred country. */
export function possiblyJapaneseCoordinates({latitude, longitude}: {latitude: number; longitude: number}): boolean {
  return latitude >= 20 && latitude <= 46 && longitude >= 122 && longitude <= 155;
}

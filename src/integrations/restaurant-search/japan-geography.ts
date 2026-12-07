export const JAPAN_PREFECTURE_SLUGS = (
  "hokkaido aomori iwate miyagi akita yamagata fukushima ibaraki tochigi gunma saitama chiba tokyo kanagawa "
  + "niigata toyama ishikawa fukui yamanashi nagano gifu shizuoka aichi mie shiga kyoto osaka hyogo nara wakayama "
  + "tottori shimane okayama hiroshima yamaguchi tokushima kagawa ehime kochi fukuoka saga nagasaki kumamoto oita miyazaki kagoshima okinawa"
).split(" ");

type AddressComponent = { longText: string; shortText?: string; types: readonly string[] };
type AddressObservation = { addressComponents?: readonly AddressComponent[]; formattedAddress?: string; location?: {latitude?: number; longitude?: number} };
const japanesePrefectures = new RegExp("^(?:北海道|東京都|京都府|大阪府|(?:青森|岩手|宮城|秋田|山形|福島|茨城|栃木|群馬|埼玉|千葉|神奈川|新潟|富山|石川|福井|山梨|長野|岐阜|静岡|愛知|三重|滋賀|兵庫|奈良|和歌山|鳥取|島根|岡山|広島|山口|徳島|香川|愛媛|高知|福岡|佐賀|長崎|熊本|大分|宮崎|鹿児島|沖縄)県)", "u");
const prefecture = new RegExp("^(?:" + JAPAN_PREFECTURE_SLUGS.join("|") + ")(?:[ -]?(?:ken|fu|to)| prefecture)?$", "iu");
const englishPrefectureAddress = new RegExp("(?:^|[,\\s])(?:" + JAPAN_PREFECTURE_SLUGS.join("|") + ")(?:[ -]?(?:ken|fu|to)| prefecture)?(?=,|\\s|$)", "iu");
const japaneseCountry = /^(?:JP|Japan|日本)$/iu;

export function observedJapanCountry(addressComponents?: readonly AddressComponent[]): boolean | undefined {
  const countries = addressComponents?.filter(component => component.types.includes("country")) ?? [];
  if (!countries.length) return undefined;
  return countries.every(country => japaneseCountry.test((country.shortText ?? country.longText).normalize("NFKC").trim()));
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

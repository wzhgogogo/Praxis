export const KEENWAY_SITE_ORIGIN = "https://keenway.app";
export const GUIDES_PATH = "/guides";

const home = KEENWAY_SITE_ORIGIN + "/";

export const JAPAN_DINING_GUIDES = [
  {
    path: GUIDES_PATH + "/book-restaurants-in-japan",
    title: "Why Booking Restaurants in Japan Is So Hard—and How to Skip the Hassle",
    description: "Tired of juggling Tabelog, TableCheck, and complicated Japanese reservation rules? Just tell Keenway what you want and get verified restaurant options.",
    body: `  <p>Finding and booking a good restaurant in Japan shouldn't feel like a part-time job—yet for most travelers, it does.</p>
  <p>Even a simple dinner request quickly turns into twenty open tabs. You check ratings on Google Maps, cross-check Tabelog (whose clunky interface and Japanese-only forms feel built to test your patience), then hunt across TableCheck, OMAKASE, and restaurant websites just to see if a table exists.</p>
  <p>Once you finally find a spot, the real friction starts: Japanese phone number walls, strict cancellation policies, hidden course rules, and booking windows that open at odd hours in JST. Add a group or a dietary restriction, and half your trip planning is gone before you even eat.</p>
  <p><strong>That's why we built <a href="${home}">Keenway</a>.</strong></p>
  <p>Instead of clicking through five different booking sites and decoding fine print yourself, just tell <a href="${home}">Keenway</a> what you want in plain English—city, budget, vibe, group size, or dietary needs. You get curated restaurant options across Japan with verified booking details, so you can stop researching and actually enjoy dinner.</p>`,
    cta: "Try Keenway",
  },
  {
    path: GUIDES_PATH + "/group-and-kid-friendly-restaurants-japan",
    title: "Booking Restaurants in Japan for Groups & Kids Without Hitting Dead Ends",
    description: "Counter-only seating, 4-person booking caps, and age minimums make group and family dining tricky in Japan. Here is how to find tables that actually fit.",
    body: `  <p>Dining in Japan is famously built for pairs and solo guests. Many of the highest-rated sushi bars, yakitori joints, and izakayas only have 8 to 12 seats around a single counter—which turns a simple dinner for five or six into a frustrating search.</p>
  <p>Even when a restaurant looks open online, group and family rules often hide in the fine print. Online booking forms frequently cap parties at four guests and require a Japanese phone call for larger tables. For families traveling with children, the hurdles stack up further: many upscale counters enforce minimum age policies (often 10 or 12 and up), require children to order a full adult course, or only allow kids inside a reserved private room (<em>koshitsu</em>) with an extra room fee.</p>
  <p>Splitting your group across two reservations or showing up unannounced rarely works in Tokyo, Kyoto, or Osaka, where kitchens plan seating tightly around each time slot.</p>
  <p>Instead of opening twenty listings only to get blocked at the final step, tell <a href="${home}">Keenway</a> your exact party size, kids' ages, neighborhood, and budget. <a href="${home}">Keenway</a> surfaces restaurants across Japan that genuinely welcome groups and families, complete with verified booking rules.</p>`,
    cta: "Try Keenway →",
  },
  {
    path: GUIDES_PATH + "/gluten-free-and-vegan-restaurants-japan",
    title: "Gluten-Free & Vegan Dining in Japan: Avoiding Hidden Wheat and Dashi",
    description: "Hidden wheat in soy sauce and fish dashi in vegetable dishes make gluten-free and vegan dining tricky in Japan. Find restaurants with verified dietary options.",
    body: `  <p>Eating gluten-free, vegan, or vegetarian in Japan is much harder than scanning a menu for salads and tofu. The biggest traps are invisible.</p>
  <p>Traditional Japanese soy sauce (<em>shoyu</em>) is brewed with wheat, meaning teriyaki glazes, dipping sauces, marinades, and even simple grilled dishes frequently contain gluten. For vegans and vegetarians, the equivalent hurdle is <em>dashi</em>—the foundational soup stock made from bonito fish flakes or dried sardines that quietly goes into miso soup, simmered vegetables, noodle broths, and dressings.</p>
  <p>Because many Japanese restaurants rely on fixed prep and set courses, staff often cannot swap ingredients safely on the spot if you ask after sitting down. You need to know before booking whether a kitchen can accommodate allergies, accepts gluten-free soy sauce, or offers genuinely plant-based dishes—and domestic review sites rarely surface that clearly in English.</p>
  <p>Skip hours of translating menus and guessing from three-year-old forum posts. Tell <a href="${home}">Keenway</a> your exact dietary needs—gluten-free, celiac-safe, vegan, or vegetarian—along with your city and vibe, and get Japan restaurant options with verified dietary and booking details.</p>`,
    cta: "Try Keenway →",
  },
] as const;

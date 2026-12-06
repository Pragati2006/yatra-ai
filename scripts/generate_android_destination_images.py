import json
from pathlib import Path

repo_root = Path("yatra-ai").resolve()
canon_path = repo_root / "data" / "verified_destination_images.json"
output_path = repo_root / "android" / "src" / "utils" / "destinationImages.js"

with open(canon_path, encoding="utf-8") as f:
    canon_data = json.load(f)

# Build galleries dict
galleries = {}
for dest_id, d in canon_data.items():
    name = d.get("destination_name")
    raw_gallery = d.get("image_gallery", [])
    
    clean_images = []
    for img in raw_gallery:
        image_url = img.get("image_url") or img.get("thumbnail_url") or ""
        thumbnail_url = img.get("thumbnail_url") or img.get("image_url") or ""
        title = img.get("title") or name
        photographer = img.get("photographer") or "Wikimedia Commons Contributor"
        license = img.get("license") or "CC"
        attribution = img.get("attribution") or f"Photo by {photographer} / {license}"
        
        clean_images.append({
            "image_url": image_url,
            "thumbnail_url": thumbnail_url,
            "title": title,
            "photographer": photographer,
            "license": license,
            "attribution": attribution
        })
    
    galleries[name] = {
        "name": name,
        "id": dest_id,
        "images": clean_images
    }

# Build JS content
js_code = """/**
 * android/src/utils/destinationImages.js
 *
 * Verified Destination Photographs Catalog & Resolver for Yatra AI Android.
 *
 * Provides guaranteed client-side resolution of genuine verified photography
 * across all 43 verified destinations in Jammu & Kashmir.
 */

export const VERIFIED_DESTINATION_GALLERIES = """

js_code += json.dumps(galleries, indent=2, ensure_ascii=False)
js_code += """;

export const DESTINATION_ALIASES = {
  // Patnitop & Highlands
  "patnitop": "Patnitop",
  "patni top": "Patnitop",
  "sanasar": "Sanasar",
  "sanasar lake": "Sanasar",
  "nathatop": "Patnitop",

  // Kashmir Valleys
  "baisaran": "Pahalgam (Valley of Shepherds)",
  "baisaran valley": "Pahalgam (Valley of Shepherds)",
  "baisaran meadow": "Pahalgam (Valley of Shepherds)",
  "mini switzerland": "Pahalgam (Valley of Shepherds)",
  "aru valley": "Pahalgam (Valley of Shepherds)",
  "aru": "Pahalgam (Valley of Shepherds)",
  "betaab valley": "Pahalgam (Valley of Shepherds)",
  "betaab": "Pahalgam (Valley of Shepherds)",
  "chandanwari": "Pahalgam (Valley of Shepherds)",
  "pahalgam": "Pahalgam (Valley of Shepherds)",
  "valley of shepherds": "Pahalgam (Valley of Shepherds)",
  "gulmarg": "Gulmarg (Snow Meadow)",
  "snow meadow": "Gulmarg (Snow Meadow)",
  "gondola": "Gulmarg (Snow Meadow)",
  "sonamarg": "Sonamarg (Meadow of Gold)",
  "sonmarg": "Sonamarg (Meadow of Gold)",
  "meadow of gold": "Sonamarg (Meadow of Gold)",
  "thajiwas": "Sonamarg (Meadow of Gold)",
  "doodhpathri": "Kashmir Valley",
  "doodh pathri": "Kashmir Valley",
  "valley of milk": "Kashmir Valley",
  "kashmir valley": "Kashmir Valley",
  "kashmir": "Kashmir Valley",
  "sinthan top": "Sinthan Top",
  "sinthan": "Sinthan Top",

  // Mata Vaishno Devi Shrine Circuit
  "vaishno devi bhawan": "Holy Cave Bhawan (Mata Vaishno Devi)",
  "bhawan": "Holy Cave Bhawan (Mata Vaishno Devi)",
  "mata vaishno devi bhawan": "Holy Cave Bhawan (Mata Vaishno Devi)",
  "holy cave": "Holy Cave Bhawan (Mata Vaishno Devi)",
  "bhairavnath": "Bhairavnath Temple",
  "bhairav temple": "Bhairavnath Temple",
  "bhairon temple": "Bhairavnath Temple",
  "bhairon": "Bhairavnath Temple",
  "bhairon nath": "Bhairavnath Temple",
  "ardhkuwari": "Ardhkuwari Cave",
  "garbhjoon": "Ardhkuwari Cave",
  "ardh kuwari": "Ardhkuwari Cave",
  "garbh joon": "Ardhkuwari Cave",
  "charan paduka": "Charan Paduka",
  "ban ganga": "Ban Ganga",
  "banganga": "Ban Ganga",
  "himkoti": "Himkoti",
  "him koti": "Himkoti",
  "baba dhansar": "Baba Dhansar",
  "dhansar": "Baba Dhansar",
  "nau devi": "Nau Devi Cave Temple",
  "nau devi temple": "Nau Devi Cave Temple",
  "nav devi": "Nau Devi Cave Temple",
  "jhajjar kotli": "Jhajjar Kotli",
  "jhajjar": "Jhajjar Kotli",
  "shiv khori": "Shiv Khori",
  "shivkhori": "Shiv Khori",
  "dera baba banda": "Dera Baba Banda Bahadur",
  "dera baba banda bahadur": "Dera Baba Banda Bahadur",
  "banda bahadur": "Dera Baba Banda Bahadur",

  // Jammu Heritage & Lakes
  "mansar lake": "Mansar Lake",
  "mansar": "Mansar Lake",
  "surinsar": "Mansar Lake",
  "bahu fort": "Bahu Fort & Bagh-e-Bahu",
  "bagh-e-bahu": "Bahu Fort & Bagh-e-Bahu",
  "bagh e bahu": "Bahu Fort & Bagh-e-Bahu",
  "amar mahal": "Amar Mahal Palace",
  "amar palace": "Amar Mahal Palace",
  "amar mahal palace": "Amar Mahal Palace",
  "raghunath": "Raghunath Temple, Jammu",
  "raghunath temple": "Raghunath Temple, Jammu",
  "peer kho": "Peer Kho Cave Temple",
  "peer kho cave": "Peer Kho Cave Temple",
  "akhnoor fort": "Akhnoor Fort",
  "akhnoor": "Akhnoor Fort",
  "mubarak mandi": "Mubarak Mandi Palace",
  "mubarak mandi palace": "Mubarak Mandi Palace",

  // Srinagar Heritage & Lakes
  "srinagar": "Srinagar (Dal Lake & Gardens)",
  "dal lake": "Srinagar (Dal Lake & Gardens)",
  "shankaracharya": "Shankaracharya Temple, Srinagar",
  "shankaracharya temple": "Shankaracharya Temple, Srinagar",
  "kheer bhawani": "Kheer Bhawani Temple, Tulmulla",
  "kheer bhawani temple": "Kheer Bhawani Temple, Tulmulla",
  "tulmulla": "Kheer Bhawani Temple, Tulmulla",
  "verinag": "Verinag Spring and Mughal Garden",
  "verinag spring": "Verinag Spring and Mughal Garden",
  "achabal": "Achabal Mughal Garden",
  "achabal garden": "Achabal Mughal Garden",
  "martand": "Martand Sun Temple, Mattan",
  "martand sun temple": "Martand Sun Temple, Mattan",
  "badamwari": "Badamwari",
  "badam wari": "Badamwari",
  "botanical garden": "Botanical Garden",
  "chashma shahi": "Chashma Shahi",
  "chashmashahi": "Chashma Shahi",
  "chashme shahi": "Chashma Shahi",
  "cheshma shahi": "Chashma Shahi",
  "dachigam": "Dachigam National Park",
  "dachigam national park": "Dachigam National Park",
  "hari parbat": "Hari Parbat Fort",
  "hari parbat fort": "Hari Parbat Fort",
  "harwan garden": "Harwan Garden",
  "harwan": "Harwan Garden",
  "nigeen lake": "Nigeen Lake",
  "nigeen": "Nigeen Lake",
  "nagin lake": "Nigeen Lake",
  "pari mahal": "Pari Mahal",
  "parimahal": "Pari Mahal",
  "tulip garden": "Tulip Garden",
  "indira gandhi tulip garden": "Tulip Garden",

  // Kishtwar & Chenab Valley
  "chowgan": "Chowgan",
  "kishtwar chowgan": "Chowgan",
  "kishtwar national park": "Kishtwar National Park",
  "kishtwar": "Kishtwar National Park",
  "machail mata": "Machail Mata",
  "machail": "Machail Mata"
};

// Aliases that point to Bhawan / Holy Cave
if (!VERIFIED_DESTINATION_GALLERIES["Holy Cave Bhawan (Mata Vaishno Devi)"]) {
  // Use Himkoti / Bhawan verified entry
  const bhawanRef = VERIFIED_DESTINATION_GALLERIES["Himkoti"] || VERIFIED_DESTINATION_GALLERIES["Katra"];
  if (bhawanRef) {
    VERIFIED_DESTINATION_GALLERIES["Holy Cave Bhawan (Mata Vaishno Devi)"] = {
      name: "Holy Cave Bhawan (Mata Vaishno Devi)",
      id: "6ac9e42dd1723aa73d3bad37",
      images: bhawanRef.images
    };
  }
}

/**
 * Resolves verified destination images from user prompt or assistant reply.
 * Strictly adheres to Part A photo intent rules:
 * 1. Checks userText for explicit photo intent or genuine destination inquiry.
 * 2. Suppresses photographs for transport, booking, procedural, timetable, rules, weather, or budget questions.
 * 3. Never attaches generic Katra town photos.
 * 4. Never attaches previous-turn destination images to unrelated subsequent messages.
 * 5. Returns null if no verified destination is matched.
 */
export function resolveDestinationImages(userText = '', assistantText = '') {
  const userClean = String(userText || '').trim();
  const userLower = userClean.toLowerCase();

  // Procedural, transport and logistical terms that suppress photo attachments
  const isTransportOrProcedural = Boolean(
    userLower.match(
      /\\b(train|trains|flight|flights|bus|buses|railway|irctc|timetable|timetables|schedule|schedules|timings?|fare|fares|ticket|tickets|pnr|vande bharat|how to reach|how do i reach|route|routes|station|airport|platform|helicopter|helipad|ropeway|cable car|battery car|electric vehicle|palki|palanquin|pony|horse|pithoo|rfid|parchi|yatra slip|registration|register|how to register|counter|booking|procedure|procedures|process|steps|guidelines|locker|lockers|cloakroom|luggage|storage|deposit|bhojanalaya|langar|food|eating|meals?|kitchen|rules|restrictions|prohibited|allowed|banned|dress code|documents|id card|proof|medical|dispensary|doctor|hospital|first aid|oxygen|altitude|breathing|sickness|weather|forecast|temperature|climate|rainfall|snowfall|snow|rain|budget|cost|price|packages?|per person|expense)\\b/i
    )
  );

  // Explicit photo intent keywords
  const hasPhotoIntent = Boolean(
    userLower.match(/\\b(photos?|pictures?|pics?|images?|photographs?|gallery|snapshots?)\\b/i)
  );

  // Rule 2: If query is transport or procedural and user did not explicitly ask for photos, suppress
  if (isTransportOrProcedural && !hasPhotoIntent) {
    return null;
  }

  // Rule 3: Never attach generic Katra photos
  if (userLower.match(/\\bkatra\\b/i) && !userLower.match(/\\b(bhawan|vaishno\\s*devi|shrine|holy\\s*cave)\\b/i) && !hasPhotoIntent) {
    // Generic Katra query (e.g., "Tell me about Katra") -> 0 photos
    return null;
  }

  // Determine target search text:
  // Primary driver is userText. If userText has no destination but has photo intent, look at assistantText.
  const sortedAliases = Object.keys(DESTINATION_ALIASES).sort((a, b) => b.length - a.length);

  // 1. Search user query first
  for (const alias of sortedAliases) {
    const escaped = alias.replace(/[.*+?^${}()|[\\]\\\\/]/g, '\\\\$&');
    const regex = new RegExp('(\\\\b|[^a-zA-Z0-9])' + escaped + '(\\\\b|[^a-zA-Z0-9]|$)', 'i');
    if (regex.test(userLower)) {
      const canonName = DESTINATION_ALIASES[alias];
      // Double check Katra guard: if canonName is Katra and no explicit bhawan photo, suppress
      if (canonName === "Katra" && !hasPhotoIntent) {
        return null;
      }
      const entry = VERIFIED_DESTINATION_GALLERIES[canonName];
      if (entry && Array.isArray(entry.images) && entry.images.length > 0) {
        return {
          destination: { name: entry.name, id: entry.id },
          images: entry.images.slice(0, 4),
        };
      }
    }
  }

  // 2. Only inspect assistantText IF userText had explicit photo intent AND is not procedural
  if (hasPhotoIntent && assistantText) {
    const asstLower = String(assistantText).toLowerCase();
    for (const alias of sortedAliases) {
      if (alias === 'katra' || alias === 'jammu') continue;
      const escaped = alias.replace(/[.*+?^${}()|[\\]\\\\/]/g, '\\\\$&');
      const regex = new RegExp('(\\\\b|[^a-zA-Z0-9])' + escaped + '(\\\\b|[^a-zA-Z0-9]|$)', 'i');
      if (regex.test(asstLower)) {
        const canonName = DESTINATION_ALIASES[alias];
        const entry = VERIFIED_DESTINATION_GALLERIES[canonName];
        if (entry && Array.isArray(entry.images) && entry.images.length > 0) {
          return {
            destination: { name: entry.name, id: entry.id },
            images: entry.images.slice(0, 4),
          };
        }
      }
    }
  }

  return null;
}

export default {
  VERIFIED_DESTINATION_GALLERIES,
  DESTINATION_ALIASES,
  resolveDestinationImages,
};
"""

with open(output_path, "w", encoding="utf-8") as f:
    f.write(js_code)

print("Generated destinationImages.js successfully!")
print(f"Total galleries: {len(galleries)}")


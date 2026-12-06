import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const catalogPath = path.join(repoRoot, 'data/verified_destination_images.json');
const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));

const destinations = {};
for (const [id, item] of Object.entries(catalog)) {
  if (item.image_gallery && item.image_gallery.length > 0) {
    destinations[item.destination_name] = {
      name: item.destination_name,
      id: item.destination_id,
      images: item.image_gallery.map((img) => ({
        image_url: img.image_url,
        thumbnail_url: img.thumbnail_url || img.image_url,
        title: img.title || 'Destination Photograph',
        photographer: img.photographer || 'Wikimedia Commons',
        license: img.license || 'CC BY-SA',
        attribution: img.attribution || `Photo by ${img.photographer || 'Wikimedia Commons'}`,
      })),
    };
  }
}

const aliases = {
  'patnitop': 'Patnitop',
  'patni top': 'Patnitop',
  'baisaran': 'Pahalgam (Valley of Shepherds)',
  'baisaran valley': 'Pahalgam (Valley of Shepherds)',
  'baisaran meadow': 'Pahalgam (Valley of Shepherds)',
  'mini switzerland': 'Pahalgam (Valley of Shepherds)',
  'aru valley': 'Pahalgam (Valley of Shepherds)',
  'betaab valley': 'Pahalgam (Valley of Shepherds)',
  'pahalgam': 'Pahalgam (Valley of Shepherds)',
  'vaishno devi bhawan': 'Katra',
  'vaishno devi': 'Katra',
  'bhawan': 'Katra',
  'mata vaishno devi': 'Katra',
  'katra': 'Katra',
  'ardhkuwari': 'Ardhkuwari Cave',
  'garbhjoon': 'Ardhkuwari Cave',
  'ardh kuwari': 'Ardhkuwari Cave',
  'charan paduka': 'Charan Paduka',
  'ban ganga': 'Ban Ganga',
  'banganga': 'Ban Ganga',
  'baba dhansar': 'Baba Dhansar',
  'dhansar': 'Baba Dhansar',
  'shiv khori': 'Shiv Khori',
  'shivkhori': 'Shiv Khori',
  'sanasar': 'Sanasar',
  'mansar': 'Mansar Lake',
  'mansar lake': 'Mansar Lake',
  'bahu fort': 'Bahu Fort & Bagh-e-Bahu',
  'bagh-e-bahu': 'Bahu Fort & Bagh-e-Bahu',
  'amar mahal': 'Amar Mahal Palace',
  'amar palace': 'Amar Mahal Palace',
  'gulmarg': 'Gulmarg (Snow Meadow)',
  'srinagar': 'Srinagar (Dal Lake & Gardens)',
  'dal lake': 'Srinagar (Dal Lake & Gardens)',
  'sonamarg': 'Sonamarg (Meadow of Gold)',
  'shankaracharya': 'Shankaracharya Temple, Srinagar',
  'kheer bhawani': 'Kheer Bhawani Temple, Tulmulla',
  'verinag': 'Verinag Spring and Mughal Garden',
  'achabal': 'Achabal Mughal Garden',
  'martand': 'Martand Sun Temple, Mattan',
  'sinthan top': 'Sinthan Top',
  'akhnoor fort': 'Akhnoor Fort',
  'akhnoor': 'Akhnoor Fort',
  'mubarak mandi': 'Mubarak Mandi Palace',
  'badamwari': 'Badamwari',
  'botanical garden': 'Botanical Garden',
  'chashma shahi': 'Chashma Shahi',
  'dachigam': 'Dachigam National Park',
  'hari parbat': 'Hari Parbat Fort',
  'harwan garden': 'Harwan Garden',
  'nigeen lake': 'Nigeen Lake',
  'pari mahal': 'Pari Mahal',
  'tulip garden': 'Tulip Garden',
  'chowgan': 'Chowgan',
  'machail mata': 'Machail Mata',
  'kashmir valley': 'Kashmir Valley',
};

const output = `/**
 * android/src/utils/destinationImages.js
 *
 * Verified Destination Photographs Catalog & Resolver for Yatra AI Android.
 *
 * Provides guaranteed client-side resolution of genuine Wikimedia Commons photography
 * across 36 verified destinations in Jammu & Kashmir.
 */

export const VERIFIED_DESTINATION_GALLERIES = ${JSON.stringify(destinations, null, 2)};

export const DESTINATION_ALIASES = ${JSON.stringify(aliases, null, 2)};

/**
 * Resolves verified destination images from user prompt or assistant reply.
 * Returns null if no verified destination is matched.
 */
export function resolveDestinationImages(userText = '', assistantText = '') {
  const combined = (String(userText || '') + ' ' + String(assistantText || '')).toLowerCase();

  const sortedAliases = Object.keys(DESTINATION_ALIASES).sort((a, b) => b.length - a.length);

  for (const alias of sortedAliases) {
    const escaped = alias.replace(/[.*+?^$\\{}()|[\\]\\\\/]/g, '\\\\$&');
    const regex = new RegExp('(\\\\b|[^a-zA-Z0-9])' + escaped + '(\\\\b|[^a-zA-Z0-9]|$)', 'i');
    if (regex.test(combined)) {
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

  return null;
}

export default {
  VERIFIED_DESTINATION_GALLERIES,
  DESTINATION_ALIASES,
  resolveDestinationImages,
};
`;

const targetFile = path.join(repoRoot, 'android/src/utils/destinationImages.js');
fs.writeFileSync(targetFile, output, 'utf8');
console.log('Successfully generated', targetFile);


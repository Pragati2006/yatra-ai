import os
import re
import html
import time
import requests
from dotenv import load_dotenv

load_dotenv(r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\.env")
import sys
sys.path.insert(0, r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai")

import mongo_db

HEADERS = {
    "User-Agent": "YatraAI-Bot/1.0 (academic pilgrimage assistant; contact@yatra-ai.internal)"
}

# Explicit curated search queries and negative keywords for each destination to ensure accurate identification
DESTINATION_SEARCH_MAP = {
    "Bhairavnath Temple": {
        "queries": ["Bhairavnath Temple Vaishno Devi", "Bhairon Temple Katra", "Bhairavnath Temple"],
        "keywords": ["bhairav", "vaishno", "katra", "ropeway", "temple"],
        "exclude": ["varanasi", "ujjain", "delhi", "nepal"]
    },
    "Ardhkuwari Cave": {
        "queries": ["Ardhkuwari Vaishno Devi", "Ardh Kuwari", "Garbhjun Cave"],
        "keywords": ["ardhkuwari", "ardh kuwari", "garbhjun", "vaishno devi"],
        "exclude": []
    },
    "Charan Paduka": {
        "queries": ["Charan Paduka Vaishno Devi", "Charanpaduka Katra"],
        "keywords": ["charan paduka", "charanpaduka", "vaishno devi"],
        "exclude": []
    },
    "Nau Devi Cave Temple": {
        "queries": ["Nau Devi Temple Katra", "Nau Devi Cave Temple", "Nau Devi Katra"],
        "keywords": ["nau devi", "nine goddesses", "katra"],
        "exclude": ["himachal", "kangra"]
    },
    "Baba Dhansar": {
        "queries": ["Baba Dhansar", "Baba Dhansar Reasi"],
        "keywords": ["dhansar", "reasi", "waterfall", "stream"],
        "exclude": []
    },
    "Jhajjar Kotli": {
        "queries": ["Jhajjar Kotli", "Jhajjar Kotli Jammu"],
        "keywords": ["jhajjar kotli", "jhajjar", "stream", "bridge"],
        "exclude": []
    },
    "Patnitop": {
        "queries": ["Patnitop", "Patnitop meadow", "Patnitop hill station"],
        "keywords": ["patnitop", "meadow", "pine", "snow", "resort"],
        "exclude": []
    },
    "Sanasar": {
        "queries": ["Sanasar", "Sanasar Lake", "Sanasar meadow"],
        "keywords": ["sanasar", "lake", "meadow", "pine"],
        "exclude": []
    },
    "Mansar Lake": {
        "queries": ["Mansar Lake Jammu", "Mansar Lake", "Mansar Lake Udhampur"],
        "keywords": ["mansar", "lake", "temple", "jammu", "udhampur"],
        "exclude": ["mansarovar"]
    },
    "Raghunath Temple, Jammu": {
        "queries": ["Raghunath Temple Jammu", "Raghunath Temple"],
        "keywords": ["raghunath", "jammu", "temple", "shrine"],
        "exclude": ["kullu", "varanasi", "rishikesh"]
    },
    "Bahu Fort & Bagh-e-Bahu": {
        "queries": ["Bahu Fort Jammu", "Bagh-e-Bahu", "Bahu Fort"],
        "keywords": ["bahu fort", "bagh-e-bahu", "jammu", "tawi"],
        "exclude": []
    },
    "Amar Mahal Palace": {
        "queries": ["Amar Mahal Palace Jammu", "Amar Mahal Museum", "Amar Mahal"],
        "keywords": ["amar mahal", "jammu", "palace", "tawi"],
        "exclude": []
    },
    "Ban Ganga": {
        "queries": ["Ban Ganga Katra", "Banganga Vaishno Devi", "Ban Ganga River Katra"],
        "keywords": ["banganga", "ban ganga", "katra", "vaishno"],
        "exclude": ["walkeshwar", "mumbai"]
    },
    "Himkoti": {
        "queries": ["Himkoti Vaishno Devi", "Himkoti Katra"],
        "keywords": ["himkoti", "vaishno", "track", "viewpoint"],
        "exclude": []
    },
    "Dera Baba Banda Bahadur": {
        "queries": ["Dera Baba Banda Bahadur", "Banda Bahadur Reasi"],
        "keywords": ["banda bahadur", "dera", "reasi"],
        "exclude": []
    },
    "Shiv Khori": {
        "queries": ["Shiv Khori", "Shiv Khori Cave", "Shivkhori"],
        "keywords": ["shiv khori", "shivkhori", "cave", "reasi"],
        "exclude": []
    },
    "Peer Kho Cave Temple": {
        "queries": ["Peer Kho Cave Temple", "Peer Kho Temple Jammu", "Peer Kho"],
        "keywords": ["peer kho", "peerkho", "cave", "jammu"],
        "exclude": []
    },
    "Srinagar (Dal Lake & Gardens)": {
        "queries": ["Dal Lake Srinagar", "Dal Lake Shikara", "Dal Lake Kashmir"],
        "keywords": ["dal lake", "srinagar", "shikara", "houseboat"],
        "exclude": []
    },
    "Gulmarg (Snow Meadow)": {
        "queries": ["Gulmarg", "Gulmarg meadow", "Gulmarg Gondola"],
        "keywords": ["gulmarg", "gondola", "snow", "meadow"],
        "exclude": []
    },
    "Pahalgam (Valley of Shepherds)": {
        "queries": ["Pahalgam", "Pahalgam Lidder River", "Betaab Valley Pahalgam"],
        "keywords": ["pahalgam", "lidder", "valley", "betaab"],
        "exclude": []
    },
    "Sonamarg (Meadow of Gold)": {
        "queries": ["Sonamarg", "Sonamarg glacier", "Thajiwas Glacier"],
        "keywords": ["sonamarg", "sonmarg", "thajiwas", "glacier"],
        "exclude": []
    },
    "Shankaracharya Temple, Srinagar": {
        "queries": ["Shankaracharya Temple Srinagar", "Shankaracharya Hill"],
        "keywords": ["shankaracharya", "srinagar", "temple", "gopadari"],
        "exclude": []
    },
    "Kheer Bhawani Temple, Tulmulla": {
        "queries": ["Kheer Bhawani Tulmulla", "Kheer Bhawani Temple", "Khir Bhawani"],
        "keywords": ["kheer bhawani", "khir bhawani", "tulmulla", "spring"],
        "exclude": []
    },
    "Verinag Spring and Mughal Garden": {
        "queries": ["Verinag Spring", "Verinag Mughal Garden", "Verinag"],
        "keywords": ["verinag", "spring", "garden", "jehlum", "mughal"],
        "exclude": []
    },
    "Achabal Mughal Garden": {
        "queries": ["Achabal Garden", "Achabal Mughal Garden", "Achabal"],
        "keywords": ["achabal", "garden", "spring", "anantnag"],
        "exclude": []
    },
    "Martand Sun Temple, Mattan": {
        "queries": ["Martand Sun Temple", "Martand Temple Anantnag"],
        "keywords": ["martand", "sun temple", "anantnag", "mattan", "ruins"],
        "exclude": ["konark", "modhera"]
    },
    "Sinthan Top": {
        "queries": ["Sinthan Top", "Sinthan Pass", "Sinthan Top Kashmir"],
        "keywords": ["sinthan", "pass", "kishtwar", "anantnag", "snow"],
        "exclude": []
    },
    "Katra": {
        "queries": ["Katra town Jammu", "Trikuta Mountains Katra", "Katra railway station"],
        "keywords": ["katra", "trikuta", "jammu", "station"],
        "exclude": []
    },
    "Kashmir Valley": {
        "queries": ["Kashmir Valley landscape", "Kashmir mountains", "Kashmir scenery"],
        "keywords": ["kashmir", "valley", "himalayas", "landscape"],
        "exclude": []
    },
    # The 14 newly ingested destinations:
    "Akhnoor Fort": {
        "queries": ["Akhnoor Fort", "Akhnoor Fort Jammu", "Fort at Akhnoor"],
        "keywords": ["akhnoor", "fort", "chenab", "jammu"],
        "exclude": []
    },
    "Mubarak Mandi Palace": {
        "queries": ["Mubarak Mandi Palace", "Mubarak Mandi Jammu", "Mubarak Mandi"],
        "keywords": ["mubarak mandi", "jammu", "palace", "dogra"],
        "exclude": []
    },
    "Badamwari": {
        "queries": ["Badamwari Srinagar", "Badamwari Garden", "Badamwari"],
        "keywords": ["badamwari", "srinagar", "almond", "garden", "hari parbat"],
        "exclude": []
    },
    "Botanical Garden": {
        "queries": ["Jawaharlal Nehru Memorial Botanical Garden Srinagar", "Botanical Garden Srinagar"],
        "keywords": ["botanical", "srinagar", "garden", "zabarwan"],
        "exclude": ["ooty", "howrah", "kew"]
    },
    "Chashma Shahi": {
        "queries": ["Chashma Shahi", "Chashmashahi Garden", "Chashma Shahi Srinagar"],
        "keywords": ["chashma shahi", "chashmashahi", "srinagar", "spring", "garden"],
        "exclude": []
    },
    "Dachigam National Park": {
        "queries": ["Dachigam National Park", "Dachigam National Park Kashmir"],
        "keywords": ["dachigam", "kashmir", "national park", "hangul", "stag", "wildlife"],
        "exclude": []
    },
    "Hari Parbat Fort": {
        "queries": ["Hari Parbat Fort", "Hari Parbat Srinagar", "Koh-e-Maran"],
        "keywords": ["hari parbat", "fort", "srinagar", "durrani"],
        "exclude": []
    },
    "Harwan Garden": {
        "queries": ["Harwan Garden Srinagar", "Harwan Buddhist ruins", "Harwan Garden"],
        "keywords": ["harwan", "srinagar", "garden", "buddhist"],
        "exclude": []
    },
    "Nigeen Lake": {
        "queries": ["Nigeen Lake", "Nigeen Lake Srinagar", "Nagin Lake Srinagar"],
        "keywords": ["nigeen", "nagin", "lake", "srinagar", "shikara"],
        "exclude": []
    },
    "Pari Mahal": {
        "queries": ["Pari Mahal Srinagar", "Pari Mahal", "Pari Mahal garden"],
        "keywords": ["pari mahal", "srinagar", "zabarwan", "garden", "terrace"],
        "exclude": []
    },
    "Tulip Garden": {
        "queries": ["Indira Gandhi Memorial Tulip Garden Srinagar", "Tulip Garden Srinagar"],
        "keywords": ["tulip", "srinagar", "zabarwan", "garden"],
        "exclude": ["keukenhof", "amsterdam"]
    },
    "Chowgan": {
        "queries": ["Chowgan Kishtwar", "Chowgan Ground Kishtwar"],
        "keywords": ["chowgan", "kishtwar", "ground", "meadow"],
        "exclude": ["sujanpur", "chamba"]
    },
    "Kishtwar National Park": {
        "queries": ["Kishtwar National Park", "Kishtwar High Altitude National Park"],
        "keywords": ["kishtwar", "national park", "chenab", "snow"],
        "exclude": []
    },
    "Machail Mata": {
        "queries": ["Machail Mata", "Machail Yatra Kishtwar", "Chandi Mata Machail"],
        "keywords": ["machail", "chandi mata", "paddar", "kishtwar", "yatra"],
        "exclude": []
    }
}

print(f"Total destinations in search map: {len(DESTINATION_SEARCH_MAP)}")


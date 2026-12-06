import requests
import json
import re

HEADERS = {"User-Agent": "YatraAI-Bot/1.0 (academic pilgrimage assistant; contact@yatra-ai.internal)"}

def search_files(term):
    url = "https://commons.wikimedia.org/w/api.php"
    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrsearch": term,
        "gsrnamespace": 6,
        "gsrlimit": 8,
        "prop": "imageinfo",
        "iiprop": "url|extmetadata|size",
        "iiurlwidth": 960
    }
    r = requests.get(url, params=params, headers=HEADERS, timeout=10)
    data = r.json()
    pages = data.get("query", {}).get("pages", {})
    results = []
    for pid, p in pages.items():
        title = p.get("title")
        ii = p.get("imageinfo", [{}])[0]
        ext = ii.get("extmetadata", {})
        results.append({
            "title": title,
            "thumb": ii.get("thumburl"),
            "orig": ii.get("url"),
            "width": ii.get("width"),
            "height": ii.get("height"),
            "artist": ext.get("Artist", {}).get("value"),
            "license": ext.get("LicenseShortName", {}).get("value"),
            "desc": ext.get("ImageDescription", {}).get("value"),
        })
    return results

print("=== Checking Raghunath Temple Jammu ===")
for r in search_files("Raghunath Temple Jammu")[:5]:
    print(r["title"], "|", r["license"])

print("\n=== Checking Bhairon Temple Katra ===")
for r in search_files("Bhairon Temple Katra")[:5]:
    print(r["title"], "|", r["license"])

print("\n=== Checking Bhairavnath Vaishno Devi ===")
for r in search_files("Bhairavnath Vaishno Devi")[:5]:
    print(r["title"], "|", r["license"])

print("\n=== Checking Baba Banda Bahadur Reasi ===")
for r in search_files("Dera Baba Banda Bahadur")[:5]:
    print(r["title"], "|", r["license"])

print("\n=== Checking Machail Mata ===")
for r in search_files("Machail Mata")[:5]:
    print(r["title"], "|", r["license"])


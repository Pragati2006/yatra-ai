import requests
import json

headers = {
    "User-Agent": "YatraAI-Bot/1.0 (academic pilgrimage assistant; contact@yatra-ai.internal)"
}

def search_commons(query, limit=5):
    url = "https://commons.wikimedia.org/w/api.php"
    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrsearch": query,
        "gsrnamespace": 6,  # File namespace
        "gsrlimit": limit,
        "prop": "imageinfo",
        "iiprop": "url|size|extmetadata|mime",
        "iiurlwidth": 800,  # generate 800px thumbnail
    }
    resp = requests.get(url, params=params, headers=headers, timeout=15)
    data = resp.json()
    pages = data.get("query", {}).get("pages", {})
    results = []
    for page_id, page in pages.items():
        title = page.get("title")
        imageinfo = page.get("imageinfo", [{}])[0]
        ext = imageinfo.get("extmetadata", {})
        
        orig_url = imageinfo.get("url")
        thumb_url = imageinfo.get("thumburl")
        desc_url = imageinfo.get("descriptionurl")
        mime = imageinfo.get("mime")
        width = imageinfo.get("width")
        height = imageinfo.get("height")
        
        artist = ext.get("Artist", {}).get("value", "")
        license_name = ext.get("LicenseShortName", {}).get("value", "")
        license_url = ext.get("LicenseUrl", {}).get("value", "")
        credit = ext.get("Credit", {}).get("value", "")
        usage_terms = ext.get("UsageTerms", {}).get("value", "")
        description = ext.get("ImageDescription", {}).get("value", "")
        
        results.append({
            "title": title,
            "orig_url": orig_url,
            "thumb_url": thumb_url,
            "desc_url": desc_url,
            "mime": mime,
            "width": width,
            "height": height,
            "artist": artist,
            "license": license_name,
            "license_url": license_url,
            "credit": credit,
            "usage_terms": usage_terms,
            "description": description[:100] if description else "",
        })
    return results

for test_query in ["Akhnoor Fort", "Pari Mahal", "Dachigam National Park"]:
    print(f"\n=== Query: {test_query} ===")
    res = search_commons(test_query, limit=3)
    for r in res:
        print(f"Title: {r['title']}")
        print(f"Thumb: {r['thumb_url']}")
        print(f"License: {r['license']} ({r['license_url']})")
        print(f"Artist: {r['artist'][:60]}")


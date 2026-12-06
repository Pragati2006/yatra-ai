"""
Render Master Yatra AI Visual Identity Icons
Generates pixel-perfect icons from the master Trishul/Lotus emblem.
Colors:
- Deep Burgundy: #58111A
- Gold Gradient: #D4AF37 to #B8860B
- Sacred Tilak: #C0392B
"""

import math
import os
from PIL import Image, ImageDraw

def hex_to_rgb(hex_str):
    hex_str = hex_str.lstrip('#')
    return tuple(int(hex_str[i:i+2], 16) for i in (0, 2, 4))

BURGUNDY = hex_to_rgb("#58111A")
GOLD_START = hex_to_rgb("#D4AF37")
GOLD_END = hex_to_rgb("#B8860B")
TILAK = hex_to_rgb("#C0392B")

def cubic_bezier(p0, p1, p2, p3, steps=100):
    points = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        x = u**3 * p0[0] + 3 * u**2 * t * p1[0] + 3 * u * t**2 * p2[0] + t**3 * p3[0]
        y = u**3 * p0[1] + 3 * u**2 * t * p1[1] + 3 * u * t**2 * p2[1] + t**3 * p3[1]
        points.append((x, y))
    return points

def get_gold_color(y_norm):
    # interpolate gold gradient between y=0 and y=1
    y_norm = max(0.0, min(1.0, y_norm))
    r = int(GOLD_START[0] + (GOLD_END[0] - GOLD_START[0]) * y_norm)
    g = int(GOLD_START[1] + (GOLD_END[1] - GOLD_START[1]) * y_norm)
    b = int(GOLD_START[2] + (GOLD_END[2] - GOLD_START[2]) * y_norm)
    return (r, g, b, 255)

def render_emblem(canvas_size=2048, scale=0.85, transparent_bg=False, include_shield=True):
    # High-resolution supersampling canvas
    img = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    cx = canvas_size / 2.0
    cy = canvas_size / 2.0
    # Map [0, 100] coordinate space to canvas
    s = (canvas_size * scale) / 100.0
    ox = cx - 50.0 * s
    oy = cy - 50.0 * s

    def pt(x, y):
        return (ox + x * s, oy + y * s)

    def pts(coord_list):
        return [pt(x, y) for (x, y) in coord_list]

    if not transparent_bg and not include_shield:
        draw.rectangle([0, 0, canvas_size, canvas_size], fill=(*BURGUNDY, 255))

    # Outer Shield (Circle r=46)
    r_outer = 46.0 * s
    outer_bbox = [cx - r_outer, cy - r_outer, cx + r_outer, cy + r_outer]

    if include_shield:
        draw.ellipse(outer_bbox, fill=(*BURGUNDY, 255))
        # Stroke outer circle
        draw.ellipse(outer_bbox, outline=GOLD_START + (255,), width=max(1, int(3.0 * s)))

    # Inner decorative dashed ring r=41
    r_inner = 41.0 * s
    inner_bbox = [cx - r_inner, cy - r_inner, cx + r_inner, cy + r_inner]
    # Draw dashed ring by stepping angles
    dash_steps = 72
    for d in range(dash_steps):
        if d % 2 == 0:
            ang_start = d * (360.0 / dash_steps)
            ang_end = ang_start + (180.0 / dash_steps)
            draw.arc(inner_bbox, start=ang_start, end=ang_end, fill=(GOLD_START[0], GOLD_START[1], GOLD_START[2], 180), width=max(1, int(1.2 * s)))

    # Central Trident Blade: M50 16 L53 38 L50 42 L47 38 Z
    blade_poly = pts([(50, 16), (53, 38), (50, 42), (47, 38)])
    draw.polygon(blade_poly, fill=get_gold_color(0.28))

    # Left Crescent Flame: M50 42 C38 42 32 30 32 24 C36 28 42 32 48 35 Z
    left_c1 = cubic_bezier((50, 42), (38, 42), (32, 30), (32, 24), steps=80)
    left_c2 = cubic_bezier((32, 24), (36, 28), (42, 32), (48, 35), steps=80)
    left_poly = pts(left_c1 + left_c2 + [(50, 42)])
    draw.polygon(left_poly, fill=get_gold_color(0.35))

    # Right Crescent Flame: M50 42 C62 42 68 30 68 24 C64 28 58 32 52 35 Z
    right_c1 = cubic_bezier((50, 42), (62, 42), (68, 30), (68, 24), steps=80)
    right_c2 = cubic_bezier((68, 24), (64, 28), (58, 32), (52, 35), steps=80)
    right_poly = pts(right_c1 + right_c2 + [(50, 42)])
    draw.polygon(right_poly, fill=get_gold_color(0.35))

    # Trident Shaft: M48.5 42 L51.5 42 L51 76 L49 76 Z
    shaft_poly = pts([(48.5, 42), (51.5, 42), (51, 76), (49, 76)])
    draw.polygon(shaft_poly, fill=get_gold_color(0.60))

    # Lotus Petal Base: M36 72 C42 66 50 68 50 68 C50 68 58 66 64 72 C58 78 42 78 36 72 Z
    lotus_top = cubic_bezier((36, 72), (42, 66), (50, 68), (50, 68), steps=50) + \
                cubic_bezier((50, 68), (58, 66), (64, 72), (64, 72), steps=50)
    lotus_bot = cubic_bezier((64, 72), (58, 78), (42, 78), (36, 72), steps=80)
    lotus_poly = pts(lotus_top + lotus_bot)
    draw.polygon(lotus_poly, fill=(*BURGUNDY, 255), outline=get_gold_color(0.74))

    # Tilak / Bindi: Circle at (50, 22) r=2.5
    tilak_r = 2.5 * s
    tilak_pt = pt(50, 22)
    tilak_bbox = [tilak_pt[0] - tilak_r, tilak_pt[1] - tilak_r, tilak_pt[0] + tilak_r, tilak_pt[1] + tilak_r]
    draw.ellipse(tilak_bbox, fill=(*TILAK, 255))

    return img

def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    assets_dir = os.path.join(root, "android", "assets")
    os.makedirs(assets_dir, exist_ok=True)

    print("Generating Master Visual Identity Icons...")

    # 1. Main App Icon: 1024x1024
    print("- android/assets/icon.png (1024x1024)")
    img_icon_hi = render_emblem(canvas_size=2048, scale=0.92, transparent_bg=False, include_shield=True)
    img_icon = img_icon_hi.resize((1024, 1024), Image.Resampling.LANCZOS)
    img_icon.save(os.path.join(assets_dir, "icon.png"), "PNG")

    # 2. Adaptive Foreground: 512x512 (central 66% safe zone, transparent background)
    print("- android/assets/android-icon-foreground.png (512x512)")
    img_fg_hi = render_emblem(canvas_size=2048, scale=0.66, transparent_bg=True, include_shield=True)
    img_fg = img_fg_hi.resize((512, 512), Image.Resampling.LANCZOS)
    img_fg.save(os.path.join(assets_dir, "android-icon-foreground.png"), "PNG")

    # 3. Adaptive Background: 512x512 solid #58111A
    print("- android/assets/android-icon-background.png (512x512)")
    img_bg = Image.new("RGBA", (512, 512), (*BURGUNDY, 255))
    img_bg.save(os.path.join(assets_dir, "android-icon-background.png"), "PNG")

    # 4. Splash Screen Icon: 1024x1024 (solid #58111A with centered emblem)
    print("- android/assets/splash-icon.png (1024x1024)")
    img_splash_hi = render_emblem(canvas_size=2048, scale=0.60, transparent_bg=False, include_shield=True)
    # Splash background should fill completely
    splash_full = Image.new("RGBA", (2048, 2048), (*BURGUNDY, 255))
    splash_full.paste(img_splash_hi, (0, 0), img_splash_hi)
    img_splash = splash_full.resize((1024, 1024), Image.Resampling.LANCZOS)
    img_splash.save(os.path.join(assets_dir, "splash-icon.png"), "PNG")

    # 5. Favicon: 48x48
    print("- android/assets/favicon.png (48x48)")
    img_fav = img_icon.resize((48, 48), Image.Resampling.LANCZOS)
    img_fav.save(os.path.join(assets_dir, "favicon.png"), "PNG")

    # Also update frontend/public/favicon.ico or similar if needed
    print("All master launcher assets successfully created.")

if __name__ == "__main__":
    main()


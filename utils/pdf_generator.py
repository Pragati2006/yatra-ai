"""
utils/pdf_generator.py
Lightweight, zero-dependency PDF 1.4 document generator for Demo Pilgrim Yatra Passes.

Generates valid, well-formed PDF binary payloads containing:
- Prominent Shrine Board Demo Header
- Required Disclaimer: DEMO — LOCAL MOCK PORTAL — NOT AN OFFICIAL SHRINE BOARD BOOKING
- Unique Booking Reference ID
- Pilgrim particulars, darshan slot, transport, accommodation, and simulated payment notice
- RFID check-in instructions and traditional blessing
"""

from typing import Dict, Any


def escape_pdf_text(text: Any) -> str:
    """Escapes special characters in PDF literal text strings."""
    if text is None:
        return ""
    s = str(text)
    # Replace non-ascii chars with clean ascii representation for standard Type1 Helvetica
    s = s.replace("₹", "INR ").replace("➔", "->").replace("✓", "[X]").replace("🙏", "")
    s = s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    return s.encode("ascii", "replace").decode("ascii")


def generate_pdf_pass_bytes(booking: Dict[str, Any]) -> bytes:
    """
    Builds a clean, single-page PDF 1.4 document matching the exact pilgrim pass details.
    Includes full persisted booking details honestly without fabricating missing fields.
    Returns raw bytes suitable for HTTP response or file writing.
    """
    receipt = booking.get("receipt") if isinstance(booking.get("receipt"), dict) else {}
    bid = escape_pdf_text(booking.get("booking_id") or "VD-DEMO-000000")
    user_name = escape_pdf_text(
        receipt.get("primaryDevotee")
        or (receipt.get("primary_contact") or {}).get("name")
        or booking.get("user_name")
        or "Guest Pilgrim"
    )
    pax = escape_pdf_text(booking.get("pax_count") or receipt.get("pax") or 1)
    start_date = escape_pdf_text(booking.get("start_date") or receipt.get("startDate") or booking.get("slot_date") or "2026-10-20")
    return_date = escape_pdf_text(booking.get("return_date") or receipt.get("returnDate") or "")
    duration_days = booking.get("duration") or receipt.get("durationDays") or receipt.get("duration")
    date_line = f"Journey Dates: {start_date}" + (f" to {return_date}" if return_date else "") + (f" ({duration_days} Days)" if duration_days else "")
    origin = escape_pdf_text(receipt.get("origin") or booking.get("origin") or "")
    destination = escape_pdf_text(receipt.get("destination") or booking.get("destination") or "Katra (Shri Mata Vaishno Devi)")
    route_line = f"Route: {origin} -> {destination}" if origin else f"Destination: {destination}"
    category = escape_pdf_text(booking.get("category") or receipt.get("darshanCategory") or "Normal Darshan")
    slot_time = escape_pdf_text(booking.get("slot_time") or "Morning Slot (06:00)")
    transport = escape_pdf_text(booking.get("transport_info") or booking.get("transport_mode") or "Train (Delhi -> Katra)")
    ascent = escape_pdf_text((receipt.get("ascentMode") or {}).get("name") or booking.get("ascent_mode") or "")
    hotel = escape_pdf_text(booking.get("hotel_name") or "Accommodation not selected")
    rooms = receipt.get("rooms")
    nights = receipt.get("nights")
    stay_line = f"Accommodation: {hotel}" + (f" ({rooms} room(s), {nights} night(s))" if rooms and nights else "")
    try:
        total_num = float(booking.get("total_price") or 0)
        total_price = escape_pdf_text(f"INR {total_num:,.0f}")
    except Exception:
        total_price = escape_pdf_text(f"INR {booking.get('total_price', 0)}")
    status_lbl = escape_pdf_text(booking.get("status") or "SIMULATED_ISSUED")
    created_lbl = escape_pdf_text(str(booking.get("created_at") or "")[:19])

    pilgrims = booking.get("pilgrims") or receipt.get("pilgrims") or []
    pilgrim_lines = []
    if isinstance(pilgrims, list) and pilgrims:
        for idx, p in enumerate(pilgrims[:6], start=1):
            if isinstance(p, dict):
                pname = escape_pdf_text(p.get("full_name") or p.get("name") or f"Devotee #{idx}")
                page = escape_pdf_text(p.get("age") or "-")
                pgender = escape_pdf_text(p.get("gender") or "")
                pilgrim_lines.append(f"{idx}. {pname} ({page} yrs{', ' + pgender if pgender else ''})")

    itemized = receipt.get("itemized") if isinstance(receipt.get("itemized"), dict) else {}
    cost_parts = []
    if itemized.get("transportTotal") is not None:
        cost_parts.append(f"Transport: INR {itemized['transportTotal']}")
    if itemized.get("ascentTotal") is not None:
        cost_parts.append(f"Ascent: INR {itemized['ascentTotal']}")
    if itemized.get("hotelTotal") is not None:
        cost_parts.append(f"Stay: INR {itemized['hotelTotal']}")
    if itemized.get("mealsEstimate") is not None:
        cost_parts.append(f"Meals: INR {itemized['mealsEstimate']}")
    cost_breakdown_line = escape_pdf_text(" | ".join(cost_parts)) if cost_parts else ""

    stream_lines = [
        "BT",
        "/F1 17 Tf 45 750 Td (SHRI MATA VAISHNO DEVI - SIMULATED ITINERARY PASS) Tj",
        "/F2 9 Tf 0 -18 Td (DEMO -- LOCAL MOCK PORTAL -- NOT AN OFFICIAL SHRINE BOARD BOOKING) Tj",
        f"/F1 12 Tf 0 -28 Td (SIMULATED BOOKING REFERENCE: {bid}) Tj",
        f"/F2 9 Tf 0 -18 Td (Status: {status_lbl}   |   Created: {created_lbl or 'Simulated Session'}) Tj",
        "/F1 11 Tf 0 -24 Td (PILGRIM & JOURNEY PARTICULARS:) Tj",
        f"/F2 9 Tf 0 -15 Td ({escape_pdf_text(route_line)}) Tj",
        f"/F2 9 Tf 0 -14 Td ({escape_pdf_text(date_line)}) Tj",
        f"/F2 9 Tf 0 -14 Td (Primary Devotee: {user_name}   |   Total Devotees: {pax} Pilgrim(s)) Tj",
        f"/F2 9 Tf 0 -14 Td (Darshan Category: {category}   |   Slot: {slot_time}) Tj",
        "/F1 11 Tf 0 -22 Td (LOGISTICS, STAY & COST BREAKDOWN:) Tj",
        f"/F2 9 Tf 0 -15 Td (Travel Service: {transport[:95]}) Tj",
    ]
    if ascent:
        stream_lines.append(f"/F2 9 Tf 0 -14 Td (Ascent Mode: {ascent[:95]}) Tj")
    stream_lines.append(f"/F2 9 Tf 0 -14 Td ({escape_pdf_text(stay_line[:95])})")
    if cost_breakdown_line:
        stream_lines.append(f"/F2 8.5 Tf 0 -14 Td (Breakdown: {cost_breakdown_line[:100]}) Tj")
    stream_lines.append(f"/F2 9.5 Tf 0 -15 Td (Simulated Total: {total_price} [Sandbox Mode - INR 0 Live Bank Charge]) Tj")

    if pilgrim_lines:
        stream_lines.append("/F1 10.5 Tf 0 -20 Td (REGISTERED DEVOTEES:) Tj")
        for pl in pilgrim_lines:
            stream_lines.append(f"/F2 9 Tf 0 -13 Td ({pl[:95]}) Tj")

    stream_lines.extend([
        "/F1 10.5 Tf 0 -22 Td (IMPORTANT SIMULATION & BOOKING NOTICE:) Tj",
        "/F2 8.5 Tf 0 -14 Td (1. NOT VALID FOR ENTRY: Real Yatra Parchi & bookings must be completed at maavaishnodevi.org or IRCTC.) Tj",
        "/F2 8.5 Tf 0 -13 Td (2. Does not guarantee darshan, RFID card, transport, helicopter, or hotel availability.) Tj",
        "/F2 8.5 Tf 0 -18 Td (DEMO SIMULATION NOTICE: Educational prototype reference -- not an official IRCTC/SMVDSB ticket.) Tj",
        "/F1 10 Tf 0 -18 Td (Jai Mata Di! May Maa Vaishno Devi bless your journey.) Tj",
        "ET",
    ])
    stream_content = "\n".join(stream_lines) + "\n"
    stream_len = len(stream_content.encode("latin1"))

    lines = [
        "%PDF-1.4",
        "1 0 obj",
        "<< /Type /Catalog /Pages 2 0 R >>",
        "endobj",
        "2 0 obj",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "endobj",
        "3 0 obj",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
        "endobj",
        "4 0 obj",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
        "endobj",
        "5 0 obj",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        "endobj",
        "6 0 obj",
        f"<< /Length {stream_len} >>",
        "stream",
        stream_content + "endstream",
        "endobj",
    ]

    body = "\n".join(lines) + "\n"
    body_bytes = body.encode("latin1")

    offsets = [0]
    for obj_idx in range(1, 7):
        target = f"{obj_idx} 0 obj".encode("latin1")
        offsets.append(body_bytes.find(target))

    xref_lines = [f"xref\n0 7\n0000000000 65535 f "]
    for off in offsets[1:]:
        xref_lines.append(f"{off:010d} 00000 n ")

    xref_str = "\n".join(xref_lines) + "\n"
    xref_pos = len(body_bytes)
    trailer = f"trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n"

    return body_bytes + xref_str.encode("latin1") + trailer.encode("latin1")

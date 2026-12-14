
"""
agents/coordinator.py
The orchestrator. Owns no data-fetching logic itself - it routes a
pilgrim's free-text message to the right specialist agent(s) and
assembles their outputs into one response, which is the core of the
"multi-agent" architecture:

  ConversationAgent  -> understands the message (any language) and
                         phrases replies with devotional warmth
  TransportAgent /
  DarshanAgent        -> (agent.py's build_plan, already tested) finds
                         and ranks real-timing-safe transport + darshan
                         combinations
  HotelAgent           -> (db.search_hotels) finds hotel options
  SightseeingAgent      -> (explore_data.py via ContentAgent) suggests
                         places, with real history + video links
  ItineraryAgent         -> assembles the final day-wise plan

This module doesn't touch Streamlit at all - app.py calls into it and
handles all rendering, so the agent logic stays testable on its own.
"""
import logging
import os
import re
from typing import Optional, Dict, Any, List
import agent as legacy_agent
import db
from agents import conversation_agent, content_agent, itinerary_agent, knowledge_agent, recommendation_agent, rpa_agent

logger = logging.getLogger(__name__)


def get_greeting():
    return conversation_agent.greeting()


def process_itinerary_message(user_text, current_request=None, current_itinerary=None, last_context=None):
    """Handles day-by-day itinerary queries and edits."""
    if not current_itinerary:
        if current_request:
            current_itinerary = itinerary_agent.generate_default_itinerary(current_request)
        else:
            dummy_req = {"duration_days": 4, "origin": "your departure point (suggested assumption: New Delhi)", "pax": 1}
            current_itinerary = itinerary_agent.generate_default_itinerary(dummy_req)

    cmd = itinerary_agent.parse_itinerary_command(user_text, itinerary=current_itinerary, context=last_context)

    if cmd.get("ambiguous"):
        return {
            "intent": "ITINERARY",
            "reply": f"🙏 **Jai Mata Di!**\n\n{cmd.get('ambiguity_prompt', 'Which activity or day would you like to modify?')}",
            "plan": {"status": "NEEDS_INFO", "message": "Clarification required."},
            "request": current_request,
            "itinerary": current_itinerary,
            "recommendation": None,
            "last_itinerary_context": last_context,
            "source": "itinerary_agent",
            "response_source": "itinerary_agent",
            "knowledge_source": "itinerary_templates",
        }

    valid, err_msg = itinerary_agent.validate_itinerary_command(current_itinerary, cmd)
    if not valid:
        return {
            "intent": "ITINERARY",
            "reply": f"🙏 **Jai Mata Di!**\n\n{err_msg}",
            "plan": {"status": "NEEDS_INFO", "message": err_msg},
            "request": current_request,
            "itinerary": current_itinerary,
            "recommendation": None,
            "last_itinerary_context": last_context,
            "source": "itinerary_agent",
            "response_source": "itinerary_agent",
            "knowledge_source": "itinerary_templates",
        }

    if cmd["action"] == "SHOW":
        reply, new_ctx = itinerary_agent.format_show_reply(current_itinerary, cmd)
        return {
            "intent": "ITINERARY",
            "reply": reply,
            "plan": None,
            "request": current_request,
            "itinerary": current_itinerary,
            "recommendation": None,
            "last_itinerary_context": new_ctx or last_context,
            "source": "itinerary_agent",
            "response_source": "itinerary_agent",
            "knowledge_source": "itinerary_templates",
        }
    else:
        updated_itinerary, edit_summary, new_ctx = itinerary_agent.apply_itinerary_edit(current_itinerary, cmd)
        full_reply = f"{edit_summary}\n\n" + itinerary_agent.format_full_itinerary_card(updated_itinerary)
        return {
            "intent": "ITINERARY",
            "reply": full_reply,
            "plan": None,
            "request": current_request,
            "itinerary": updated_itinerary,
            "recommendation": None,
            "last_itinerary_context": new_ctx or last_context,
            "source": "itinerary_agent",
            "response_source": "itinerary_agent",
            "knowledge_source": "itinerary_templates",
        }


def process_trip_message(user_text, current_request=None, current_itinerary=None, api_key=None, base_url=None):
    """Entry point for the conversational trip search.
    Returns a dict: {reply, plan, request, recommendation, itinerary} where plan is build_plan()'s output
    (status, options, etc.), reply is the natural-language message, request is the state-accumulated
    trip request dict, and recommendation is the personalized travel recommendation."""
    request = conversation_agent.understand_request(user_text, current_request=current_request, api_key=api_key, base_url=base_url)

    # Check for ambiguous change request
    if legacy_agent.is_ambiguous_change(user_text):
        diff_check = legacy_agent.get_changed_fields(current_request, request)
        if not diff_check:
            return {
                "reply": (
                    "🙏 **Jai Mata Di!**\n\n"
                    "What would you like to change — duration, travel mode, number of travellers, starting city, or something else?"
                ),
                "plan": {"status": "NEEDS_INFO", "message": "Clarification required."},
                "request": current_request or request,
                "itinerary": current_itinerary,
                "recommendation": None,
            }

    plan = legacy_agent.build_plan(request)

    # Use the selected transport mode for itinerary generation.
    # This prevents the itinerary from defaulting to Train when
    # the actual selected option is a Flight/Bus/etc.
    if (
        request
        and not request.get("mode")
        and plan.get("options")
    ):
        selected_option = plan["options"][0]
        transport = selected_option.get("transport") or selected_option.get("flight")

        if transport and transport.get("mode"):
            request["mode"] = transport["mode"]

    reply = conversation_agent.craft_reply(
        user_text,
        plan["status"],
        plan,
        api_key=api_key,
        base_url=base_url,
    )

    rec = recommendation_agent.generate_recommendation(request)

# Sync or generate itinerary

    # Sync or generate itinerary
    itinerary = current_itinerary
    if not itinerary and request and request.get("duration_days"):
        itinerary = itinerary_agent.generate_default_itinerary(request)
    elif itinerary and request and request.get("duration_days"):
        itinerary = itinerary_agent.sync_itinerary_duration(current_itinerary, request["duration_days"], request)

    # Compute edit diff if previous request existed
    diff = legacy_agent.get_changed_fields(current_request, request)
    edit_summary = ""
    if diff:
        edit_summary = legacy_agent.format_edit_confirmation(diff)

    # Assemble response
    reply_parts = []
    if edit_summary:
        reply_parts.append(edit_summary)
    if rec and (request.get("group_type") or request.get("travel_style") or request.get("trip_focus") or request.get("origin") or request.get("duration_days")):
        reply_parts.append(rec["formatted_card"])
    reply_parts.append(reply)

    final_reply = "\n\n---\n".join(reply_parts)

    return {
        "reply": final_reply,
        "plan": plan,
        "request": request,
        "itinerary": itinerary,
        "recommendation": rec,
        "diff": diff,
        "source": "trip_coordinator",
        "response_source": "conversation_agent",
        "knowledge_source": "local_catalog",
    }


def get_trip_recommendation(request):
    """Coordinator-facing wrapper for recommendation engine."""
    return recommendation_agent.generate_recommendation(request)


def detect_intent(user_text):
    """Coordinator-facing wrapper so app.py does not import conversation_agent."""
    return conversation_agent.detect_intent(user_text)


def _resolve_destination_images(user_text, detected_place=None, specific_places=None, matched_places=None):
    """
    Deterministically resolves verified destination photographs for conversational chat turns.
    Guarantees:
    - Never hallucinates image URLs, licenses, or attributions.
    - Sourced strictly from verified MongoDB Atlas destination records or verified catalog fallback.
    - Only triggered when query is about specific tourist attractions or regional sightseeing.
    - Returns empty gallery if destination has no verified photograph (preserving visual fallback).
    """
    try:
        from services.destination_ingestion.storage import get_verified_images_map
        images_map = get_verified_images_map()
    except Exception:
        images_map = {}

    import mongo_db

    # 0. Precision Guard: Distinguish destination-photo requests from transport,
    # booking, timetable, registration, and general procedural queries.
    # Strictly remove broad reliance on "show me" as a photo intent.
    has_photo_intent = False
    is_transport_or_procedural = False
    if user_text:
        has_photo_intent = bool(re.search(r"\b(photos?|pictures?|pics?|images?|photographs?|gallery|snapshots?)\b", user_text, re.I))
        is_transport_or_procedural = bool(re.search(
            r"\b(train|trains|flight|flights|bus|buses|railway|irctc|timetable|timetables|schedule|schedules|timings?|fare|fares|ticket|tickets|pnr|vande bharat|"
            r"how to reach|how do i reach|route|routes|station|airport|platform|"
            r"helicopter|helipad|ropeway|cable car|battery car|electric vehicle|palki|palanquin|pony|horse|pithoo|"
            r"rfid|parchi|yatra slip|registration|register|how to register|counter|"
            r"booking|procedure|procedures|process|steps|guidelines|"
            r"locker|lockers|cloakroom|luggage|storage|deposit|"
            r"bhojanalaya|langar|food|eating|meals?|kitchen|"
            r"rules|restrictions|prohibited|allowed|banned|dress code|documents|id card|proof|"
            r"medical|dispensary|doctor|hospital|first aid|oxygen|altitude|breathing|sickness|"
            r"weather|forecast|temperature|climate|rainfall|snowfall|snow|rain|"
            r"budget|cost|price|packages?|per person|expense)\b",
            user_text,
            re.I
        ))
        if is_transport_or_procedural and not has_photo_intent:
            return [], None

        # Precision Guard: Suppress photographs for specific valleys that do not have verified photos in catalog
        if re.search(r"\b(doodhpathri|doodh\s*pathri|valley\s*of\s*milk|baisaran(\s*valley|\s*meadow)?|mini\s*switzerland|betaab(\s*valley)?)\b", user_text, re.I):
            return [], None

    # Guard against cross-turn image leakage from last_tourism_place:
    # If detected_place came from a previous turn and wasn't mentioned in user_text,
    # only attach photos if user explicitly asked for photos of it via follow-up pronouns.
    if detected_place and not specific_places and user_text:
        place_mentioned = bool(re.search(r"\b" + re.escape(detected_place) + r"\b", user_text, re.I))
        is_followup = bool(knowledge_agent.is_place_followup(user_text))
        if not place_mentioned and not (has_photo_intent and is_followup):
            detected_place = None

    photo_filter = None
    target_name = detected_place

    # Precision destination mapping for sub-valleys and shrines
    if user_text:
        if re.search(r"\b(aru\s*valley|aru)\b", user_text, re.I):
            target_name = "Kashmir Valley"
            photo_filter = "aru"
        elif re.search(r"\bchandanwari\b", user_text, re.I):
            target_name = "Kashmir Valley"
            photo_filter = "chandanwari"
        elif re.search(r"\b(vaishno\s*devi\s*bhawan|bhawan|holy\s*cave|mata\s*vaishno\s*devi\s*bhawan)\b", user_text, re.I):
            target_name = "Katra"
            photo_filter = "bhawan"
        elif re.search(r"\b(katra|katra\s*town)\b", user_text, re.I):
            target_name = "Katra"
            if has_photo_intent:
                photo_filter = "katra_town"

    # 1. Direct single destination match
    if not target_name and specific_places:
        target_name = specific_places[0].get("name") if isinstance(specific_places[0], dict) else specific_places[0]

    if not target_name and user_text:
        found = knowledge_agent.find_specific_places(user_text)
        if found:
            target_name = found[0].get("name")

    # If the query is transport or procedural, suppress destination photos even if a place name was mentioned
    if is_transport_or_procedural and not has_photo_intent:
        return [], None

    # Never attach generic Katra photographs without explicit request.
    # Handle Katra destination intent:
    # - Bhawan-specific queries receive ONLY authentic Bhawan/Holy Cave photographs.
    # - Ordinary Katra queries with explicit photo intent receive Katra municipal overviews.
    # - Generic Katra inquiries without photo intent are suppressed.
    if target_name == "Katra":
        is_bhawan = bool(re.search(r"\b(bhawan|vaishno\s*devi|shrine|holy\s*cave)\b", user_text or "", re.I))
        if is_bhawan:
            photo_filter = "bhawan"
        elif has_photo_intent:
            photo_filter = "katra_town"
        else:
            target_name = None

    if target_name:
        gallery = []
        dest_meta = {}
        # Check MongoDB Atlas if available
        if mongo_db.is_available() and mongo_db.tourist_attractions is not None:
            try:
                doc = mongo_db.tourist_attractions.find_one(
                    {"name": {"$regex": f"^{re.escape(target_name)}$", "$options": "i"}},
                    {"_id": 0, "name": 1, "id": 1, "district": 1, "image_gallery": 1, "image_url": 1}
                )
                if doc and doc.get("image_gallery"):
                    gallery = doc.get("image_gallery", [])
                    dest_meta = {"name": doc.get("name"), "id": doc.get("id"), "district": doc.get("district")}
            except Exception:
                pass

        # Check local verified map
        if not gallery:
            mapped = images_map.get(target_name) or images_map.get(target_name.lower().strip())
            if mapped and mapped.get("image_gallery"):
                gallery = mapped.get("image_gallery", [])
                dest_meta = {"name": target_name, "id": mapped.get("destination_id")}

        if gallery:
            if photo_filter == "aru":
                gallery = [img for img in gallery if "aru" in img.get("title", "").lower() or "aru" in img.get("image_url", "").lower()]
            elif photo_filter == "chandanwari":
                gallery = [img for img in gallery if "chandanwari" in img.get("title", "").lower() or "chandanwari" in img.get("image_url", "").lower()]
            elif photo_filter == "bhawan":
                gallery = [img for img in gallery if "bhawan" in img.get("title", "").lower() or "bhawan" in img.get("image_url", "").lower() or "holy cave" in img.get("title", "").lower()]
                if dest_meta:
                    dest_meta["name"] = "Holy Cave Bhawan (Mata Vaishno Devi)"
            elif photo_filter == "katra_town":
                gallery = [img for img in gallery if not ("bhawan" in img.get("title", "").lower() or "bhawan" in img.get("image_url", "").lower() or "holy cave" in img.get("title", "").lower())]
                if dest_meta:
                    dest_meta["name"] = "Katra"

            if gallery:
                return gallery[:3], dest_meta

    # 2. Regional multi-destination queries (e.g. Kishtwar, Srinagar, Jammu heritage)
    places_to_check = matched_places or []
    if not places_to_check and user_text:
        topic = knowledge_agent.classify_tourism_topic(user_text)
        if topic == "nearby_places":
            know = knowledge_agent.get_jk_tourism_knowledge(user_text)
            places_to_check = know.get("matched_places") or []

    if places_to_check:
        regional_gallery = []
        seen_places = set()
        for p in places_to_check:
            pname = p.get("name") if isinstance(p, dict) else p
            if not pname or pname in seen_places or pname == "Katra":
                continue

            gallery = []
            if mongo_db.is_available() and mongo_db.tourist_attractions is not None:
                try:
                    doc = mongo_db.tourist_attractions.find_one({"name": pname}, {"_id": 0, "image_gallery": 1})
                    if doc and doc.get("image_gallery"):
                        gallery = doc.get("image_gallery")
                except Exception:
                    pass

            if not gallery:
                mapped = images_map.get(pname) or images_map.get(pname.lower().strip())
                if mapped and mapped.get("image_gallery"):
                    gallery = mapped.get("image_gallery")

            if gallery:
                photo = dict(gallery[0])
                photo["destination_name"] = pname
                regional_gallery.append(photo)
                seen_places.add(pname)
                if len(regional_gallery) >= 3:
                    break

        if regional_gallery:
            return regional_gallery, {"name": "Recommended Regional Destinations", "count": len(regional_gallery)}

    return [], None


def answer_tourism_query(user_text, last_tourism_place=None, current_request=None, conversation_language=None):
    """
    Handles tourism queries using MongoDB-grounded LangChain tool-calling
    powered by Groq (openai/gpt-oss-20b).
    When MongoDB retrieval and LLM response succeed, uses the grounded LLM answer.
    When MongoDB or Groq is unavailable, smoothly falls back to the local knowledge agent.
    """
    # Step 1: Query the MongoDB-powered LangChain agent only if MongoDB Atlas is actively connected.
    mongodb_result = {}
    mongodb_error = None

    try:
        import mongo_db
        if mongo_db.is_available() and os.environ.get("GROQ_API_KEY"):
            import mongodb_agent
            mongodb_result = mongodb_agent.answer_mongodb_query(user_text, target_language=conversation_language)
    except Exception as exc:
        mongodb_error = str(exc)

    # Condition A: MongoDB retrieval and LLM response succeeded
    if (
        mongodb_result.get("status") in ("success", "no_tool_call")
        and mongodb_result.get("answer")
        and len(mongodb_result["answer"].strip()) > 10
    ):
        llm_reply = mongodb_result["answer"].strip()

        # Extract place and classification for context tracking without running duplicate local pipeline
        query_kind = knowledge_agent.classify_tourism_topic(user_text, last_place=last_tourism_place)
        specific_places = knowledge_agent.find_specific_places(user_text)
        detected_place = specific_places[0]["name"] if specific_places else last_tourism_place

        images, dest_meta = _resolve_destination_images(
            user_text=user_text,
            detected_place=detected_place,
            specific_places=specific_places,
        )

        return {
            "intent": "TOURISM",
            "reply": llm_reply,
            "plan": None,
            "request": current_request,
            "itinerary": None,
            "query_kind": query_kind,
            "last_tourism_place": detected_place,
            "destination_images": images,
            "matched_destination": dest_meta,
            "mongodb_tool_results": mongodb_result.get("tool_results", []),
            "mongodb_status": mongodb_result.get("status", "success"),
            "source": "mongodb_llm",
            "response_source": mongodb_result.get("response_source", "mongodb_llm"),
            "knowledge_source": mongodb_result.get("knowledge_source", "atlas"),
        }

    # Condition B / C / D: Fallback to existing local knowledge_agent, RAG, and conversation_agent
    knowledge = knowledge_agent.get_jk_tourism_knowledge(
        user_text,
        last_place=last_tourism_place,
    )

    # Check if query is asking for facilities, safety, regulations, or practical guidance
    is_facility_or_guidance = bool(re.search(
        r"\b(locker|lockers|cloakroom|cloakrooms|luggage|storage|deposit|langar|langars|bhojanalaya|bhojanalayas|food|eating|meals?|kitchen|wheelchair|wheelchairs|elderly|senior|seniors|parents|disabled|disability|handicapped|battery car|battery cars|electric car|electric vehicle|palki|palkis|palanquin|pithoo|porter|prohibited|banned|allowed|not allowed|forbidden|rules inside|restrictions|items|leather|tobacco|alcohol|drone|night|safe at night|trek at night|illuminated|lighting|dark|helicopter|helipad|ropeway|cable car|operating|suspended|suspension|rfid|parchi|yatra slip|registration counter|how to register|mandatory pass|medical|dispensary|oxygen|emergency|doctor|hospital|first aid|ambulance|what to wear|dress code|documents|id card)\b",
        user_text,
        re.IGNORECASE
    ))

    # If legacy knowledge agent did not match a specific topic or place, query RAG knowledge foundation
    is_general_unmatched = (
        knowledge.get("query_kind") == "general"
        and not knowledge.get("matched_places")
    )

    rag_used = False
    rag_sources = []
    if is_facility_or_guidance or is_general_unmatched:
        try:
            from rag.retriever import get_retriever
            retriever = get_retriever()
            rag_res = retriever.retrieve(
                user_text,
                conversation_context={"last_tourism_place": last_tourism_place},
            )
            if rag_res.get("relevant_found") and rag_res.get("context"):
                rag_used = True
                rag_sources = rag_res.get("sources") or []
                clean_lines = [l for l in rag_res["context"].split("\n") if not l.startswith("--- Source:")]
                body = "\n".join(clean_lines).strip()
                top_src = rag_sources[0] if rag_sources else {}
                src_title = top_src.get("title", "Official Shri Mata Vaishno Devi Shrine Board Documentation")
                src_url = top_src.get("source_url", "")
                citation = f"\n\n*Verified Source: [{src_title}]({src_url})*" if src_url else f"\n\n*Verified Source: {src_title}*"
                reply = f"🙏 **Jai Mata Di!**\n\n{body}{citation}"
            else:
                reply = conversation_agent.format_tourism_reply(knowledge)
        except Exception as rag_err:
            logger.debug("Local RAG retrieval error in coordinator: %s", rag_err)
            reply = conversation_agent.format_tourism_reply(knowledge)
    else:
        reply = conversation_agent.format_tourism_reply(knowledge)

    images, dest_meta = _resolve_destination_images(
        user_text=user_text,
        detected_place=knowledge.get("last_place"),
        specific_places=knowledge.get("matched_places") if knowledge.get("query_kind") == "place" else None,
        matched_places=knowledge.get("matched_places") if knowledge.get("query_kind") == "nearby_places" else None,
    )

    result = {
        "intent": "TOURISM",
        "reply": reply,
        "plan": None,
        "request": current_request,
        "itinerary": None,
        "query_kind": "rag_knowledge" if rag_used else knowledge.get("query_kind"),
        "last_tourism_place": knowledge.get("last_place"),
        "destination_images": images,
        "matched_destination": dest_meta,
        "mongodb_tool_results": mongodb_result.get("tool_results", []),
        "mongodb_status": mongodb_result.get(
            "status",
            "error" if mongodb_error else "fallback",
        ),
        "source": "rag_knowledge" if rag_used else "local_fallback",
        "response_source": "rag_retriever" if rag_used else "conversation_agent",
        "knowledge_source": "rag_foundation" if rag_used else "local_fallback",
        "knowledge_sources": rag_sources if rag_used else [],
    }

    if mongodb_error:
        result["mongodb_error"] = mongodb_error

    return result

def process_weather_message(user_text, current_request=None):
    """Handles weather guidance queries using elevation-aware weather tool."""
    import weather
    from agents import tools
    loc_query = user_text if user_text else "Katra"
    try:
        w = tools.check_weather_tool.invoke({"location": loc_query})
    except Exception:
        w = weather.get_weather_summary(loc_query)

    if w.get("status") == "UNRECOGNIZED_LOCATION":
        reply = w.get("clarification_message") or (
            f"🙏 **Jai Mata Di!** Location '{w.get('location')}' was not recognized along the Vaishno Devi trek route. "
            "Supported pilgrimage locations are:\n"
            "1. **Katra Town** (~750 m)\n"
            "2. **Ardhkuwari** (~1,400 m)\n"
            "3. **Vaishno Devi Bhawan** (~1,585 m)\n"
            "4. **Bhairon Temple** (~2,011 m)\n\n"
            "Please specify one of these locations or ask to compare them."
        )
        res = {
            "intent": "WEATHER",
            "status": "UNRECOGNIZED_LOCATION",
            "reply": reply,
            "plan": None,
            "request": current_request,
            "itinerary": None,
            "source": "weather_service",
            "response_source": "weather_service",
            "knowledge_source": "weather_service",
            "weather": w,
            "tool_execution": {
                "tool": "check_weather_tool",
                "status": "unrecognized_location",
                "results": w
            }
        }
        try:
            from utils.provenance import attach_provenance_to_response
            return attach_provenance_to_response(res)
        except Exception:
            return res

    summary = w.get("summary") or w.get("condition", "Pleasant")
    low_c = w.get("low_c")
    high_c = w.get("high_c")
    cur_c = w.get("temperature_c")
    humidity_pct = w.get("humidity_pct")
    precip_pct = w.get("precipitation_probability_pct")
    wind_kmh = w.get("wind_speed_kmh")
    wind_max_kmh = w.get("wind_speed_max_kmh")
    date_str = w.get("date") or ""
    advisory = w.get("advisory", "")
    source = w.get("source", "seasonal_average")
    is_fallback_src = str(source).lower() not in ("forecast", "open_meteo", "open_meteo_live", "live") or w.get("freshness_status") == "fallback"
    loc_name = w.get("location_name") or w.get("location") or "Katra"

    src_label = (
        "Seasonal Climate Estimate"
        if is_fallback_src
        else "Live Forecast (Open-Meteo)"
    )
    if cur_c is not None and low_c is not None and high_c is not None:
        temp_detail = f"{cur_c}°C (Range: {low_c}°C to {high_c}°C)"
    elif cur_c is not None:
        temp_detail = f"{cur_c}°C"
    elif low_c is not None and high_c is not None:
        temp_detail = f"{low_c}°C to {high_c}°C"
    else:
        temp_detail = "Not available"

    wind_text = (
        f"{wind_kmh} km/h"
        if wind_kmh is not None
        else ("Not available (seasonal estimate)" if is_fallback_src else "Not available")
    )
    if wind_max_kmh is not None and wind_kmh is not None and wind_max_kmh != wind_kmh:
        wind_text = f"{wind_kmh} km/h (Daily Max: {wind_max_kmh} km/h)"
    precip_text = (
        f"{precip_pct}% chance"
        if precip_pct is not None
        else ("Not available (seasonal estimate)" if is_fallback_src else "Not available")
    )
    humidity_text = f" | Humidity: {humidity_pct}%" if humidity_pct is not None else ""
    metrics_line = f"• **Precipitation & Wind:** {precip_text} | Wind speed: {wind_text}{humidity_text}"
    date_line = f"• **Forecast Date:** {date_str}\n" if date_str else ""

    from agents.multilingual_canonicalizer import augment_query_for_routing
    q_canon = augment_query_for_routing(str(user_text or "")).lower()

    # Multi-location or comparison reply formatting
    if w.get("is_multi_location") and w.get("comparison"):
        comp = w["comparison"]
        loc_bullets = "\n".join([
            (
                f"• **{l['location']} (~{l['elevation_m']} m):** {l.get('condition', 'Clear')}, "
                f"{l['low_c']}°C to {l['high_c']}°C "
                f"(Rain: {l['precipitation_probability_pct'] if l.get('precipitation_probability_pct') is not None else 'N/A'}%, "
                f"Wind: {l['wind_speed_kmh'] if l.get('wind_speed_kmh') is not None else 'Not available (seasonal estimate)'}"
                f"{' km/h' if l.get('wind_speed_kmh') is not None else ''})"
            )
            for l in w.get("locations", [])
        ])
        disclaimer_text = str(w.get("disclaimer") or "").strip()
        fallback_footer = (
            f"\n\n_{disclaimer_text}_"
            if (
                is_fallback_src
                and disclaimer_text
                and disclaimer_text != weather.MOUNTAIN_WEATHER_DISCLAIMER
            )
            else ""
        )
        reply = (
            "🙏 **Jai Mata Di! Pilgrimage Trek Weather Guidance & Comparison:**\n\n"
            f"{loc_bullets}\n\n"
            f"• **Elevation & Climate Comparison:** {comp.get('summary_text', '')}\n"
            f"• **Data Source:** {src_label}\n"
            f"• **Pilgrim Advisory:** {advisory}"
            f"{fallback_footer}"
        )
    elif "bhawan" in q_canon:
        elev_val = w.get('elevation_m', 1585)
        reply = (
            "🙏 **Jai Mata Di! Vaishno Devi Bhawan Weather Guidance:**\n\n"
            f"• **Elevation:** ~{elev_val:,} m (~5,200 ft)\n"
            f"{date_line}"
            f"• **Condition:** {summary}\n"
            f"• **Temperature Range:** {temp_detail}\n"
            f"{metrics_line}\n"
            f"• **Data Source:** {src_label}\n"
            f"• **Pilgrim Advisory:** {advisory}\n\n"
            "_The Bhawan shrine (~5,200 ft) runs significantly colder than Katra town. Warm woollens and thermal wear are strongly recommended._"
        )
    elif "ardhkuwari" in q_canon or "garbh" in q_canon:
        elev_val = w.get('elevation_m', 1400)
        reply = (
            "🙏 **Jai Mata Di! Ardhkuwari Weather Guidance:**\n\n"
            f"• **Elevation:** ~{elev_val:,} m\n"
            f"{date_line}"
            f"• **Condition:** {summary}\n"
            f"• **Temperature Range:** {temp_detail}\n"
            f"{metrics_line}\n"
            f"• **Data Source:** {src_label}\n"
            f"• **Pilgrim Advisory:** {advisory}\n\n"
            "_Midway trek milestone — keep a light jacket accessible while waiting for Garbh Joon cave Darshan._"
        )
    elif "bhairon" in q_canon:
        elev_val = w.get('elevation_m', 2011)
        reply = (
            "🙏 **Jai Mata Di! Bhairon Temple Weather Guidance:**\n\n"
            f"• **Elevation:** ~{elev_val:,} m (~6,600 ft)\n"
            f"{date_line}"
            f"• **Condition:** {summary}\n"
            f"• **Temperature Range:** {temp_detail}\n"
            f"{metrics_line}\n"
            f"• **Data Source:** {src_label}\n"
            f"• **Pilgrim Advisory:** {advisory}\n\n"
            "_Highest point of pilgrimage (~6,600 ft) — high wind exposure and sub-zero night chills in winter. Heavy woollens and windproof jacket required._"
        )
    else:
        # Default Katra Town formatting - preserves exact test expectation 'Katra Weather Guidance'
        default_note = "\n• **Selection Note:** Location was not specified; showing Katra Town base elevation (~750 m). You can also ask for Ardhkuwari, Bhawan, or Bhairon Temple." if w.get("is_default_location") else ""
        reply = (
            "🙏 **Jai Mata Di! Katra Weather Guidance:**\n\n"
            f"• **Location:** {loc_name} (~{w.get('elevation_m', 750)} m){default_note}\n"
            f"{date_line}"
            f"• **Condition:** {summary}\n"
            f"• **Temperature Range:** {temp_detail}\n"
            f"{metrics_line}\n"
            f"• **Data Source:** {src_label}\n"
            f"• **Pilgrim Advisory:** {advisory}\n\n"
            "_The Bhawan shrine (~5,200 ft) runs several degrees cooler than Katra town — pack an extra warm layer for evening treks._"
        )

    res = {
        "intent": "WEATHER",
        "reply": reply,
        "plan": None,
        "request": current_request,
        "itinerary": None,
        "source": "weather_service",
        "response_source": "weather_service",
        "knowledge_source": "weather_service",
        "weather": w,
        "tool_execution": {
            "tool": "check_weather_tool",
            "status": "success",
            "results": w
        }
    }
    try:
        from utils.provenance import attach_provenance_to_response
        return attach_provenance_to_response(res)
    except Exception:
        return res


def process_booking_message(user_text, current_request=None, pending_options=None):
    """Handles booking execution with Human-in-the-Loop confirmation gate."""
    from agents import tools

    t_lower = (user_text or "").lower()
    is_booking_intent = any(
        bi in t_lower
        for bi in [
            "i want to", "help me", "how to", "proceed with booking",
            "continue with the booking", "continue to booking", "proceed to booking"
        ]
    )
    explicit_confirm_keywords = [
        "confirm booking", "yes, confirm", "yes confirm", "authorize booking",
        "yes, authorize", "yes authorize", "yes, proceed with authorization", "i confirm"
    ]
    is_explicit_confirmed = any(w in t_lower for w in explicit_confirm_keywords) and not is_booking_intent

    opt = None
    if pending_options and pending_options.get("options"):
        opt_match = re.search(r"option\s*(\d+)", t_lower)
        if opt_match:
            idx = int(opt_match.group(1)) - 1
            if 0 <= idx < len(pending_options["options"]):
                opt = pending_options["options"][idx]
        if not opt:
            opt = pending_options["options"][0]

    pax = current_request.get("pax", 1) if current_request else 1
    tr = (opt.get("transport") or opt.get("flight") or {}) if opt else {}
    origin = (current_request.get("origin") if current_request else None) or tr.get("origin") or "your departure point"
    s = (opt.get("slot") or {}) if opt else {}

    # Human Confirmation Gate: require explicit confirmation before invoking RPA
    if not is_explicit_confirmed:
        mode_label = tr.get("mode", "Train").title()
        cat_label = s.get("category", "Normal Darshan")
        op_label = tr.get("operator", "Railways")
        price = opt.get("total_price", 1000) if opt else 1000

        reply = (
            "🙏 **Jai Mata Di! Human Confirmation Required**\n\n"
            "You are about to proceed with the following booking:\n"
            f"• **Route:** {origin} → Katra\n"
            f"• **Transport:** {mode_label} ({op_label})\n"
            f"• **Yatra Slot:** {cat_label}\n"
            f"• **Passengers:** {pax} pilgrim{'s' if pax > 1 else ''}\n"
            f"• **Estimated Total:** ₹{price}\n\n"
            "⚠️ **Confirmation Gate:** Do you authorize our Playwright RPA agent to execute this booking?\n\n"
            "_Reply **'Confirm booking'** or **'Yes, proceed'** to execute authorization._"
        )
        return {
            "intent": "BOOKING",
            "reply": reply,
            "plan": None,
            "request": current_request,
            "itinerary": None,
            "source": "rpa_playwright",
            "response_source": "rpa_agent",
            "knowledge_source": "rpa_playwright",
            "tool_execution": {
                "tool": "execute_rpa_booking_tool",
                "status": "pending_human_confirmation"
            }
        }

    # Explicit confirmation present -> execute RPA tool
    rpa_kwargs = {
        "user_name": "Guest-User",
        "pax_count": pax,
        "transport_text": f"{tr.get('mode', 'train')} from {origin}",
        "slot_text": s.get("category", "Normal Darshan"),
        "total_price": float(opt.get("total_price", 1000) if opt else 1000),
        "headless": True,
    }

    try:
        rpa_info = tools.execute_rpa_booking_tool.invoke(rpa_kwargs)
    except Exception:
        rpa_info = rpa_agent.execute_playwright_mock_booking(
            user_name="Guest-User",
            pax_count=pax,
            transport_text=f"{tr.get('mode', 'train')} from {origin}",
            slot_text=s.get("category", "Normal Darshan"),
            total_price=float(opt.get("total_price", 1000) if opt else 1000),
            headless=True,
        )

    reply = (
        "🙏 **Jai Mata Di! Booking Executed & Confirmed!**\n\n"
        f"Your confirmation ID is **{rpa_info['booking_id']}**.\n"
        f"• **Playwright RPA Execution:** Verified via browser automation agent.\n"
        f"• **Total Paid (Mock):** ₹{rpa_info.get('total_price', 1000)}\n\n"
        "May Mata Vaishno Devi grant you a safe, blessed, and memorable yatra!"
    )

    return {
        "intent": "BOOKING",
        "reply": reply,
        "plan": None,
        "request": current_request,
        "itinerary": None,
        "source": "rpa_playwright",
        "response_source": "rpa_agent",
        "knowledge_source": "rpa_playwright",
        "rpa_info": rpa_info,
        "tool_execution": {
            "tool": "execute_rpa_booking_tool",
            "status": "success",
            "results": rpa_info
        }
    }


def route_message(
    user_text,
    current_request=None,
    current_itinerary=None,
    last_tourism_place=None,
    last_itinerary_context=None,
    pending_options=None,
    api_key=None,
    base_url=None,
    session_id=None,
    llm=None,
    user_id=None,
    conversation_language=None,
):
    """Top-level dispatcher and entry point for the persistent conversational trip orchestrator.
    Routes to agents.orchestrator.orchestrate_conversational_turn while maintaining backward
    compatibility for existing callers and legacy wizard routes.
    """
    import agents.central_agent as central_agent
    return central_agent.process_conversational_turn(
        user_text=user_text,
        session_id=session_id,
        current_request=current_request,
        current_itinerary=current_itinerary,
        last_tourism_place=last_tourism_place,
        last_itinerary_context=last_itinerary_context,
        pending_options=pending_options,
        api_key=api_key,
        base_url=base_url,
        llm=llm,
        user_id=user_id,
        conversation_language=conversation_language,
    )


def route_message_stream(
    user_text,
    current_request=None,
    current_itinerary=None,
    last_tourism_place=None,
    last_itinerary_context=None,
    pending_options=None,
    api_key=None,
    base_url=None,
    session_id=None,
    llm=None,
    user_id=None,
    conversation_language=None,
):
    """Streaming generator wrapper routing to central_agent.process_conversational_turn_stream."""
    import agents.central_agent as central_agent
    return central_agent.process_conversational_turn_stream(
        user_text=user_text,
        session_id=session_id,
        current_request=current_request,
        current_itinerary=current_itinerary,
        last_tourism_place=last_tourism_place,
        last_itinerary_context=last_itinerary_context,
        pending_options=pending_options,
        api_key=api_key,
        base_url=base_url,
        llm=llm,
        user_id=user_id,
        conversation_language=conversation_language,
    )



def get_hotel_options(check_in_date, category=None):
    """HotelAgent duty - retrieves verified Katra accommodation catalog properties.
    Returns empty list on failure or unmatched search; strictly refuses to expose synthetic hotels."""
    try:
        from services.accommodation_catalog import search_hotels_for_orchestrator
        return search_hotels_for_orchestrator(check_in_date=check_in_date, category=category)
    except Exception as e:
        logger.warning(f"Error querying verified Katra accommodation catalog in coordinator: {e}")
        return []


def get_sightseeing_places(category=None):
    """SightseeingAgent duty - real places with history + video links attached."""
    return content_agent.get_all_places_enriched(category)


def get_place_content(place_name):
    return content_agent.get_enriched_place(place_name)


def get_tourism_knowledge(query: str = ""):
    """KnowledgeAgent duty - retrieves J&K tourism facts and route knowledge."""
    return knowledge_agent.get_jk_tourism_knowledge(query)


def get_personalized_places(travel_preferences: dict = None):
    """KnowledgeAgent duty - generates personalized tourist recommendations."""
    return knowledge_agent.get_personalized_recommendations(travel_preferences)


def build_final_itinerary(option, hotel=None, hotel_nights=0, sightseeing_places=None, request=None):
    return itinerary_agent.build_itinerary(option, hotel=hotel, hotel_nights=hotel_nights, sightseeing_places=sightseeing_places, request=request)


def confirm_booking(
    option,
    pax,
    user_name,
    hotel=None,
    hotel_nights=0,
    sightseeing_places=None,
    pilgrims=None,
    primary_contact=None,
    hotel_selected=True,
    transport_selected=True,
    own_vehicle=False,
    **kwargs
):
    """Delegates to the existing, tested booking logic, then adds a
    devotional confirmation message on top."""
    if isinstance(option, dict) and "flight" not in option and "transport" in option:
        option = dict(option)
        option["flight"] = option["transport"]
    booking_id = legacy_agent.confirm_booking(
        option,
        pax,
        user_name,
        hotel=hotel,
        hotel_nights=hotel_nights,
        sightseeing_places=sightseeing_places,
        pilgrims=pilgrims,
        primary_contact=primary_contact,
        hotel_selected=hotel_selected,
        transport_selected=transport_selected,
        own_vehicle=own_vehicle,
    )
    blessing = conversation_agent.confirmation_blessing()
    return booking_id, blessing


def execute_rpa_demo(user_name, pax_count, transport_text, slot_text, total_price, headless=True):
    """RPAAgent duty - runs safe Playwright mock booking workflow."""
    return rpa_agent.execute_playwright_mock_booking(
        user_name=user_name,
        pax_count=pax_count,
        transport_text=transport_text,
        slot_text=slot_text,
        total_price=total_price,
        headless=headless,
    )


def check_slot_availability_rpa(requested_date=None, category=None, headless=True, max_attempts=3):
    """RPAAgent duty (Week 5 & 6) - runs Playwright task to navigate mock portal calendar, retry with backoff, and extract slot statuses."""
    return rpa_agent.check_yatra_slot_availability(
        requested_date=requested_date,
        category=category,
        headless=headless,
        max_attempts=max_attempts,
    )


def process_availability_message(user_text, session_id=None, current_request=None):
    """RPAAgent duty (Week 7) - conversational availability checking wrapper routing to orchestrator with LangChain RPA tool."""
    import agents.central_agent as central_agent
    return central_agent.process_conversational_turn(
        user_text=user_text,
        session_id=session_id,
        current_request=current_request,
    )


def start_user_controlled_workflow(
    session_id: str,
    user_name: str,
    pax_count: int,
    transport_text: str,
    slot_text: str,
    total_price: float,
    checkpoint_mode: Optional[str] = None,
    headless: bool = True,
    db_path: Optional[str] = None,
):
    """RPAAgent duty (Week 8) - initiates user-controlled RPA workflow pausing at security checkpoints."""
    return rpa_agent.execute_user_controlled_booking_workflow(
        session_id=session_id,
        workflow_id=None,
        user_name=user_name,
        pax_count=pax_count,
        transport_text=transport_text,
        slot_text=slot_text,
        total_price=total_price,
        checkpoint_mode=checkpoint_mode,
        user_confirmed_action=False,
        headless=headless,
        db_path=db_path,
    )


def resume_user_controlled_workflow(
    session_id: str,
    workflow_id: str,
    user_confirmed_action: bool = True,
    manual_input_value: Optional[str] = None,
    simulate_manual_clearance: bool = False,
    headless: bool = True,
    db_path: Optional[str] = None,
):
    """RPAAgent duty (Week 8) - resumes paused RPA workflow upon explicit user confirmation and validation."""
    return rpa_agent.execute_user_controlled_booking_workflow(
        session_id=session_id,
        workflow_id=workflow_id,
        user_confirmed_action=user_confirmed_action,
        manual_input_value=manual_input_value,
        simulate_manual_clearance=simulate_manual_clearance,
        headless=headless,
        db_path=db_path,
    )


def cancel_user_controlled_workflow(
    session_id: str,
    workflow_id: str,
    reason: str = "User cancelled workflow",
    db_path: Optional[str] = None,
):
    """RPAAgent duty (Week 8) - safely cancels a paused user-controlled workflow."""
    from agents import session_store
    return session_store.cancel_user_workflow(
        workflow_id=workflow_id,
        session_id=session_id,
        reason=reason,
        db_path=db_path,
    )


def get_user_controlled_workflow_status(
    session_id: str,
    workflow_id: str,
    db_path: Optional[str] = None,
):
    """RPAAgent duty (Week 8) - retrieves current status of user-controlled workflow with session validation."""
    from agents import session_store
    return session_store.get_user_workflow(
        workflow_id=workflow_id,
        session_id=session_id,
        db_path=db_path,
    )




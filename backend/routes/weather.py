from typing import Optional
from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

import agents.coordinator as coordinator

router = APIRouter(
    prefix="/api/weather",
    tags=["Weather"],
)


class WeatherRequest(BaseModel):
    location: str = Field(..., min_length=1, max_length=200)
    force_refresh: bool = False
    session_id: Optional[str] = Field(default=None, max_length=128)


@router.post("/")
def weather(request: WeatherRequest, http_request: Request = None):
    if http_request is not None:
        from backend.routes.auth import verify_csrf_protection
        verify_csrf_protection(http_request)

    import weather as weather_mod
    from agents import conversation_agent
    from agents.auth_service import auth_service
    from utils.http_security import resolve_optional_consent_caller

    if request.force_refresh:
        weather_mod.clear_weather_cache()

    user_text = f"What is the weather in {request.location}?"
    detected_intent = conversation_agent.detect_intent(user_text)
    loc_status, _, _ = weather_mod.resolve_location_intent(request.location)
    is_deterministic_weather = (
        detected_intent == "WEATHER"
        and loc_status in ("MATCHED", "DEFAULT_KATRA", "UNRECOGNIZED_LOCATION")
    )
    if not is_deterministic_weather:
        current_user, effective_sid = resolve_optional_consent_caller(http_request, request.session_id)
        auth_service.verify_http_ai_disclosure_consent(
            http_request,
            user=current_user,
            session_id=effective_sid,
            groq_will_run=True,
        )

    result = coordinator.route_message(
        user_text=user_text
    )

    return result

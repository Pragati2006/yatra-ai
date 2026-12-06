from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

import agents.coordinator as coordinator

router = APIRouter(
    prefix="/api/weather",
    tags=["Weather"],
)


class WeatherRequest(BaseModel):
    location: str = Field(..., min_length=1, max_length=200)


@router.post("/")
def weather(request: WeatherRequest, http_request: Request = None):
    if http_request is not None:
        from backend.routes.auth import verify_csrf_protection
        verify_csrf_protection(http_request)
    result = coordinator.route_message(
        user_text=f"What is the weather in {request.location}?"
    )

    return result
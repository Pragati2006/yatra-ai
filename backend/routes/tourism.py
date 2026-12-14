import os
from typing import Optional
from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

import agents.coordinator as coordinator


router = APIRouter(
    prefix="/api/tourism",
    tags=["Tourism"],
)


class TourismRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=2000)
    last_tourism_place: str | None = Field(default=None, max_length=256)
    session_id: Optional[str] = Field(default=None, max_length=128)


@router.post("/")
def tourism(request: TourismRequest, http_request: Request = None):
    if http_request is not None:
        from backend.routes.auth import verify_csrf_protection
        verify_csrf_protection(http_request)

    import mongo_db
    from agents.auth_service import auth_service
    from utils.http_security import resolve_optional_consent_caller

    groq_will_run = bool(
        mongo_db.is_available() and os.environ.get("GROQ_API_KEY", "").strip()
    )
    if groq_will_run:
        current_user, effective_sid = resolve_optional_consent_caller(http_request, request.session_id)
        auth_service.verify_http_ai_disclosure_consent(
            http_request,
            user=current_user,
            session_id=effective_sid,
            groq_will_run=True,
        )

    result = coordinator.answer_tourism_query(
        user_text=request.query,
        last_tourism_place=request.last_tourism_place,
    )

    return result
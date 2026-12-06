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


@router.post("/")
def tourism(request: TourismRequest, http_request: Request = None):
    if http_request is not None:
        from backend.routes.auth import verify_csrf_protection
        verify_csrf_protection(http_request)
    result = coordinator.answer_tourism_query(
        user_text=request.query,
        last_tourism_place=request.last_tourism_place,
    )

    return result
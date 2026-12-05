"""Application configuration loaded exclusively from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv

# Load .env from project root when running locally; Render injects env vars directly.
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(_PROJECT_ROOT / ".env", override=False)

DEPRECATED_MODELS = {
    "gemini-2.5-pro",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
    "gemini-1.5-pro",
    "gemini-1.5-flash",
    "gemini-3.5-flash",
    "gemini-3.7-flash",
}

DEFAULT_MODEL = "gemini-3.5-flash-lite"
DEFAULT_THINKING_LEVEL = "low"
SUPPORTED_THINKING_LEVELS = {"minimal", "low", "medium", "high", "xhigh"}
MAX_REQUEST_CHARS = 12000
MIN_REQUEST_CHARS = 5


@dataclass(frozen=True)
class AppConfig:
    gemini_api_key: str
    gemini_model: str
    thinking_level: str
    flask_env: str
    port: int
    enable_web_research: bool
    model_substituted_from: str | None = None

    @property
    def ai_configured(self) -> bool:
        key = self.gemini_api_key.strip()
        return bool(key) and key != "your_key_here"

    @property
    def is_production(self) -> bool:
        return self.flask_env.lower() == "production"


def load_config() -> AppConfig:
    """Read runtime settings from environment without exposing secrets."""
    raw_key = os.getenv("GEMINI_API_KEY", "").strip()
    raw_model = os.getenv("GEMINI_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
    substituted_from: str | None = None
    if raw_model in DEPRECATED_MODELS:
        substituted_from = raw_model
        raw_model = DEFAULT_MODEL

    raw_thinking = os.getenv("GEMINI_THINKING_LEVEL", DEFAULT_THINKING_LEVEL).strip().lower()
    thinking_level = (
        raw_thinking if raw_thinking in SUPPORTED_THINKING_LEVELS else DEFAULT_THINKING_LEVEL
    )

    flask_env = os.getenv("FLASK_ENV", "development").strip() or "development"
    try:
        port = int(os.getenv("PORT", "5000"))
    except ValueError:
        port = 5000

    enable_web_research = os.getenv("ENABLE_WEB_RESEARCH", "true").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }

    return AppConfig(
        gemini_api_key=raw_key,
        gemini_model=raw_model,
        thinking_level=thinking_level,
        flask_env=flask_env,
        port=port,
        enable_web_research=enable_web_research,
        model_substituted_from=substituted_from,
    )

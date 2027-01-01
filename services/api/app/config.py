from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, Self

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]
LLM_MODELS = {"openai": "gpt-6-luna", "anthropic": "claude-opus-5-6"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,  # a boot error must not print keys
    )

    app_mode: Literal["fixture", "live"] = "fixture"
    auth_mode: Literal["demo", "password"] = "demo"
    allow_demo_auth_in_live: bool = False
    recorded_patient: bool = False  # in a live demo, an AI signer answers until a patient joins
    secret_key: str = ""
    database_url: str = ""
    db_pool_size: int = 10
    frontend_origin: str = "http://localhost:3000"
    api_base_url: str = "http://localhost:8000"
    demo_data: Literal["full", "small"] = "full"
    fixture_speed: float = 1.0
    demo_launch_per_minute: int = 30
    commands_per_minute: int = 240

    sign_speak_api_key: str = ""
    sign_speak_model: str = "iris.5.view"
    sign_speak_base_url: str = "https://api.sign-speak.com/v1"
    stt_provider: Literal["sign-speak", "off"] = "sign-speak"  # one key does signing and speech

    llm_provider: Literal["", "openai", "anthropic", "off"] = ""
    llm_api_key: str = ""
    openai_api_key: str = ""  # the usual name for it; LLM_API_KEY wins if both are set
    llm_model: str = ""  # empty = the provider's entry in LLM_MODELS
    llm_budget_usd: float = Field(default=10.0, ge=0, allow_inf_nan=False)  # total, not monthly
    embedding_provider: str = "local"
    embedding_base_url: str = ""
    embedding_api_key: str = ""
    embedding_model: str = ""

    stun_urls: str = ""
    turn_url: str = ""
    turn_username: str = ""
    turn_password: str = ""

    @model_validator(mode="before")
    @classmethod
    def drop_blanks(cls, values: Any) -> Any:
        # dotenv reads `KEY=   # note` as the value "# note"; blank means "use the default".
        return {
            k: v
            for k, v in values.items()
            if not (isinstance(v, str) and (not v.strip() or v.lstrip().startswith("#")))
        }

    @field_validator("fixture_speed")
    @classmethod
    def positive(cls, value: float) -> float:
        if value <= 0:
            raise ValueError("must be positive")
        return value

    @model_validator(mode="after")
    def check(self) -> Self:
        self.llm_api_key = self.llm_api_key or self.openai_api_key
        if self.llm_api_key and not self.llm_provider:
            # A key is all it takes: Claude keys start with sk-ant-, OpenAI keys with sk-.
            claude = self.llm_api_key.startswith("sk-ant-")
            self.llm_provider = "anthropic" if claude else "openai"
        default = LLM_MODELS.get(self.llm_provider, "")
        # A Claude model left in .env next to an OpenAI key, or the reverse, cannot work.
        mixed = self.llm_model.startswith("claude") != (self.llm_provider == "anthropic")
        if default and (not self.llm_model or mixed):
            self.llm_model = default
        real = self.app_mode == "live" or self.auth_mode == "password"
        if real and len(self.secret_key) < 32:
            raise ValueError("SECRET_KEY of at least 32 characters is required outside the demo")
        if (
            self.app_mode == "live"
            and self.auth_mode == "demo"
            and not self.allow_demo_auth_in_live
        ):
            raise ValueError("APP_MODE=live needs AUTH_MODE=password or ALLOW_DEMO_AUTH_IN_LIVE")
        if "*" in self.origins:
            raise ValueError("FRONTEND_ORIGIN must list exact origins")
        return self

    @property
    def origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.frontend_origin.split(",") if o.strip()]

    @property
    def ice_servers(self) -> list[dict[str, Any]]:
        servers: list[dict[str, Any]] = []
        stun = [u.strip() for u in self.stun_urls.split(",") if u.strip()]
        if stun:
            servers.append({"urls": stun})
        if self.turn_url:
            servers.append(
                {
                    "urls": [self.turn_url],
                    "username": self.turn_username,
                    "credential": self.turn_password,
                }
            )
        return servers


@lru_cache
def get_settings() -> Settings:
    return Settings()

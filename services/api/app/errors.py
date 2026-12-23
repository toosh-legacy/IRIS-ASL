"""Every failure leaves the API as ApiError. Messages are fixed strings, never user input."""

import logging
import traceback

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

log = logging.getLogger("signmind")

HTTP_CODES = {
    404: ("not_found", "Not found."),
    405: ("method_not_allowed", "That method is not allowed here."),
    413: ("too_large", "The request is too large."),
}


class ApiException(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(code)
        self.status, self.code, self.message = status, code, message


def not_found() -> ApiException:
    return ApiException(404, "not_found", "Not found.")


def error_response(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


def log_exception(where: str, exc: BaseException) -> None:
    """Exception messages can carry row values or transcript text, so log only type and location."""
    frames = traceback.extract_tb(exc.__traceback__)[-4:]
    trail = " > ".join(
        f"{f.filename.replace(chr(92), '/').split('/')[-1]}:{f.lineno}" for f in frames
    )
    log.error("%s failed: %s at %s", where, type(exc).__name__, trail)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiException)
    async def api_error(_: Request, exc: ApiException) -> JSONResponse:
        response = error_response(exc.status, exc.code, exc.message)
        if exc.status == 429:
            response.headers["Retry-After"] = "60"
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, __: RequestValidationError) -> JSONResponse:
        return error_response(422, "invalid_request", "The request is not valid.")

    @app.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException) -> JSONResponse:
        code, message = HTTP_CODES.get(exc.status_code, ("request_failed", "The request failed."))
        return error_response(exc.status_code, code, message)

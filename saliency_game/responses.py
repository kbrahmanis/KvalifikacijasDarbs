"""Return API errors in the two interface languages."""

from flask import jsonify


def api_error(latvian, english, status):
    """Keep the original Latvian error field and include an English translation."""
    return jsonify(error=latvian, error_en=english), status

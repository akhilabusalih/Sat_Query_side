"""Route explicit annual NDVI requests. A route can only open a review."""
import re

ROUTER = "satquery.ndvi.v1"

_METRIC = re.compile(r"\b(?:n[\s.]*d[\s.]*v[\s.]*i|normalized difference vegetation index)\b", re.I)
_EXPLAIN = re.compile(
    r"\b(?:explain|define|definition|meaning|formula|tutorial|example code|python|javascript|"
    r"how (?:can|do|is|to)|what (?:does|is|are) (?:the )?ndvi (?:measure|mean|formula|used)|"
    r"what does ndvi stand for|what is (?:the )?ndvi(?=[?.! ]*$)|why|do not|don't|don’t|never|cancel|"
    r"no map|without (?:a |the )?map|manually)\b", re.I)
_YEAR = re.compile(r"(?<!\d)(?:19|20|21)\d{2}(?!\d)")


def route(text: str) -> dict | None:
    if not _METRIC.search(text) or _EXPLAIN.search(text):
        return None
    years = [int(y) for y in _YEAR.findall(text)]
    # Don't silently turn a list, a single date, or an endpoint-only comparison
    # into a different request. The user can supply an annual range in the form.
    annual = len(years) == 2 and not re.search(r"\b(?:vs|versus|endpoints?|only)\b", text, re.I)
    return {"start": years[0] if annual else None, "end": years[1] if annual else None}


REPLY = ("**Sentinel-2 · Annual NDVI**\n\n"
         "This comparison measures greenness within a confirmed rectangle. "
         "It cannot establish vegetation loss or its cause.")

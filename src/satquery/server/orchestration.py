"""Route explicit NDVI requests. A route can only open a review."""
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
    if _EXPLAIN.search(text):
        return None
    years = [int(y) for y in _YEAR.findall(text)]
    if not _METRIC.search(text):
        if not re.search(r"\b(?:buildings?|infrastructure|urban growth|built.up)\b", text, re.I):
            return None
        if not years and not re.search(r"\b(?:changes?|growth|history|count|how many|open buildings)\b", text, re.I):
            return None
        return dict(mode="buildings", start=years[0] if len(years)==2 else None,
                    end=years[1] if len(years)==2 else None)
    # Don't silently turn a list, a single date, or an endpoint-only comparison
    # into a different request. The user can supply an annual range in the form.
    annual = len(years) == 2 and not re.search(r"\b(?:vs|versus|endpoints?|only)\b", text, re.I)
    result = {"start": years[0] if annual else None, "end": years[1] if annual else None}
    if re.search(r"\b(?:monthly|detailed|all (?:images|scenes|observations))\b", text, re.I):
        result["mode"] = "detailed"
    return result


REPLY = ("**Sentinel-2 · NDVI**\n\n"
         "This comparison measures greenness within a confirmed rectangle. "
         "It cannot establish vegetation loss or its cause.")


def reply(intent):
    if intent.get("mode") == "buildings":
        return ("**Building history · Experimental**\n\nReview the selected rectangle and years. "
                "A suitable local RGB pair enables a Change-Agent cross-check. Otherwise Google "
                "Open Buildings Temporal offers annual estimates for 2016–2023. "
                "Roads and individual construction events are outside this analysis.")
    return REPLY

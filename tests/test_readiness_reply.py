"""Unit and endpoint tests for readiness scoring, question ranking, and client reply loop."""

from __future__ import annotations

from backend.app import create_app
from backend.config import AppConfig
from backend.fallback_engine import run_fallback_analysis
from backend.gemini_service import GeminiServiceError
from backend.schemas import (
    ClientQuestion,
    ConfirmedRequirement,
    MissingInformation,
    PendingDecision,
    UnclearStatement,
)
from backend.validator import compute_readiness_score, verify_reply_proposals


def _cfg() -> AppConfig:
    return AppConfig(
        gemini_api_key="test-key-readiness",
        gemini_model="gemini-3.5-flash-lite",
        thinking_level="low",
        flask_env="test",
        port=5000,
        enable_web_research=False,
    )


def test_readiness_score_weights_bands_and_determinism() -> None:
    # Empty input
    empty_score = compute_readiness_score([], [], [], [], [])
    assert empty_score.score == 0
    assert empty_score.band == "Not ready"
    assert empty_score.label == "0 of 0 details confirmed"

    confirmed = [
        ConfirmedRequirement(
            id="req-1",
            requirement="Build a web store",
            evidence_quote="web store",
            explanation="Stated",
            evidence_verified=True,
        ),
        ConfirmedRequirement(
            id="req-2",
            requirement="Add search bar",
            evidence_quote="search bar",
            explanation="Stated",
            evidence_verified=True,
        ),
    ]
    unclear = [
        UnclearStatement(
            id="unc-1",
            phrase="fast",
            why_ambiguous="Ambiguous speed",
            clarification_required="Define latency target",
            evidence_verified=True,
        )
    ]
    missing = [
        MissingInformation(
            id="mis-1",
            topic="Launch deadline",
            why_needed="Missing delivery date",
            impact="Critical",
        ),
        MissingInformation(
            id="mis-2",
            topic="Analytics tool",
            why_needed="Optional tracking",
            impact="Optional",
        ),
    ]
    pending = [
        PendingDecision(
            id="dec-1",
            decision="Choose hosting",
            options_or_context="Cloud vs VPS",
            owner="Client",
        )
    ]
    questions = [
        ClientQuestion(
            id="q-1",
            question="When do you want launch deadline confirmed?",
            priority="Critical",
            addresses="Launch deadline",
            linked_item_id="mis-1",
        ),
        ClientQuestion(
            id="q-2",
            question="What response time defines fast?",
            priority="Important",
            addresses="fast",
            linked_item_id="unc-1",
        ),
        ClientQuestion(
            id="q-3",
            question="Which hosting provider do you prefer?",
            priority="Optional",
            addresses="Choose hosting",
            linked_item_id="dec-1",
        ),
    ]

    # Weights: req-1=2 (no question), req-2=2 (no question) => confirmed_weight=4
    # unc-1=2 (Important), mis-1=3 (Critical), mis-2=1 (Optional, fallback impact), dec-1=1 (Optional)
    # open_weight = 2+3+1+1 = 7; total_weight = 11 => round(4/11 * 100) = 36 -> "Not ready"
    s1 = compute_readiness_score(confirmed, unclear, missing, pending, questions)
    s2 = compute_readiness_score(confirmed, unclear, missing, pending, questions)
    assert s1 == s2
    assert s1.confirmed_count == 2
    assert s1.total_count == 6
    assert s1.confirmed_weight == 4
    assert s1.total_weight == 11
    assert s1.score == 36
    assert s1.band == "Not ready"
    assert s1.label == "2 of 6 details confirmed"

    # When 4 of 5 weight units confirmed -> Ready to plan band (>=75)
    high = compute_readiness_score(confirmed, [], [missing[1]], [], questions)
    assert high.score == 80
    assert high.band == "Ready to plan"


def test_verify_reply_proposals_quote_checks_and_vague_guard() -> None:
    confirmed = [
        ConfirmedRequirement(
            id="req-1",
            requirement="Build a website",
            evidence_quote="website",
            explanation="Stated",
            evidence_verified=True,
        )
    ]
    unclear = [
        UnclearStatement(
            id="unc-1",
            phrase="modern",
            why_ambiguous="Style undefined",
            clarification_required="Provide style direction",
            evidence_verified=True,
        )
    ]
    missing = [
        MissingInformation(
            id="mis-1",
            topic="Launch timeline",
            why_needed="Target schedule needed",
            impact="Critical",
        ),
        MissingInformation(
            id="mis-2",
            topic="Payment integration",
            why_needed="Gateway needed",
            impact="Important",
        ),
    ]
    client_reply = "Launch within 6 weeks on August 15. Keep it nice and attractive."

    raw = [
        ("mis-1", "confirmed", "within 6 weeks on August 15", "Concrete target timeline provided."),
        ("mis-2", "confirmed", "Use Stripe and Apple Pay", "Fabricated quote not in reply."),
        ("unc-1", "confirmed", "Keep it nice and attractive", "Vague styling answer."),
    ]

    verified, before_s, after_s = verify_reply_proposals(
        raw, client_reply, confirmed, unclear, missing, [], []
    )
    by_id = {p.item_id: p for p in verified}

    # Verified concrete answer upgrades to Confirmed
    assert by_id["mis-1"].quote_verified is True
    assert by_id["mis-1"].new_status == "confirmed"
    assert by_id["mis-1"].can_accept is True
    assert by_id["mis-1"].start_offset is not None and by_id["mis-1"].end_offset is not None

    # Fabricated quote NOT in reply is rejected (no upgrade)
    assert by_id["mis-2"].quote_verified is False
    assert by_id["mis-2"].new_status == "missing"
    assert by_id["mis-2"].can_accept is False

    # Vague answer stays Unclear (not upgraded to Confirmed)
    assert by_id["unc-1"].quote_verified is True
    assert by_id["unc-1"].new_status == "unclear"

    assert after_s.score > before_s.score


def test_gemini_call_counter_and_apply_reply_endpoint() -> None:
    calls = {"analyze": 0, "reply": 0}

    class _CountingService:
        def analyze_request(self, client_request: str, *, use_web_research: bool = True):
            calls["analyze"] += 1
            res = run_fallback_analysis(client_request)
            res.metadata.engine = "gemini"
            res.metadata.model = "gemini-3.5-flash-lite"
            return res

        def evaluate_client_reply(self, req):
            calls["reply"] += 1
            first_missing_id = str(req.missing_information[0]["id"])
            return [
                (
                    first_missing_id,
                    "confirmed",
                    "Use UPI payments and ship by May 20",
                    "Explicit payment method and target date given.",
                )
            ]

    app = create_app(config=_cfg(), analyzer_service=_CountingService())
    client = app.test_client()

    # Analyzing once makes exactly 1 Gemini call
    r_analyze = client.post("/api/analyze", json={"client_request": "Create an e-commerce website."})
    assert r_analyze.status_code == 200
    assert calls["analyze"] == 1
    data = r_analyze.get_json()
    assert data["readiness"]["label"].endswith("details confirmed")

    # Applying reply makes exactly 1 Gemini call
    r_reply = client.post(
        "/api/apply-reply",
        json={
            "client_reply": "Use UPI payments and ship by May 20.",
            "original_request": data["original_request"],
            "confirmed_requirements": data["confirmed_requirements"],
            "unclear_statements": data["unclear_statements"],
            "missing_information": data["missing_information"],
            "pending_decisions": data["pending_decisions"],
            "client_questions": data["client_questions"],
        },
    )
    assert r_reply.status_code == 200
    assert calls["analyze"] == 1
    assert calls["reply"] == 1
    reply_body = r_reply.get_json()
    assert reply_body["engine"] == "gemini"
    assert reply_body["proposals"][0]["new_status"] == "confirmed"
    assert reply_body["proposals"][0]["quote_verified"] is True

    # Empty reply rejected
    r_empty = client.post("/api/apply-reply", json={"client_reply": "   "})
    assert r_empty.status_code == 400

    # Fallback mode makes 0 Gemini calls and labels fallback
    r_fb = client.post(
        "/api/apply-reply",
        json={
            "client_reply": "Deliver in 4 weeks with catalog, cart and checkout pages.",
            "original_request": data["original_request"],
            "confirmed_requirements": data["confirmed_requirements"],
            "unclear_statements": data["unclear_statements"],
            "missing_information": data["missing_information"],
            "pending_decisions": data["pending_decisions"],
            "client_questions": data["client_questions"],
            "use_fallback": True,
        },
    )
    assert r_fb.status_code == 200
    assert calls["reply"] == 1
    assert r_fb.get_json()["engine"] == "fallback"


def test_apply_reply_returns_explicit_error_when_gemini_fails() -> None:
    class _FailingReplyService:
        def evaluate_client_reply(self, req):
            raise GeminiServiceError("API_TIMEOUT", "Reply check timed out.", status_code=504, retryable=True)

    app = create_app(config=_cfg(), analyzer_service=_FailingReplyService())
    res = app.test_client().post(
        "/api/apply-reply",
        json={
            "client_reply": "Launch in 3 weeks.",
            "unclear_statements": [{"id": "unc-1", "phrase": "quickly", "why_ambiguous": "?", "clarification_required": "?"}],
        },
    )
    assert res.status_code == 504
    assert res.get_json()["fallback_available"] is True


def test_long_titles_500_char_descriptions_and_unicode_reply_offsets() -> None:
    title_80 = "A" * 82
    desc_500 = "Detailed domain context for cross-border retail workflow validation. " * 8
    orig = f"{title_80} for 日本語 customers. {desc_500[:520]}"
    confirmed = [
        ConfirmedRequirement(
            id="req-u",
            requirement=f"Support {title_80} for 日本語 customers",
            evidence_quote="日本語 customers",
            explanation=desc_500[:505],
            evidence_verified=True,
        )
    ]
    missing = [
        MissingInformation(
            id="mis-long",
            topic=title_80,
            why_needed=desc_500[:505],
            impact="Critical",
        )
    ]
    reply = "Agreed: ship 日本語 checkout and support all 82 character enterprise order identifiers by October 12."
    proposals, before_s, after_s = verify_reply_proposals(
        [("mis-long", "confirmed", "ship 日本語 checkout and support all 82 character enterprise order identifiers by October 12", desc_500[:500])],
        reply,
        confirmed,
        [],
        missing,
        [],
        [],
    )
    assert len(proposals) == 1
    p = proposals[0]
    assert p.quote_verified is True
    assert p.start_offset is not None and p.end_offset is not None
    assert reply[p.start_offset : p.end_offset] == p.reply_quote
    assert p.new_status == "confirmed"
    assert after_s.score == 100
    assert after_s.label == "2 of 2 details confirmed"
    assert before_s.confirmed_count == 1


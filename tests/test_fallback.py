"""Tests covering the 4 benchmark client request scenarios via fallback engine."""

from backend.fallback_engine import run_fallback_analysis


def test_scenario_1_vague_website():
    req = "Build a modern website quickly. It should look attractive and be easy to use."
    res = run_fallback_analysis(req)

    assert res.metadata.engine == "fallback"
    assert "website" in res.project_type.lower()
    assert any("website" in c.evidence_quote.lower() for c in res.confirmed_requirements)

    unclear_phrases = {u.phrase.lower() for u in res.unclear_statements}
    assert "modern" in unclear_phrases
    assert "quickly" in unclear_phrases
    assert "attractive" in unclear_phrases
    assert "easy to use" in unclear_phrases

    missing_topics = " ".join(m.topic.lower() for m in res.missing_information)
    assert "page" in missing_topics
    assert "deadline" in missing_topics or "timeline" in missing_topics
    assert "content" in missing_topics
    assert "Not specified" in res.project_brief.timeline


def test_scenario_2_ecommerce_clothing():
    req = (
        "Create an e-commerce website for clothing. Users should browse products, "
        "add products to their cart and purchase them. Deliver within two months."
    )
    res = run_fallback_analysis(req)

    assert "e-commerce" in res.project_type.lower()
    assert "two months" in res.project_brief.timeline.lower()
    confirmed_text = " ".join(c.requirement.lower() for c in res.confirmed_requirements)
    assert "clothing" in confirmed_text or "e-commerce" in confirmed_text
    assert "browse products" in confirmed_text

    missing_topics = " ".join(m.topic.lower() for m in res.missing_information)
    assert "payment" in missing_topics
    assert "shipping" in missing_topics or "delivery" in missing_topics
    assert "admin" in missing_topics or "inventory" in missing_topics


def test_scenario_3_student_attendance():
    req = (
        "Develop a student attendance platform. Teachers can mark attendance, "
        "students can view records and administrators can generate monthly reports."
    )
    res = run_fallback_analysis(req)

    assert "educational" in res.project_type.lower()
    confirmed_text = " ".join(c.requirement.lower() for c in res.confirmed_requirements)
    assert "mark attendance" in confirmed_text
    assert "view records" in confirmed_text
    assert "generate monthly reports" in confirmed_text
    assert len(res.pending_decisions) >= 2
    assert "Not specified" in res.project_brief.timeline


def test_scenario_4_detailed_request_no_invented_requirements():
    req = (
        "Build a patient appointment portal for DentalCare Clinic. Patients can book slots "
        "and receive email reminders via SendGrid. Staff can confirm or reschedule bookings. "
        "Launch by November 15, 2026 using Stripe for booking deposits."
    )
    res = run_fallback_analysis(req)

    # Every confirmed item must have an exact quote in original_request
    for item in res.confirmed_requirements:
        assert item.evidence_quote.lower() in req.lower()

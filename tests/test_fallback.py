"""Tests covering the 5 benchmark requests and industry-neutral fallback behavior."""

from backend.fallback_engine import run_fallback_analysis


def test_benchmark_1_generic_ecommerce_no_clothing_assumption():
    req = "Create an e-commerce website."
    res = run_fallback_analysis(req)

    assert res.metadata.engine == "fallback"
    assert "e-commerce" in res.project_type.lower()
    assert any("e-commerce website" in c.evidence_quote.lower() for c in res.confirmed_requirements)

    # Critical check: NEVER invent "clothing" or unmentioned vertical for generic e-commerce!
    full_dump = res.model_dump_json().lower()
    assert "clothing" not in full_dump
    assert "apparel" not in full_dump


def test_benchmark_2_online_clothing_store_login_upi():
    req = "Create an online clothing store with customer login and UPI payments."
    res = run_fallback_analysis(req)

    confirmed_text = " ".join(c.requirement.lower() for c in res.confirmed_requirements)
    assert "clothing" in confirmed_text or "store" in confirmed_text
    assert "customer login" in confirmed_text
    assert "upi" in confirmed_text
    for item in res.confirmed_requirements:
        assert item.evidence_quote.lower() in req.lower()


def test_benchmark_3_hospital_management_system():
    req = "Build a hospital management system with doctor and patient dashboards."
    res = run_fallback_analysis(req)

    assert "healthcare" in res.project_type.lower()
    confirmed_text = " ".join(c.requirement.lower() for c in res.confirmed_requirements)
    assert "hospital management system" in confirmed_text
    assert "doctor" in confirmed_text
    assert "patient" in confirmed_text

    missing_topics = " ".join(m.topic.lower() for m in res.missing_information)
    assert "privacy" in missing_topics or "compliance" in missing_topics
    assert "module" in missing_topics or "clinical" in missing_topics


def test_benchmark_4_student_attendance_python_sqlite():
    req = "Develop a student attendance management application using Python and SQLite."
    res = run_fallback_analysis(req)

    assert "educational" in res.project_type.lower()
    confirmed_text = " ".join(c.requirement.lower() for c in res.confirmed_requirements)
    assert "student attendance" in confirmed_text
    assert "python" in confirmed_text
    assert "sqlite" in confirmed_text
    assert "python" in res.project_brief.technical_requirements.lower()
    assert "sqlite" in res.project_brief.technical_requirements.lower()


def test_benchmark_5_create_website():
    req = "Create a website."
    res = run_fallback_analysis(req)

    assert len(res.confirmed_requirements) == 1
    assert res.confirmed_requirements[0].evidence_quote.lower() == "website"
    assert "Not specified" in res.project_brief.timeline
    assert "Not specified" in res.project_brief.required_pages_or_modules
    assert "Not specified" in res.project_brief.technical_requirements

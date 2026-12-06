# BriefReady

**Make the unknown visible before work begins.**

BriefReady is an AI-powered project brief review platform that transforms vague or incomplete client requests into structured, evidence-backed project briefs. It helps teams identify confirmed requirements, unclear statements, missing information and decisions that need client approval before development begins.

## Key Features

- **AI Request Analysis:** Analyze client requirements using a four-lens approach.
- **Evidence Verification:** Link confirmed requirements to exact quotations from the original request.
- **Readiness Scoring:** Calculate project readiness and identify information gaps.
- **Smart Clarification:** Generate prioritized questions for clients.
- **Client Reply Processing:** Review responses and verify answers before updating requirements.
- **Editable Project Brief:** Generate and edit a structured 13-section project brief.
- **Deliverables Checklist:** Track project deliverables and completion progress.
- **Interactive Workflow Builder:** Create, edit and validate project workflows.
- **Workflow Export:** Export workflows as PNG, SVG, PDF and JSON.
- **Project Documentation:** Generate project specifications in PDF and Word formats.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4 |
| Backend | Python 3, Flask 3, Pydantic v2 |
| AI | Google Gemini API (`gemini-3.5-flash-lite`) |
| Workflow | React Flow (`@xyflow/react`) |
| Deployment | Render, Gunicorn |

## How It Works

1. Submit a client project request.
2. Analyze confirmed, unclear and missing requirements.
3. Review evidence and project readiness.
4. Generate prioritized clarification questions.
5. Process client replies and verify answers.
6. Generate an editable project brief and deliverables checklist.
7. Build and export an interactive project workflow.

## Run Locally

**Backend**

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python -m backend.app
```

**Frontend**

```bash
cd frontend
npm install
npm run dev
```

Create a `.env` file using `.env.example` and configure your Gemini API key.

## Privacy and Reliability

- Client requests are processed in memory and are not stored in a server-side database.
- Gemini requests use `store=False`.
- Confirmed requirements are checked against the original client request.
- Rule-based fallback analysis is available when AI processing is unavailable.
- Generated content remains subject to human review.

## Project

**Hackathon:** CodeCrafters India 2026 – Round 2

**Project:** BriefReady

**Core Principle:** Never turn assumptions into confirmed requirements.

---

*Built to help teams understand what is known, what is missing and what needs approval before development begins.*
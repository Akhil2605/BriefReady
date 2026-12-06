# BriefReady – Setup & Deployment Guide

## 1. Project Overview

BriefReady is built using React and Flask.

- **Frontend:** React, TypeScript, Vite and Tailwind CSS.
- **Backend:** Python, Flask and Pydantic.
- **AI:** Google Gemini API.
- **Deployment:** Render.

The frontend handles the user interface, while the backend processes requests and communicates with Gemini.

## 2. Run the Project Locally

**Step 1 – Start the Backend**

Open a terminal in the project folder:

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python -m backend.app
```

Backend runs at `http://127.0.0.1:5000`.

**Step 2 – Start the Frontend**

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Frontend runs at `http://127.0.0.1:5173`.

## 3. Configure the Gemini API

1. Copy `.env.example` and rename the copy to `.env`.
2. Add your Google Gemini API key:

```env
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_THINKING_LEVEL=low
FLASK_ENV=development
PORT=5000
ENABLE_WEB_RESEARCH=true
```

Keep your `.env` file private. Never upload it to GitHub.

## 4. Deploy on Render

1. Push your project to a GitHub repository.
2. Open [Render](https://render.com).
3. Select **New → Blueprint** or **New → Web Service**.
4. Connect your GitHub repository.
5. Add your Gemini API key under Environment Variables.
6. Deploy the application.
7. Open your deployed website and check that it works.

The project includes `render.yaml` with the required deployment settings.

## 5. Important Security Features

- API keys are stored only on the backend.
- Client requests are not saved in a server database.
- Gemini requests use `store=False`.
- Workflow edits are saved in the user's browser.
- `.env` must never be committed to GitHub.

## 6. Testing

Run backend tests:

```bash
.venv\Scripts\python.exe -m pytest -v tests/
```

Build the frontend:

```bash
cd frontend
npm run build
```

Check the deployed application, API health endpoint and mobile layout after deployment.

---

**Project:** BriefReady  
**Hackathon:** CodeCrafters India 2026 – Round 2

**Core Principle:** Never turn assumptions into confirmed requirements.
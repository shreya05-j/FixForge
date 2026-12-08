"""
chat.py — FixForge AI Assistant Route.
Explains the previous problem in the codebase, the root cause, and how FixForge repaired it.
Supports both live sessions from DB and demo/offline scenarios.
"""

import uuid
import logging
from typing import List, Dict, Any, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload
from openai import AsyncOpenAI

from core.config import settings
from db.session import get_db
from db.models import ReviewSession

logger = logging.getLogger(__name__)
router = APIRouter()


class ChatMessage(BaseModel):
    role: str  # "user" | "assistant" | "system"
    content: str


class ChatRequest(BaseModel):
    message: str
    session_id: Optional[str] = None
    history: Optional[List[ChatMessage]] = None
    demo_context: Optional[Dict[str, Any]] = None


class ChatResponse(BaseModel):
    reply: str
    session_id: Optional[str] = None
    source: str = "llm"  # "llm" | "semantic_engine"
    problem_summary: Optional[str] = None
    solution_summary: Optional[str] = None


def _build_semantic_fallback_response(message: str, session_data: Dict[str, Any]) -> str:
    msg_lower = message.lower()

    repo = session_data.get("repository") or session_data.get("repo") or "selected session"
    bug = session_data.get("bug") or session_data.get("root_cause")
    taxonomy = session_data.get("failure_classification") or session_data.get("taxonomy")
    severity = session_data.get("severity") or session_data.get("severity_rating")
    confidence = session_data.get("confidence_score")
    if confidence is None:
        confidence = session_data.get("confidence")
    patch_diff = session_data.get("patch_diff") or ""
    attempts = session_data.get("attempts") or []
    status = session_data.get("status")

    first_attempt_reason = ""
    first_attempt_logs = ""
    if attempts and len(attempts) > 0:
        first_attempt = attempts[0]
        first_attempt_reason = first_attempt.get("reason", "")
        test_logs = first_attempt.get("test_logs", "")
        if isinstance(test_logs, list):
            first_attempt_logs = "\n".join(test_logs)
        else:
            first_attempt_logs = str(test_logs or "")

    is_problem_query = any(k in msg_lower for k in ["problem", "bug", "issue", "why did it fail", "failing", "root cause", "error", "what was wrong", "previous"])
    is_solution_query = any(k in msg_lower for k in ["solve", "solution", "how was", "fixed", "patch", "repair", "change", "resolved", "diff"])
    is_comparison_query = any(k in msg_lower for k in ["before", "after", "compare", "comparison", "difference", "vs"])
    details = []
    if bug:
        details.append(f"- **Problem / Root Cause:** {bug}")
    if taxonomy:
        details.append(f"- **Classification:** {taxonomy}")
    if severity:
        details.append(f"- **Severity:** {severity}")
    if first_attempt_reason:
        details.append(f"- **Attempt detail:** {first_attempt_reason}")
    if first_attempt_logs:
        details.append(f"- **Test logs:**\n```\n{first_attempt_logs[:400]}\n```")

    answer_title = (
        "Before vs. After"
        if is_comparison_query or (is_problem_query and is_solution_query)
        else "Session details"
        if not is_problem_query and not is_solution_query
        else "Problem details"
        if is_problem_query
        else "Solution details"
    )
    response = [f"### {answer_title} for `{repo}`"]
    response.extend(details or ["No diagnosis details are stored for this session."])

    if is_solution_query or is_comparison_query or (is_problem_query and is_solution_query):
        response.append(
            f"- **Patch diff:**\n```diff\n{patch_diff[:1000] if patch_diff else 'No patch diff is stored for this session.'}\n```"
        )
    if status:
        response.append(f"- **Session status:** {status}")
    if isinstance(confidence, (int, float)):
        response.append(f"- **Confidence score:** {confidence * 100:.1f}%")
    if not details and not patch_diff:
        response.append("Select a session with diagnosis or patch data for a more specific explanation.")

    return "\n\n".join(response)


@router.post("", response_model=ChatResponse)
async def chat_handler(req: ChatRequest, db: AsyncSession = Depends(get_db)):
    """
    Chatbot endpoint explaining the previous problem and how it was solved.
    """
    session_data: Dict[str, Any] = {}

    if req.session_id:
        try:
            session_uuid = uuid.UUID(req.session_id)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Invalid session ID.") from exc

        stmt = select(ReviewSession).where(ReviewSession.id == session_uuid).options(
            selectinload(ReviewSession.attempts),
            selectinload(ReviewSession.diagnosis),
            selectinload(ReviewSession.metrics)
        )
        result = await db.execute(stmt)
        sess = result.scalars().first()
        if not sess:
            raise HTTPException(status_code=404, detail="Session not found.")

        sorted_attempts = sorted(sess.attempts or [], key=lambda a: a.attempt_number)
        diagnosis = sess.diagnosis
        diagnosis_details = diagnosis.diff_trees if diagnosis and isinstance(diagnosis.diff_trees, dict) else {}
        session_data = {
            "repository": sess.repo_url,
            "branch": sess.branch,
            "status": sess.status,
            "confidence_score": sess.metrics.overall_score if sess.metrics else None,
            "failure_classification": diagnosis.failure_classification if diagnosis else None,
            "severity_rating": diagnosis.severity_rating if diagnosis else None,
            "patch_diff": sorted_attempts[-1].patch_diff if sorted_attempts else "",
            "bug": diagnosis_details.get("root_cause") or (diagnosis.failure_classification if diagnosis else None),
            "attempts": [
                {
                    "attempt_number": a.attempt_number,
                    "status": a.status,
                    "patch_diff": a.patch_diff,
                    "test_logs": a.test_logs,
                }
                for a in sorted_attempts
            ]
        }

    if not session_data and req.demo_context:
        session_data = req.demo_context

    if not session_data:
        return ChatResponse(
            reply="No session context is available. Select a session or provide a demo scenario, then ask about its diagnosis or patch.",
            session_id=req.session_id,
            source="semantic_engine",
        )

    api_key = settings.OPENAI_API_KEY or settings.GROQ_API_KEY
    base_url = settings.OPENAI_BASE_URL or "https://api.ai.kodekloud.com/v1"
    model_name = getattr(settings, "FIXFORGE_MODEL", "claude-haiku-5-5")

    if api_key and len(api_key) > 5:
        try:
            client = AsyncOpenAI(api_key=api_key, base_url=base_url)

            # Extract attempt details for rich LLM context
            attempts = session_data.get("attempts") or []
            attempt_summary = []
            for att in attempts:
                att_logs = att.get("test_logs") or att.get("reason") or ""
                if isinstance(att_logs, list):
                    att_logs = "\n".join(att_logs)
                attempt_summary.append(
                    f"Attempt #{att.get('attempt_number', 0)} (Status: {att.get('status', 'unknown')}):\n"
                    f"Logs/Failure: {str(att_logs)[:400]}\n"
                    f"Diff:\n{att.get('patch_diff', '')[:400]}"
                )
            attempts_text = "\n\n".join(attempt_summary) if attempt_summary else "No previous attempts logged."

            # System prompt with rich session context
            system_prompt = (
                "You are FixForge AI Assistant, an expert code tutor and automated program repair engineer. "
                "Your objective is to clearly explain to students, teachers, and reviewers:\n"
                "1. What problem/bug was previously in the code (root cause, failure classification, why tests failed).\n"
                "2. How the problem was solved after that (the candidate patch diff, what lines changed, why the new code works).\n"
                "3. Provide Before vs After comparisons with markdown code diffs when requested.\n\n"
                "NOTE: When the user asks about 'previous code', 'the problem', or 'what was wrong', they are referring to the codebase and bug in the session context below before FixForge fixed it. Always base your explanation on this context:\n\n"
                f"CURRENT SESSION CONTEXT:\n"
                f"- Repository: {session_data.get('repository') or session_data.get('repo') or 'Unknown'}\n"
                f"- Bug / Error: {session_data.get('bug') or 'Not recorded'}\n"
                f"- Taxonomy: {session_data.get('failure_classification') or session_data.get('taxonomy') or 'Not recorded'}\n"
                f"- Severity: {session_data.get('severity_rating') or session_data.get('severity') or 'Not recorded'}\n"
                f"- Confidence Score: {session_data.get('confidence_score', session_data.get('confidence', 'Not recorded'))}\n"
                f"- Candidate Patch Diff:\n```diff\n{session_data.get('patch_diff') or '# No diff'}\n```\n"
                f"- Repair Attempts & Verification Logs:\n{attempts_text}\n"
            )

            messages = [{"role": "system", "content": system_prompt}]

            if req.history:
                for h in req.history[-6:]:
                    messages.append({"role": h.role, "content": h.content})

            messages.append({"role": "user", "content": req.message})

            resp = await client.chat.completions.create(
                model=model_name,
                messages=messages,
                max_tokens=600,
                temperature=0.2,
            )

            reply_text = (resp.choices[0].message.content or "").strip()
            if not reply_text:
                reply_text = _build_semantic_fallback_response(req.message, session_data)

            return ChatResponse(
                reply=reply_text,
                session_id=req.session_id,
                source="llm" if resp.choices[0].message.content else "semantic_engine",
                problem_summary=str(session_data.get("bug") or ""),
                solution_summary="Patch diff available" if session_data.get("patch_diff") else None
            )

        except Exception as exc:
            logger.warning("Live LLM chat call failed (%s). Falling back to semantic engine.", exc)

    # 4. Fallback to resilient semantic engine
    reply_text = _build_semantic_fallback_response(req.message, session_data)
    return ChatResponse(
        reply=reply_text,
        session_id=req.session_id,
        source="semantic_engine",
        problem_summary=str(session_data.get("bug") or ""),
        solution_summary="Patch diff available" if session_data.get("patch_diff") else None
    )

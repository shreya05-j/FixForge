import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import BackgroundTasks, HTTPException

from api.routes.sessions import ActionRequest, handle_action, run_repair_workflow
from api.routes.streams import stream_manager
from agents.fixer import _build_fixer_prompt


@pytest.mark.asyncio
async def test_retry_action_restarts_workflow_with_human_guidance():
    session_id = uuid.uuid4()
    session = SimpleNamespace(
        id=session_id,
        repo_url="https://github.com/example/project",
        branch="main",
        status="failed",
        diagnosis=SimpleNamespace(
            failure_classification="Logic Error",
            diff_trees={"root_cause": "The empty case is not handled.", "target_files": ["src/app.py"]},
        ),
    )
    result = Mock()
    result.scalars.return_value.first.return_value = session
    db = AsyncMock()
    db.execute.return_value = result
    background_tasks = BackgroundTasks()
    stream_manager.publish_event(str(session_id), "pipeline_complete", {"diff": "old diff"})

    response = await handle_action(
        str(session_id),
        ActionRequest(action="request_retry", guidance="Handle empty input without changing the signature."),
        background_tasks,
        db,
    )

    assert response["status"] == "started"
    assert session.status == "running"
    assert db.commit.await_count == 1
    assert len(background_tasks.tasks) == 1
    task = background_tasks.tasks[0]
    assert task.func is run_repair_workflow
    assert task.args[0] == session_id
    assert task.args[1]["human_guidance"] == "Handle empty input without changing the signature."
    assert "Human guidance for this retry" in task.args[1]["issue_body"]
    assert stream_manager._history[str(session_id)] == []
    assert str(session_id) not in stream_manager._completed
    stream_manager.reset_session(str(session_id))


@pytest.mark.asyncio
async def test_retry_action_rejects_sessions_that_are_already_running():
    session_id = uuid.uuid4()
    session = SimpleNamespace(
        id=session_id,
        repo_url="https://github.com/example/project",
        branch="main",
        status="running",
        diagnosis=None,
    )
    result = Mock()
    result.scalars.return_value.first.return_value = session
    db = AsyncMock()
    db.execute.return_value = result

    with pytest.raises(HTTPException) as exc_info:
        await handle_action(
            str(session_id),
            ActionRequest(action="request_retry"),
            BackgroundTasks(),
            db,
        )

    assert exc_info.value.status_code == 409
    db.commit.assert_not_awaited()


def test_fixer_prompt_includes_retry_guidance():
    prompt = _build_fixer_prompt({
        "diagnosis_summary": "An empty value is not handled.",
        "human_guidance": "Preserve the public method signature.",
    })

    assert "Preserve the public method signature." in prompt

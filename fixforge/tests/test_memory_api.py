from types import SimpleNamespace

from api.routes import memory


def test_memory_listing_does_not_invent_scores_or_metadata(monkeypatch):
    collection = SimpleNamespace(
        metadata=None,
        get=lambda **kwargs: {
            "ids": ["record-123456"],
            "documents": ["Stored fix description"],
            "metadatas": [{}],
        },
    )
    monkeypatch.setattr(memory, "chroma_manager", SimpleNamespace(history_kb=collection))

    items = memory.get_historical_fixes()

    assert items == [{
        "id": "Fix #record-1",
        "repo": "Unknown",
        "file": "Unknown",
        "severity": "Unknown",
        "similarity": None,
        "distance": None,
        "distance_metric": "L2 Distance",
        "description": "Stored fix description",
        "diff": "",
    }]


def test_memory_search_uses_distance_from_configured_metric(monkeypatch):
    collection = SimpleNamespace(metadata={"hnsw:space": "cosine"})
    manager = SimpleNamespace(
        history_kb=collection,
        query_history=lambda query, n_results: [{
            "id": "record-123456",
            "document": "Stored fix description",
            "metadata": {"repo": "example/project"},
            "distance": 0.2,
        }],
    )
    monkeypatch.setattr(memory, "chroma_manager", manager)

    items = memory.get_historical_fixes("empty input")

    assert items[0]["id"] == "Fix #record-1"
    assert items[0]["similarity"] == 0.8
    assert items[0]["distance"] == 0.2
    assert items[0]["distance_metric"] == "Cosine Distance"
    assert items[0]["repo"] == "example/project"

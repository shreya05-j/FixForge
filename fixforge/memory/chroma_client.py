import chromadb
from core.config import settings
from typing import List, Dict, Any

class ChromaManager:
    def __init__(self):
        self.client = chromadb.PersistentClient(path=settings.CHROMA_PERSIST_DIR)
        self.code_chunks = self.client.get_or_create_collection(name="repo_code_chunks")
        self.history_kb = self.client.get_or_create_collection(name="historical_fix_kb")
        
    def add_historical_fix(self, fix_id: str, description: str, metadata: Dict[str, Any]):
        self.history_kb.add(
            documents=[description],
            metadatas=[metadata],
            ids=[fix_id]
        )
        
    def query_history(self, query_text: str, n_results: int = 3) -> List[Dict[str, Any]]:
        count = self.history_kb.count()
        if count == 0:
            return []
        results = self.history_kb.query(
            query_texts=[query_text],
            n_results=min(n_results, count)
        )
        docs_list = results.get("documents")
        if not docs_list or not docs_list[0]:
            return []

        docs = docs_list[0]
        distances_list = results.get("distances") or []
        distances = distances_list[0] if distances_list and distances_list[0] else []
        metadatas_list = results.get("metadatas") or []
        metadatas = metadatas_list[0] if metadatas_list and metadatas_list[0] else []
        ids_list = results.get("ids") or []
        ids = ids_list[0] if ids_list and ids_list[0] else []

        return [
            {
                "id": ids[i] if i < len(ids) else None,
                "document": doc,
                "metadata": metadatas[i] if i < len(metadatas) else {},
                "distance": distances[i] if i < len(distances) else None,
            }
            for i, doc in enumerate(docs)
        ]

chroma_manager = ChromaManager()

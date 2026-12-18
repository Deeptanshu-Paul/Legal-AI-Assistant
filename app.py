"""Flask web app for the local Nyaya AI legal-information demo.

This entrypoint intentionally supports a lightweight keyword-retrieval mode so
the UI remains usable without ChromaDB, sentence-transformers, or a model server.
It is informational only and is not a substitute for advice from an advocate.
"""

from __future__ import annotations

import csv
import json
import logging
import math
import os
import re
from collections import Counter
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory


BASE_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = BASE_DIR / "frontend"
SECTION_DIR = BASE_DIR / "data" / "cleaned_sections"
DATASET_FILE = BASE_DIR / "data" / "dataset" / "sample_dataset.csv"

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
log = logging.getLogger("nyaya_ai")

app = Flask(
    __name__,
    static_folder=str(FRONTEND_DIR / "static"),
    static_url_path="/static",
)

STOP_WORDS = {
    "a", "about", "after", "again", "all", "also", "am", "an", "and", "any",
    "are", "as", "at", "be", "because", "been", "before", "being", "but", "by",
    "can", "could", "did", "do", "does", "for", "from", "get", "had", "has", "have",
    "he", "her", "here", "him", "his", "how", "i", "if", "in", "into", "is", "it",
    "its", "me", "my", "no", "not", "of", "on", "or", "our", "out", "over", "said",
    "she", "so", "some", "that", "the", "their", "them", "then", "there", "they",
    "this", "to", "up", "us", "was", "we", "were", "what", "when", "where", "which",
    "who", "will", "with", "would", "you", "your",
}


def tokenize(text: str) -> list[str]:
    return [word for word in re.findall(r"[a-z0-9]+", text.lower()) if len(word) > 1 and word not in STOP_WORDS]


def load_dataset() -> list[dict[str, str]]:
    if not DATASET_FILE.is_file():
        return []
    try:
        with DATASET_FILE.open("r", encoding="utf-8-sig", newline="") as handle:
            return [
                {key: (value or "").strip() for key, value in row.items() if key}
                for row in csv.DictReader(handle)
            ]
    except (OSError, csv.Error) as exc:
        log.warning("Could not load sample dataset: %s", exc)
        return []


def load_sections() -> list[dict[str, str]]:
    sections: list[dict[str, str]] = []
    if not SECTION_DIR.is_dir():
        return sections

    for path in sorted(SECTION_DIR.glob("*.json")):
        try:
            with path.open("r", encoding="utf-8") as handle:
                payload = json.load(handle)
            entries = payload if isinstance(payload, list) else payload.get("sections", [])
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                text = entry.get("section_text") or entry.get("text") or entry.get("content") or ""
                if text:
                    sections.append({
                        "law_name": str(entry.get("law_name") or entry.get("law") or path.stem),
                        "section_id": str(entry.get("section_id") or entry.get("section") or "Section"),
                        "text": str(text),
                    })
        except (OSError, json.JSONDecodeError, AttributeError) as exc:
            log.warning("Skipping unreadable section file %s: %s", path.name, exc)
    return sections


DATASET = load_dataset()
SECTIONS = load_sections()


def rank_documents(query: str, documents: list[dict], text_getter, limit: int) -> list[tuple[float, dict]]:
    query_tokens = tokenize(query)
    if not query_tokens:
        return []

    tokenized_docs = [(doc, Counter(tokenize(text_getter(doc)))) for doc in documents]
    doc_frequency = Counter(
        token for _, tokens in tokenized_docs for token in tokens.keys()
    )
    total_docs = max(len(tokenized_docs), 1)
    query_weights = {
        token: math.log(1 + total_docs / (1 + doc_frequency.get(token, 0)))
        for token in set(query_tokens)
    }
    query_norm = math.sqrt(sum(weight * weight for weight in query_weights.values())) or 1.0
    ranked = []

    for doc, tokens in tokenized_docs:
        if not tokens:
            continue
        matched = set(query_weights).intersection(tokens)
        if not matched:
            continue
        dot = sum(query_weights[token] * (1 + math.log(tokens[token])) for token in matched)
        doc_norm = math.sqrt(sum((1 + math.log(count)) ** 2 for count in tokens.values())) or 1.0
        score = dot / (query_norm * doc_norm)
        ranked.append((min(score, 1.0), doc))

    return sorted(ranked, key=lambda item: item[0], reverse=True)[:limit]


def find_best_answer(problem: str, retrieved: list[dict]) -> dict[str, str]:
    ranked = rank_documents(problem, DATASET, lambda row: " ".join(row.values()), 1)
    if ranked:
        score, row = ranked[0]
        if score >= 0.08:
            return {
                "law": row.get("law", "Indian statutory law"),
                "section": row.get("section", "Applicable provisions"),
                "solution": row.get("solution", "Consider consulting a qualified advocate."),
                "solution_based_on_law": row.get("solution_based_on_law", ""),
                "risk_category": row.get("risk_category", "General"),
                "applicable_conditions": row.get("applicable_conditions", ""),
                "expected_answer": row.get("expected_answer", ""),
                "source": "local sample dataset keyword match",
            }

    if retrieved:
        first = retrieved[0]
        return {
            "law": first["law_name"],
            "section": first["section_id"],
            "solution": "These retrieved provisions may be relevant. Preserve documents and communications, and consult a qualified Indian advocate about your facts and deadlines.",
            "solution_based_on_law": first["text"],
            "risk_category": "General",
            "applicable_conditions": "Applicability depends on your location, facts, dates, and supporting evidence.",
            "expected_answer": "The local legal-text search found potentially relevant statutory material, but no closely matched example in the included dataset. Treat this as a starting point, not a legal conclusion.",
            "source": "local statutory text keyword search",
        }

    return {
        "law": "No close match in local legal data",
        "section": "Not identified",
        "solution": "Keep relevant records and consult a qualified Indian advocate for advice specific to your situation.",
        "solution_based_on_law": "The local dataset did not return a sufficiently relevant match.",
        "risk_category": "General",
        "applicable_conditions": "The applicable law depends on your location, facts, and dates.",
        "expected_answer": "I could not identify a close match in the legal materials currently installed with this demo. Please seek advice from a qualified advocate.",
        "source": "no confident local match",
    }


@app.get("/")
def index():
    return send_from_directory(str(FRONTEND_DIR), "index.html")


@app.get("/results")
def results():
    return send_from_directory(str(FRONTEND_DIR), "results.html")


@app.get("/api/status")
def status():
    return jsonify({
        "status": "ok" if DATASET or SECTIONS else "degraded",
        "sections_indexed": len(SECTIONS),
        "dataset_examples": len(DATASET),
        "model_mode": "Local keyword retrieval (no neural model required)",
        "ready": bool(DATASET or SECTIONS),
    })


@app.post("/api/query")
def query():
    payload = request.get_json(silent=True) or {}
    problem = str(payload.get("problem") or "").strip()
    if len(problem) < 5:
        return jsonify({"error": "Please provide a legal question with at least 5 characters."}), 400
    problem = problem[:3000]

    ranked_sections = rank_documents(
        problem,
        SECTIONS,
        lambda section: f"{section['law_name']} {section['section_id']} {section['text']}",
        4,
    )
    retrieved = [
        {**section, "similarity": round(score, 4)}
        for score, section in ranked_sections
    ]
    answer = find_best_answer(problem, retrieved)
    return jsonify({
        **answer,
        "retrieved_sections": retrieved,
        "rag_source": retrieved[0]["law_name"] if retrieved else answer["law"],
        "rag_similarity": f"{retrieved[0]['similarity']:.1%}" if retrieved else "N/A",
        "answer_source": answer["source"],
    })


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    log.info("Starting Nyaya AI on http://127.0.0.1:%s", port)
    app.run(host="127.0.0.1", port=port, debug=False)
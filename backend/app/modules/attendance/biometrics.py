import math
from typing import Sequence


def euclidean_distance(v1: Sequence[float], v2: Sequence[float]) -> float:
    if len(v1) != len(v2) or len(v1) == 0:
        raise ValueError("Embedding vectors must be non-empty and equal length")
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(v1, v2)))


def cosine_similarity(v1: Sequence[float], v2: Sequence[float]) -> float:
    if len(v1) != len(v2) or len(v1) == 0:
        raise ValueError("Embedding vectors must be non-empty and equal length")
    dot = sum(a * b for a, b in zip(v1, v2))
    norm1 = math.sqrt(sum(a * a for a in v1))
    norm2 = math.sqrt(sum(b * b for b in v2))
    if norm1 == 0.0 or norm2 == 0.0:
        return 0.0
    return dot / (norm1 * norm2)


def find_best_face_match(
    probe: Sequence[float],
    candidates: list[tuple[str, Sequence[float]]],
    threshold: float = 0.50,
) -> tuple[str | None, float, float]:
    """Returns (matched_employee_code | None, best_distance, best_similarity)."""
    best_code: str | None = None
    best_dist = float("inf")
    best_sim = -1.0

    for emp_code, emb in candidates:
        if len(emb) != len(probe):
            continue
        dist = euclidean_distance(probe, emb)
        if dist < best_dist:
            best_dist = dist
            best_sim = cosine_similarity(probe, emb)
            best_code = emp_code

    if best_code is not None and best_dist <= threshold:
        return best_code, round(best_dist, 4), round(best_sim, 4)
    return None, round(best_dist, 4) if best_dist != float("inf") else 999.0, round(best_sim, 4)

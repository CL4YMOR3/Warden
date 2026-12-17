#!/usr/bin/env bash
set -euo pipefail

DEST="frontend/public/models"
BASE_URL="https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model"
mkdir -p "$DEST"

FILES=(
  "tiny_face_detector_model-weights_manifest.json"
  "tiny_face_detector_model.bin"
  "face_landmark_68_tiny_model-weights_manifest.json"
  "face_landmark_68_tiny_model.bin"
  "face_recognition_model-weights_manifest.json"
  "face_recognition_model.bin"
)

for f in "${FILES[@]}"; do
  echo "Downloading $f..."
  curl -fsSL "$BASE_URL/$f" -o "$DEST/$f"
done

echo "Done! Lightweight face-api models saved to $DEST"

import * as faceapi from "@vladmandic/face-api";

let modelsLoaded = false;

export async function loadFaceModels(modelPath = "/models"): Promise<void> {
  if (modelsLoaded) return;
  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(modelPath),
    faceapi.nets.faceLandmark68TinyNet.loadFromUri(modelPath),
    faceapi.nets.faceRecognitionNet.loadFromUri(modelPath),
  ]);
  modelsLoaded = true;
}

function eyeAspectRatio(eye: faceapi.Point[]): number {
  const dist = (a: faceapi.Point, b: faceapi.Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const v1 = dist(eye[1], eye[5]);
  const v2 = dist(eye[2], eye[4]);
  const h = dist(eye[0], eye[3]) || 1;
  return (v1 + v2) / (2 * h);
}

/**
 * Captures a real 128-D face descriptor via @vladmandic/face-api and computes
 * Eye Aspect Ratio (EAR) for blink-based liveness verification.
 */
export async function captureFaceWithLiveness(
  video: HTMLVideoElement
): Promise<{ embedding: number[]; ear: number; livenessDetected: boolean }> {
  await loadFaceModels();
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 });

  // Sample 6 rapid frames (~900ms) to detect natural eye-blink or micro-EAR change
  let minEar = 1;
  let maxEar = 0;
  let lastDescriptor: Float32Array | null = null;

  for (let i = 0; i < 6; i++) {
    const det = await faceapi
      .detectSingleFace(video, options)
      .withFaceLandmarks(true)
      .withFaceDescriptor();
    if (det) {
      const leftEar = eyeAspectRatio(det.landmarks.getLeftEye());
      const rightEar = eyeAspectRatio(det.landmarks.getRightEye());
      const ear = (leftEar + rightEar) / 2;
      minEar = Math.min(minEar, ear);
      maxEar = Math.max(maxEar, ear);
      lastDescriptor = det.descriptor;
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  if (!lastDescriptor) {
    throw new Error("No face detected in camera frame");
  }
  const livenessDetected = maxEar - minEar >= 0.04 || minEar < 0.23;
  return {
    embedding: Array.from(lastDescriptor).map((v) => Number(v.toFixed(6))),
    ear: Number(minEar.toFixed(4)),
    livenessDetected,
  };
}

export function getCurrentCoords(): Promise<{ latitude: number; longitude: number } | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 4000 }
    );
  });
}

export function b64UrlEncode(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64UrlDecode(str: string): Uint8Array {
  const pad = "=".repeat((4 - (str.length % 4)) % 4);
  const base64 = (str + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(base64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

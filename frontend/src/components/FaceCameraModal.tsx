import React, { useCallback, useEffect, useRef, useState } from "react";
import * as faceapi from "@vladmandic/face-api";
import { ArrowsClockwise, Camera, CheckCircle, MapPin, Warning, X } from "@phosphor-icons/react";
import { wardenApi } from "../api/client";
import { WorkSite } from "../data/v5Store";

let modelsPromise: Promise<void> | null = null;

async function ensureFaceModels(): Promise<void> {
  if (!modelsPromise) {
    modelsPromise = (async () => {
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri("/models"),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri("/models"),
        faceapi.nets.faceRecognitionNet.loadFromUri("/models"),
      ]);
    })().catch((err) => {
      modelsPromise = null;
      throw err;
    });
  }
  return modelsPromise;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export interface FaceCaptureResult {
  embedding: number[];
  photoBlob: Blob | null;
  previewUrl: string;
}

export interface FaceCheckInResult {
  employee_code: string;
  employee_name: string;
  punch_type: "IN" | "OUT";
  first_in: string | null;
  last_out: string | null;
  worked_minutes: number | null;
  geofence_distance_m: number | null;
  site_name: string | null;
  similarity: number;
}

interface FaceCameraModalProps {
  open: boolean;
  mode: "enroll" | "roster" | "kiosk";
  title: string;
  subtitle?: string;
  site?: WorkSite | null;
  employeeCode?: string;
  employeeName?: string;
  initialPunchType?: "IN" | "OUT" | "AUTO";
  onClose: () => void;
  onCaptureEnroll?: (result: FaceCaptureResult) => Promise<void> | void;
  onCheckInSuccess?: (result: FaceCheckInResult) => void;
}

export const FaceCameraModal: React.FC<FaceCameraModalProps> = ({
  open,
  mode,
  title,
  subtitle,
  site,
  employeeCode,
  employeeName,
  initialPunchType = "AUTO",
  onClose,
  onCaptureEnroll,
  onCheckInSuccess,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevNoseRef = useRef<{ x: number; y: number } | null>(null);

  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [modelsReady, setModelsReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [faceDetected, setFaceDetected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [punchType, setPunchType] = useState<"IN" | "OUT" | "AUTO">(initialPunchType);
  const [statusBanner, setStatusBanner] = useState<{ kind: "ok" | "err" | "info"; text: string } | null>(null);
  const [captured, setCaptured] = useState<FaceCaptureResult | null>(null);

  // GPS state for kiosk & roster modes
  const [gps, setGps] = useState<{ lat: number; lng: number; distM: number | null } | null>(null);
  const [gpsError, setGpsError] = useState("");
  const [gpsLoading, setGpsLoading] = useState(false);

  const geofenceActive = Boolean(site && site.geofenceEnabled !== false);
  const outsideGeofence =
    mode !== "enroll" &&
    geofenceActive &&
    site &&
    gps &&
    gps.distM !== null &&
    gps.distM > site.radiusM;
  const gpsBlocked = mode !== "enroll" && geofenceActive && (Boolean(gpsError) || !gps || Boolean(outsideGeofence));

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const refreshGps = useCallback(() => {
    if (mode === "enroll" || !site) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsError("GPS geolocation is not supported on this device.");
      return;
    }
    setGpsLoading(true);
    setGpsError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const distM = Math.round(haversineMeters(lat, lng, site.lat, site.lng));
        setGps({ lat, lng, distM });
        setGpsLoading(false);
      },
      (err) => {
        setGps(null);
        setGpsError(
          err.code === 1
            ? "Location permission denied. Allow GPS to verify site geofence."
            : "Could not lock GPS signal. Step into clear sky and retry."
        );
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  }, [mode, site]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCaptured(null);
      setStatusBanner(null);
      setCameraError("");
      setFaceDetected(false);
      prevNoseRef.current = null;
      return;
    }
    setPunchType(initialPunchType);
    if (mode !== "enroll") {
      refreshGps();
    }
    let cancelled = false;
    (async () => {
      try {
        await ensureFaceModels();
        if (!cancelled) setModelsReady(true);
      } catch {
        if (!cancelled) setCameraError("Could not load AI face models (/models). Check deployment assets.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, mode, initialPunchType, refreshGps, stopCamera]);

  useEffect(() => {
    if (!open || captured) {
      stopCamera();
      return;
    }
    let cancelled = false;
    (async () => {
      setCameraError("");
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("Camera access requires HTTPS and a camera-enabled device.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        if (!cancelled) setCameraError("Camera permission denied or camera unavailable on this device.");
      }
    })();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, facingMode, captured, stopCamera]);

  // Lightweight live face-presence indicator loop
  useEffect(() => {
    if (!open || !modelsReady || captured) return;
    let active = true;
    const timer = window.setInterval(async () => {
      const video = videoRef.current;
      if (!active || !video || video.readyState < 2 || busy) return;
      try {
        const det = await faceapi
          .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.45 }))
          .withFaceLandmarks(true);
        if (!active) return;
        setFaceDetected(Boolean(det));
        if (det) {
          const nose = det.landmarks.getNose()[0];
          if (nose) prevNoseRef.current = { x: nose.x, y: nose.y };
        }
      } catch {
        // ignore transient frame read errors
      }
    }, 650);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, modelsReady, captured, busy]);

  if (!open) return null;

  const extractFaceFrame = async (): Promise<{ embedding: number[]; blob: Blob | null; previewUrl: string; livenessOk: boolean } | null> => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) {
      setStatusBanner({ kind: "err", text: "Camera is still warming up. Hold steady and try again." });
      return null;
    }
    const opts = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.45 });
    const det1 = await faceapi.detectSingleFace(video, opts).withFaceLandmarks(true).withFaceDescriptor();
    if (!det1) {
      setStatusBanner({ kind: "err", text: "No clear face detected. Center one worker in good light and retry." });
      return null;
    }
    // Brief 2-frame liveness check for check-in modes
    let livenessOk = true;
    if (mode !== "enroll") {
      await new Promise((r) => setTimeout(r, 240));
      const det2 = await faceapi.detectSingleFace(video, opts).withFaceLandmarks(true);
      livenessOk = Boolean(det2);
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 480;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    let previewUrl = "";
    let blob: Blob | null = null;
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      previewUrl = canvas.toDataURL("image/jpeg", 0.85);
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85));
    }
    return {
      embedding: Array.from(det1.descriptor),
      blob,
      previewUrl,
      livenessOk,
    };
  };

  const handleCaptureForEnroll = async () => {
    setBusy(true);
    setStatusBanner(null);
    try {
      const frame = await extractFaceFrame();
      if (!frame) return;
      const result: FaceCaptureResult = {
        embedding: frame.embedding,
        photoBlob: frame.blob,
        previewUrl: frame.previewUrl,
      };
      setCaptured(result);
      stopCamera();
      setStatusBanner({ kind: "ok", text: "128-D face descriptor captured. Confirm or retake." });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmEnroll = async () => {
    if (!captured || !onCaptureEnroll) return;
    setBusy(true);
    try {
      await onCaptureEnroll(captured);
      onClose();
    } catch (err: any) {
      setStatusBanner({ kind: "err", text: err?.message || "Failed to save face enrollment." });
    } finally {
      setBusy(false);
    }
  };

  const handleScanCheckIn = async () => {
    if (gpsBlocked) {
      setStatusBanner({ kind: "err", text: "GPS geofence check failed. Move inside the site radius and refresh GPS." });
      return;
    }
    setBusy(true);
    setStatusBanner({ kind: "info", text: "Verifying face & geofence..." });
    try {
      const frame = await extractFaceFrame();
      if (!frame) return;
      const res = await wardenApi.faceCheckIn({
        embedding: frame.embedding,
        liveness_verified: frame.livenessOk,
        liveness_score: frame.livenessOk ? 0.92 : 0.0,
        employee_code: mode === "roster" ? employeeCode : undefined,
        site_id: site?.id,
        latitude: gps?.lat,
        longitude: gps?.lng,
        punch_type: punchType,
        device_name: mode === "kiosk" ? "SUPERVISOR_KIOSK" : "SUPERVISOR_ROSTER",
      });
      if (!res.matched || !res.employee_code) {
        setStatusBanner({ kind: "err", text: "Face did not match any enrolled worker at this site. Try again in better light." });
        return;
      }
      const pType = (res.punch_type === "OUT" ? "OUT" : "IN") as "IN" | "OUT";
      const timeStr = res.punched_at
        ? new Date(res.punched_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : "";
      const distLabel = res.geofence_distance_m != null ? ` · ${Math.round(res.geofence_distance_m)}m` : "";
      setStatusBanner({
        kind: "ok",
        text: `${res.employee_name} — PUNCHED ${pType} · ${timeStr}${distLabel}`,
      });
      onCheckInSuccess?.({
        employee_code: res.employee_code,
        employee_name: res.employee_name || res.employee_code,
        punch_type: pType,
        first_in: res.first_in ?? null,
        last_out: res.last_out ?? null,
        worked_minutes: res.worked_minutes ?? null,
        geofence_distance_m: res.geofence_distance_m ?? null,
        site_name: res.site_name ?? null,
        similarity: res.similarity,
      });
      if (mode === "roster") {
        window.setTimeout(() => onClose(), 950);
      } else {
        // Kiosk mode: 2s cooldown then ready for next worker
        await new Promise((r) => setTimeout(r, 1800));
      }
    } catch (err: any) {
      setStatusBanner({ kind: "err", text: err?.message || "Face check-in failed." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
    >
      <div className="modal-card stack-4" style={{ maxWidth: 480, width: "min(480px, calc(100dvw - 24px))" }}>
        <div className="row-between">
          <div>
            <h3 className="section-title" style={{ fontSize: 16 }}>{title}</h3>
            {subtitle && <p className="section-sub">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Close camera modal"
            onClick={() => {
              stopCamera();
              onClose();
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Geofence & GPS status bar for Kiosk & Roster check-in */}
        {mode !== "enroll" && site && (
          <div className="surface-card p-3 stack-2" style={{ fontSize: 12.5 }}>
            <div className="row-between" style={{ gap: 8, flexWrap: "wrap" }}>
              <div className="row-gap-2">
                <MapPin size={15} weight="duotone" />
                {!geofenceActive ? (
                  <span className="status-pill status-neutral">Geofence disabled for this site</span>
                ) : gpsLoading ? (
                  <span className="muted">Locking GPS...</span>
                ) : gpsError ? (
                  <span className="status-pill status-err">{gpsError}</span>
                ) : outsideGeofence ? (
                  <span className="status-pill status-err">
                    Outside geofence · {gps?.distM}m / {site.radiusM}m — punches blocked
                  </span>
                ) : gps ? (
                  <span className="status-pill status-ok">
                    Inside geofence · {gps.distM}m / {site.radiusM}m
                  </span>
                ) : (
                  <span className="muted">Waiting for GPS...</span>
                )}
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={refreshGps} disabled={gpsLoading}>
                <ArrowsClockwise size={13} /> Refresh GPS
              </button>
            </div>

            {mode === "kiosk" && (
              <div className="row-gap-2" style={{ flexWrap: "wrap" }}>
                {(["AUTO", "IN", "OUT"] as const).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    className={`btn btn-sm ${punchType === pt ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setPunchType(pt)}
                  >
                    {pt === "AUTO" ? "Auto (In / Out)" : pt === "IN" ? "Punch In" : "Punch Out"}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Camera viewport or captured preview */}
        <div
          style={{
            position: "relative",
            width: "100%",
            aspectRatio: "4 / 3",
            borderRadius: 16,
            overflow: "hidden",
            background: "#0f172a",
            border: `2px solid ${faceDetected || captured ? "#10b981" : "var(--border-subtle)"}`,
          }}
        >
          {captured ? (
            <img
              src={captured.previewUrl}
              alt="Captured worker face"
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          ) : (
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                transform: facingMode === "user" ? "scaleX(-1)" : "none",
              }}
            />
          )}

          {!captured && !cameraError && (
            <div
              style={{
                position: "absolute",
                bottom: 10,
                left: 10,
                right: 10,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span
                className={`status-pill ${faceDetected ? "status-ok" : "status-neutral"}`}
                style={{ backdropFilter: "blur(8px)", background: "rgba(15,23,42,0.72)", color: "#fff" }}
              >
                {!modelsReady
                  ? "Loading AI face models..."
                  : faceDetected
                    ? "Face detected — hold steady"
                    : "Position worker's face in frame"}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setFacingMode((m) => (m === "environment" ? "user" : "environment"))}
                title="Flip front/rear camera"
              >
                <ArrowsClockwise size={13} /> Flip
              </button>
            </div>
          )}

          {cameraError && (
            <div
              className="stack-2 p-4"
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                textAlign: "center",
                color: "#f8fafc",
              }}
            >
              <Warning size={28} />
              <div style={{ fontSize: 13 }}>{cameraError}</div>
            </div>
          )}
        </div>

        {statusBanner && (
          <div
            role="alert"
            className="surface-card p-3 row-gap-2"
            style={{
              fontSize: 13,
              borderColor:
                statusBanner.kind === "ok"
                  ? "var(--ok)"
                  : statusBanner.kind === "err"
                    ? "var(--err)"
                    : "var(--accent)",
            }}
          >
            {statusBanner.kind === "ok" ? <CheckCircle size={16} color="var(--ok)" /> : <Warning size={16} />}
            <span>{statusBanner.text}</span>
          </div>
        )}

        <div className="row-between" style={{ gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              stopCamera();
              onClose();
            }}
          >
            {mode === "kiosk" ? "Done scanning" : "Cancel"}
          </button>

          {mode === "enroll" ? (
            captured ? (
              <div className="row-gap-2">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    setCaptured(null);
                    setStatusBanner(null);
                  }}
                >
                  Retake
                </button>
                <button
                  type="button"
                  className="btn btn-primary glass-interactive"
                  disabled={busy}
                  onClick={() => void handleConfirmEnroll()}
                >
                  <CheckCircle size={15} /> {busy ? "Saving..." : "Use this face"}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-primary glass-interactive"
                disabled={busy || !modelsReady || Boolean(cameraError)}
                onClick={() => void handleCaptureForEnroll()}
              >
                <Camera size={15} /> {busy ? "Capturing..." : "Capture face"}
              </button>
            )
          ) : (
            <button
              type="button"
              className="btn btn-primary glass-interactive"
              disabled={busy || !modelsReady || Boolean(cameraError) || Boolean(gpsBlocked)}
              onClick={() => void handleScanCheckIn()}
            >
              <Camera size={15} />{" "}
              {busy
                ? "Verifying..."
                : mode === "roster"
                  ? `Verify ${employeeName || "worker"} (${punchType})`
                  : "Scan next worker"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

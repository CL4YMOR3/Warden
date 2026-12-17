import { apiFetch } from "../api/client";

export interface QueuedPunch {
  id: string;
  employee_code: string;
  punched_at: string;
  source_device: string;
  latitude: number | null;
  longitude: number | null;
  lastError?: string;
}

const QUEUE_KEY = "warden_offline_punch_queue";

export function readOfflineQueue(): QueuedPunch[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
  } catch {
    return [];
  }
}

export function getOfflineQueueCount(): number {
  return readOfflineQueue().length;
}

export function enqueueOfflinePunch(punch: Omit<QueuedPunch, "id">): QueuedPunch {
  const existing = readOfflineQueue();
  const entry: QueuedPunch = {
    ...punch,
    id: `${punch.employee_code}:${punch.punched_at}:${Date.now()}`,
  };
  existing.push(entry);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(existing));
  return entry;
}

export async function flushOfflinePunchQueue(): Promise<{
  accepted: number;
  skipped_duplicates: number;
  rejected_geofence: number;
  remaining: number;
}> {
  const existing = readOfflineQueue();
  if (existing.length === 0) {
    return { accepted: 0, skipped_duplicates: 0, rejected_geofence: 0, remaining: 0 };
  }

  let accepted = 0;
  let skipped_duplicates = 0;
  let rejected_geofence = 0;
  const retained: QueuedPunch[] = [];

  for (const punch of existing) {
    try {
      const res = await apiFetch<{ accepted: number; skipped_duplicates: number; rejected_geofence: number }>(
        "/attendance/mobile/sync-offline",
        { method: "POST", body: JSON.stringify({ punches: [punch] }) }
      );
      accepted += res.accepted;
      skipped_duplicates += res.skipped_duplicates;
      rejected_geofence += res.rejected_geofence;
      if (res.rejected_geofence > 0) {
        retained.push({ ...punch, lastError: "Outside site geofence" });
      }
    } catch (err) {
      retained.push({
        ...punch,
        lastError: err instanceof Error ? err.message : "Network error",
      });
    }
  }

  if (retained.length === 0) {
    localStorage.removeItem(QUEUE_KEY);
  } else {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(retained));
  }
  return { accepted, skipped_duplicates, rejected_geofence, remaining: retained.length };
}

export function registerAutoOfflineSync(
  onSynced?: (res: { accepted: number; skipped_duplicates: number; rejected_geofence: number; remaining: number }) => void
): () => void {
  const handler = () => {
    if (getOfflineQueueCount() > 0) {
      flushOfflinePunchQueue().then((res) => onSynced?.(res)).catch(() => undefined);
    }
  };
  window.addEventListener("online", handler);
  return () => window.removeEventListener("online", handler);
}

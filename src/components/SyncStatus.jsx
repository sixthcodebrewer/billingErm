import { useEffect, useState } from "react";
import { RefreshCw, Wifi, WifiOff } from "lucide-react";
import { localDb } from "../db/localDb";
import { useAuthStore } from "../stores/authStore";
import { checkBackendReachability, syncPendingSales } from "../offline/syncEngine";
import { getOutboxCounts, retryFailedSales } from "../offline/sales";

export default function SyncStatus() {
  const shopId = useAuthStore((state) => state.user?.shopId);
  const [online, setOnline] = useState(navigator.onLine);
  const [reachable, setReachable] = useState(false);
  const [counts, setCounts] = useState({ pending: 0, failed: 0 });
  const [lastSync, setLastSync] = useState(null);
  const [syncing, setSyncing] = useState(false);

  async function refreshStatus() {
    if (!shopId) return;
    setOnline(navigator.onLine);
    setReachable(await checkBackendReachability());
    setCounts(await getOutboxCounts(shopId));
    const meta = await localDb.metadata.get("lastSuccessfulSync");
    setLastSync(meta?.value ?? null);
  }

  async function syncNow() {
    if (!shopId || syncing) return;
    setSyncing(true);
    try {
      await syncPendingSales();
      await refreshStatus();
    } finally {
      setSyncing(false);
    }

    async function retryFailed() {
      if (!shopId || syncing) return;
      await retryFailedSales(shopId);
      await syncNow();
    }
  }

  useEffect(() => {
    refreshStatus();
    const onNetwork = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) syncNow();
      else refreshStatus();
    };
    window.addEventListener("online", onNetwork);
    window.addEventListener("offline", onNetwork);
    const timer = window.setInterval(() => {
      refreshStatus();
      if (navigator.onLine) syncNow();
    }, 30000);
    return () => {
      window.removeEventListener("online", onNetwork);
      window.removeEventListener("offline", onNetwork);
      window.clearInterval(timer);
    };
  }, [shopId]);

  return (
    <div className={`sync-status ${reachable ? "connected" : "disconnected"}`} title={lastSync ? `Last successful sync: ${new Date(lastSync).toLocaleString()}` : "No successful sync recorded"}>
      {reachable ? <Wifi size={15} /> : <WifiOff size={15} />}
      <span>{reachable ? "Server connected" : online ? "Server unavailable" : "Offline"}</span>
      {counts.pending > 0 && <span className="sync-count">{counts.pending} pending</span>}
      {counts.failed > 0 && (
        <span
          className="sync-failed"
          title={counts.failures.map((failure) =>
            `${failure.idempotencyKey}: ${failure.message ?? "Sync failed"} (${failure.attempts} attempts)`
          ).join("\n")}
        >
          {counts.failed} failed
        </span>
      )}
      <button onClick={syncNow} disabled={!online || syncing || !counts.pending} title="Sync pending bills">
        <RefreshCw size={14} className={syncing ? "spin" : ""} /> Sync
      </button>
      {counts.failed > 0 && <button onClick={retryFailed} disabled={!online || syncing}>Retry failed</button>}
    </div>
  );
}

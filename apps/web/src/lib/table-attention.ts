import { useEffect } from "react";

/**
 * Phone-friendly table behaviour while seated at a game: keep the screen
 * awake, flag your turn in the tab title, and buzz (where supported) when
 * the action comes to you.
 */
export function useTableAttention({
  seated,
  myTurn,
  game,
}: {
  seated: boolean;
  myTurn: boolean;
  game: string;
}) {
  useEffect(() => {
    if (!seated || !("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;
    const request = async () => {
      if (sentinel && !sentinel.released) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (disposed) {
          void next.release();
          return;
        }
        sentinel = next;
      } catch {
        // Denied (low battery, unsupported context); the game still works.
      }
    };
    // The lock drops whenever the page is hidden, so take it again on return.
    const onVisible = () => {
      if (document.visibilityState === "visible") void request();
    };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release().catch(() => {});
    };
  }, [seated]);

  useEffect(() => {
    if (!seated) return;
    document.title = myTurn ? `● Your turn · ${game}` : `${game} · Game Parlor`;
    if (myTurn && "vibrate" in navigator) navigator.vibrate(35);
    return () => {
      document.title = "Game Parlor";
    };
  }, [seated, myTurn, game]);
}

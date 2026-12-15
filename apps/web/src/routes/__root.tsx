import {
  createRootRoute,
  Link,
  Outlet,
  useRouterState,
} from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";

import { ToastProvider } from "@/components/ui/toast";

export function RootLayout() {
  const isHome = useRouterState({
    select: (state) => state.location.pathname === "/",
  });
  // A seated card game has its own table menu; the floating plaque would cover the hand.
  const atCardTable = useRouterState({
    select: (state) =>
      (state.location.pathname === "/games/euchre" ||
        state.location.pathname === "/games/spades") &&
      (state.location.search as { step?: string }).step === "game",
  });

  return (
    <div className="wood-room min-h-dvh">
      <ToastProvider>
        <main className={atCardTable ? "sm:pb-6" : isHome ? "pb-6" : "pb-24"}>
          <Outlet />
        </main>
        {isHome || atCardTable ? null : (
          <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Link
              to="/"
              className="brass pointer-events-auto inline-flex items-center gap-2.5 rounded-full px-5 py-2 text-sm font-extrabold tracking-[0.16em] uppercase transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
            >
              <span className="rivet" />
              Back to the parlor
              <span className="rivet" />
            </Link>
          </nav>
        )}
      </ToastProvider>
      <TanStackRouterDevtools />
    </div>
  );
}

export const Route = createRootRoute({ component: RootLayout });

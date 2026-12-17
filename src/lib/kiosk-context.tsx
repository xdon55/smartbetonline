/**
 * kiosk-context.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Global state for SMARTBET Self-Service Shop Kiosk Mode.
 *
 * Rules:
 * - Only verified technicians can activate or exit kiosk mode.
 * - Kiosk layout is active only on desktop and wide tablets (>= 768px).
 * - Preserves normal routes (/, /sports, /live, /match/$matchId, etc.) inside
 *   the middle pane rather than creating a separate route.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { smartBetApi } from "./api-smartbet";

const KIOSK_STORAGE_KEY = "smartbet_kiosk_state";
const KIOSK_MIN_WIDTH_QUERY = "(min-width: 768px)";

type PersistedKioskState = {
  active: boolean;
  terminalId: string;
  technicianName: string;
  activatedAt: string;
};

export type KioskContextValue = {
  isKioskRequested: boolean;
  isWideViewport: boolean;
  viewportWidth: number;
  isKioskLayout: boolean;
  terminalId: string;
  technicianName: string;
  accessDialogOpen: boolean;
  accessMode: "enter" | "exit";
  openTechnicianAccess: (mode?: "enter" | "exit") => void;
  closeTechnicianAccess: () => void;
  submitTechnicianAccess: (
    pin: string,
    terminalName?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
};

const KioskContext = createContext<KioskContextValue | null>(null);

function readPersistedKioskState(): PersistedKioskState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KIOSK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedKioskState>;
    if (!parsed || typeof parsed.active !== "boolean") return null;
    return {
      active: parsed.active,
      terminalId: String(parsed.terminalId || "Terminal 01"),
      technicianName: String(parsed.technicianName || "Shop Technician"),
      activatedAt: String(parsed.activatedAt || new Date().toISOString()),
    };
  } catch {
    return null;
  }
}

function writePersistedKioskState(state: PersistedKioskState | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!state || !state.active) {
      localStorage.removeItem(KIOSK_STORAGE_KEY);
    } else {
      localStorage.setItem(KIOSK_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage errors
  }
}

export function KioskProvider({ children }: { children: ReactNode }) {
  const [isKioskRequested, setIsKioskRequested] = useState(false);
  const [isWideViewport, setIsWideViewport] = useState(true);
  const [viewportWidth, setViewportWidth] = useState(1280);
  const [terminalId, setTerminalId] = useState("Terminal 01");
  const [technicianName, setTechnicianName] = useState("Shop Technician");
  const [accessDialogOpen, setAccessDialogOpen] = useState(false);
  const [accessMode, setAccessMode] = useState<"enter" | "exit">("enter");

  // Hydrate persisted kiosk state and track desktop/wide-tablet viewport eligibility
  useEffect(() => {
    const saved = readPersistedKioskState();
    if (saved?.active) {
      setIsKioskRequested(true);
      setTerminalId(saved.terminalId);
      setTechnicianName(saved.technicianName);
    }

    const mq = window.matchMedia(KIOSK_MIN_WIDTH_QUERY);
    const updateMatch = () => {
      setIsWideViewport(mq.matches);
      setViewportWidth(window.innerWidth);
    };
    updateMatch();
    mq.addEventListener("change", updateMatch);
    window.addEventListener("resize", updateMatch);
    return () => {
      mq.removeEventListener("change", updateMatch);
      window.removeEventListener("resize", updateMatch);
    };
  }, []);

  const isKioskLayout = isKioskRequested && isWideViewport;

  const openTechnicianAccess = useCallback(
    (requestedMode?: "enter" | "exit") => {
      const targetMode = requestedMode ?? (isKioskRequested ? "exit" : "enter");
      setAccessMode(targetMode);
      setAccessDialogOpen(true);
    },
    [isKioskRequested],
  );

  const closeTechnicianAccess = useCallback(() => {
    setAccessDialogOpen(false);
  }, []);

  // Technician keyboard shortcut: Ctrl+Shift+K (or Cmd+Shift+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        (e.code === "KeyK" || e.key.toLowerCase() === "k")
      ) {
        e.preventDefault();
        openTechnicianAccess(isKioskRequested ? "exit" : "enter");
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [openTechnicianAccess, isKioskRequested]);

  const submitTechnicianAccess = useCallback(
    async (pin: string, terminalName?: string): Promise<{ ok: boolean; error?: string }> => {
      const targetTerminal = (terminalName || terminalId || "Terminal 01").trim();

      if (accessMode === "enter" && !isWideViewport) {
        return {
          ok: false,
          error: "Kiosk mode only works on desktop and wide tablet screens (768px+).",
        };
      }

      try {
        const res = await smartBetApi.verifyKioskTechnician(pin, targetTerminal);
        if (!res.authorized) {
          return { ok: false, error: res.error || "Invalid technician PIN." };
        }

        const resolvedTech = res.technicianName || "Shop Technician";
        const resolvedTerminal = res.terminalId || targetTerminal;

        if (accessMode === "enter") {
          setIsKioskRequested(true);
          setTerminalId(resolvedTerminal);
          setTechnicianName(resolvedTech);
          writePersistedKioskState({
            active: true,
            terminalId: resolvedTerminal,
            technicianName: resolvedTech,
            activatedAt: new Date().toISOString(),
          });
          try {
            if (document.fullscreenElement == null && document.documentElement.requestFullscreen) {
              void document.documentElement.requestFullscreen().catch(() => {});
            }
          } catch {
            // Fullscreen optional inside iframe/sandbox
          }
          toast.success(`Kiosk mode activated (${resolvedTerminal})`);
        } else {
          setIsKioskRequested(false);
          writePersistedKioskState(null);
          try {
            if (document.fullscreenElement && document.exitFullscreen) {
              void document.exitFullscreen().catch(() => {});
            }
          } catch {
            // Ignore fullscreen exit errors
          }
          toast.success("Exited kiosk mode");
        }

        setAccessDialogOpen(false);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Technician verification failed",
        };
      }
    },
    [accessMode, isWideViewport, terminalId],
  );

  const value = useMemo<KioskContextValue>(
    () => ({
      isKioskRequested,
      isWideViewport,
      viewportWidth,
      isKioskLayout,
      terminalId,
      technicianName,
      accessDialogOpen,
      accessMode,
      openTechnicianAccess,
      closeTechnicianAccess,
      submitTechnicianAccess,
    }),
    [
      isKioskRequested,
      isWideViewport,
      viewportWidth,
      isKioskLayout,
      terminalId,
      technicianName,
      accessDialogOpen,
      accessMode,
      openTechnicianAccess,
      closeTechnicianAccess,
      submitTechnicianAccess,
    ],
  );

  return <KioskContext.Provider value={value}>{children}</KioskContext.Provider>;
}

export function useKiosk(): KioskContextValue {
  const ctx = useContext(KioskContext);
  if (!ctx) {
    throw new Error("useKiosk must be used inside KioskProvider");
  }
  return ctx;
}

export function getSportsbookMainClass(
  isKioskLayout: boolean,
  verticalPadding: "py-3" | "py-4" = "py-4",
): string {
  if (isKioskLayout) {
    return "h-full w-full min-w-0 overflow-y-auto px-1 py-0.5";
  }
  return `relative mx-auto flex w-full max-w-[968px] gap-2 px-0 ${verticalPadding} md:grid md:h-[calc(100vh-7.5rem)] md:grid-cols-[minmax(0,6fr)_minmax(0,4fr)] md:overflow-hidden md:px-3 ${
    verticalPadding === "py-4" ? "md:py-5" : ""
  }`;
}

export function getSinglePaneMainClass(isKioskLayout: boolean, defaultClass: string): string {
  if (isKioskLayout) {
    return "h-full w-full min-w-0 overflow-y-auto px-2 py-2";
  }
  return defaultClass;
}

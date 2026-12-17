/**
 * kiosk-access-dialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Technician-only authorization dialog for activating or exiting Kiosk Mode.
 * Validates the Technician PIN against the server (/api/Kiosk/VerifyTechnician)
 * and enforces desktop / wide-tablet viewport eligibility (768px+).
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useEffect, useState } from "react";
import { Lock, Monitor, ShieldCheck, AlertTriangle, Eye, EyeOff } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useKiosk } from "@/lib/kiosk-context";

export function KioskAccessDialog() {
  const {
    accessDialogOpen,
    accessMode,
    isWideViewport,
    viewportWidth,
    terminalId,
    closeTechnicianAccess,
    submitTechnicianAccess,
  } = useKiosk();

  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [terminalName, setTerminalName] = useState(terminalId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (accessDialogOpen) {
      setPin("");
      setShowPin(false);
      setTerminalName(terminalId);
      setError(null);
    }
  }, [accessDialogOpen, terminalId]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!pin.trim()) {
      setError("Enter your technician PIN.");
      return;
    }

    setPending(true);
    setError(null);
    try {
      const result = await submitTechnicianAccess(pin, terminalName);
      if (!result.ok) {
        setError(result.error || "Authorization failed.");
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={accessDialogOpen} onOpenChange={(open) => !open && closeTechnicianAccess()}>
      <DialogContent className="max-w-md border-border bg-card text-card-foreground">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#60a5fa]/15 text-[#60a5fa]">
              {accessMode === "enter" ? (
                <Monitor className="h-4.5 w-4.5" />
              ) : (
                <Lock className="h-4.5 w-4.5" />
              )}
            </span>
            <div>
              <DialogTitle className="font-display text-base font-bold uppercase tracking-wide">
                {accessMode === "enter" ? "Enable Kiosk Mode" : "Exit Kiosk Mode"}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Technician authorization required
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {accessMode === "enter" && !isWideViewport && (
          <div className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Kiosk mode requires a desktop or wide tablet screen (768px or wider). Current screen
              width: {viewportWidth}px. Widen your browser or preview pane to activate kiosk mode.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {accessMode === "enter" && (
            <div className="space-y-1.5">
              <Label htmlFor="kiosk-terminal-name" className="text-xs font-semibold">
                Terminal Name
              </Label>
              <Input
                id="kiosk-terminal-name"
                type="text"
                value={terminalName}
                onChange={(e) => setTerminalName(e.target.value)}
                placeholder="e.g. Terminal 01"
                maxLength={40}
                disabled={pending}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="kiosk-tech-pin" className="text-xs font-semibold">
              Technician PIN
            </Label>
            <div className="relative">
              <Input
                id="kiosk-tech-pin"
                type={showPin ? "text" : "password"}
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Enter technician PIN"
                disabled={pending || (accessMode === "enter" && !isWideViewport)}
                className="pr-10 font-mono tracking-widest"
              />
              <button
                type="button"
                aria-label={showPin ? "Hide PIN" : "Show PIN"}
                onClick={() => setShowPin((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-1 text-muted-foreground hover:text-foreground"
              >
                {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {accessMode === "enter"
                ? "Converts the interface to a locked full-screen 3-pane shop terminal for self-service booking."
                : "Verifying your PIN will unlock the terminal and restore the standard interface."}
            </p>
          </div>

          {error && (
            <p role="alert" className="text-xs font-semibold text-destructive">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={closeTechnicianAccess}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={pending || !pin.trim() || (accessMode === "enter" && !isWideViewport)}
              className="gap-1.5 bg-accent text-accent-foreground hover:bg-accent/90"
            >
              <ShieldCheck className="h-4 w-4" />
              {pending ? "Verifying..." : accessMode === "enter" ? "Activate Kiosk" : "Exit Kiosk"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

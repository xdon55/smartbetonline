/**
 * bet-slip.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The bet slip UI. Renders three variants from the same SlipBody:
 *   1. Desktop docked sidebar (stationary column in the page grid).
 *   2. Mobile floating summary bar (selections count, total odds, potential).
 *   3. Mobile fullscreen overlay.
 * State lives in lib/betslip.tsx; this component only reads/writes it.
 * "Create booking code" generates a shareable code for the current
 * selections; "Place bet" calls placeBet() (mock — wire to bets API).
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Trash2, X, Ticket, Copy, Receipt, Printer, CheckCircle2, LogIn } from "lucide-react";
import { toast } from "sonner";
import { useBetSlip, type PlacedBet, type Selection } from "@/lib/betslip";
import { formatUgx } from "@/lib/betting-data";
import { useAuth } from "@/hooks/use-auth";
import { useKiosk } from "@/lib/kiosk-context";
import { useResponsibleGaming } from "@/lib/responsible-gaming-context";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** One-tap stake shortcuts (UGX). */
const quickStakes = [1000, 2000, 5000, 10000];

type KioskBookedReceipt = {
  code: string;
  selections: Selection[];
  stake: number;
  totalOdds: number;
  bonusPercent: number;
  bonusAmount: number;
  totalReturnWithBonus: number;
  terminalId: string;
  bookedAt: string;
};

function BookingBarcode({ code }: { code: string }) {
  const bars: number[] = [];
  for (let i = 0; i < code.length; i++) {
    const ch = code.charCodeAt(i);
    bars.push((ch % 3) + 1, ((ch >> 2) % 2) + 1, ((ch >> 4) % 3) + 1, 1);
  }

  let x = 4;
  const rects: Array<{ x: number; w: number }> = [];
  bars.forEach((w, idx) => {
    if (idx % 2 === 0) {
      rects.push({ x, w: w * 2 });
    }
    x += w * 2 + 2;
  });

  return (
    <svg
      viewBox={`0 0 ${x + 4} 36`}
      className="mx-auto h-10 w-full max-w-[240px]"
      aria-label={`Booking barcode ${code}`}
    >
      {rects.map((r, i) => (
        <rect key={i} x={r.x} y={2} width={r.w} height={32} fill="currentColor" rx={0.5} />
      ))}
    </svg>
  );
}

/** Shared slip content: selections list, stake controls, totals, actions. */
function SlipBody({ isKiosk = false }: { isKiosk?: boolean }) {
  const { isAuthenticated, user } = useAuth();
  const { terminalId } = useKiosk();
  const { checkBetAllowed } = useResponsibleGaming();
  const {
    selections,
    remove,
    clear,
    stake,
    setStake,
    totalOdds,
    potentialWin,
    bonusPercent,
    bonusAmount,
    totalReturnWithBonus,
    placeBetAsync,
    createBookingAsync,
    loadBookingCode,
    loading,
    settings,
  } = useBetSlip();
  const [bookingCode, setBookingCode] = useState<string | null>(null);
  const [inputCode, setInputCode] = useState("");
  const [loadingCode, setLoadingCode] = useState(false);
  const [actionPending, setActionPending] = useState(false);
  const [cashierReceipt, setCashierReceipt] = useState<KioskBookedReceipt | null>(null);
  const [lastReceipt, setLastReceipt] = useState<KioskBookedReceipt | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [onlineReceipt, setOnlineReceipt] = useState<PlacedBet | null>(null);
  const [onlineReceiptModalOpen, setOnlineReceiptModalOpen] = useState(false);

  const rgBetCheck = checkBetAllowed(stake);
  const rgBlocked = !rgBetCheck.allowed;

  const handleLoadCode = async (codeToLoad: string) => {
    if (!codeToLoad.trim()) return;
    setLoadingCode(true);
    try {
      const res = await loadBookingCode(codeToLoad);
      toast.success(`Loaded ${res.count} selections with total odds @${res.totalOdds.toFixed(2)}`);
      setInputCode("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load booking code");
    } finally {
      setLoadingCode(false);
    }
  };

  const handleKioskBookForCashier = async () => {
    setActionPending(true);
    try {
      const snapshotSelections = [...selections];
      const code = await createBookingAsync();
      const receipt: KioskBookedReceipt = {
        code,
        selections: snapshotSelections,
        stake,
        totalOdds,
        bonusPercent,
        bonusAmount,
        totalReturnWithBonus,
        terminalId,
        bookedAt: new Date().toLocaleString([], {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setBookingCode(code);
      setCashierReceipt(receipt);
      setLastReceipt(receipt);
      setReceiptModalOpen(true);
      navigator.clipboard?.writeText(code);
      toast.success(`Booking code ${code} ready for cashier`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to book slip");
    } finally {
      setActionPending(false);
    }
  };

  const handleKioskPlaceOnlineBet = async () => {
    setActionPending(true);
    try {
      const bet = await placeBetAsync();
      setBookingCode(null);
      setOnlineReceipt(bet);
      setOnlineReceiptModalOpen(true);
      toast.success(`Bet placed! Saved in My Bets (${bet.code})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bet placement failed");
    } finally {
      setActionPending(false);
    }
  };

  const onlineReceiptDialog = onlineReceipt && (
    <Dialog open={onlineReceiptModalOpen} onOpenChange={setOnlineReceiptModalOpen}>
      <DialogContent className="max-w-md border-border bg-card text-card-foreground print:border-0 print:shadow-none">
        <DialogHeader className="print:hidden">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-[#60a5fa]" />
            <DialogTitle className="font-display text-base font-bold uppercase tracking-wide">
              Online Bet Placed
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground">
            This ticket and receipt are saved in your online SMARTBET account under My Bets.
          </DialogDescription>
        </DialogHeader>

        <div
          id="kiosk-online-receipt"
          className="rounded-lg border border-border bg-background p-4 text-foreground print:border-0 print:bg-white print:text-black"
        >
          <div className="flex items-center justify-between border-b border-dashed border-border pb-2.5">
            <div>
              <p className="font-display text-sm font-bold uppercase tracking-wider">SMARTBET</p>
              <p className="text-[11px] text-muted-foreground print:text-neutral-600">
                {user?.name || user?.email || "Online Account"} · {terminalId}
              </p>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground print:text-neutral-600">
              {onlineReceipt.placedAt}
            </span>
          </div>

          <div className="my-3 rounded-md border border-border bg-card px-3 py-2.5 text-center print:border-neutral-300 print:bg-white">
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground print:text-neutral-600">
              Official Ticket Code
            </p>
            <p className="mt-1 font-mono text-xl font-black tracking-[0.16em] text-accent print:text-black">
              {onlineReceipt.code}
            </p>
          </div>

          <div className="max-h-44 space-y-1.5 overflow-y-auto border-y border-dashed border-border py-2.5 text-xs print:max-h-none">
            {onlineReceipt.selections.map((s) => (
              <div key={s.id} className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{s.match}</p>
                  <p className="text-[11px] text-muted-foreground print:text-neutral-600">
                    {s.market} ·{" "}
                    <span className="font-bold text-foreground print:text-black">{s.pick}</span>
                  </p>
                </div>
                <span className="shrink-0 font-mono font-bold tabular-nums">
                  {s.odds.toFixed(2)}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-2.5 space-y-1 text-xs">
            <div className="flex justify-between text-muted-foreground print:text-neutral-700">
              <span>Stake Paid</span>
              <span className="font-bold tabular-nums text-foreground print:text-black">
                {formatUgx(onlineReceipt.stake)}
              </span>
            </div>
            <div className="flex justify-between text-muted-foreground print:text-neutral-700">
              <span>Total Odds</span>
              <span className="font-bold tabular-nums text-foreground print:text-black">
                {onlineReceipt.totalOdds.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-1.5 font-bold">
              <span>Potential Payout</span>
              <span className="font-mono text-sm font-black tabular-nums text-accent print:text-black">
                {formatUgx(onlineReceipt.potential)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <ButtonPrintButton />
          <Link
            to="/my-bets/$betId"
            params={{ betId: onlineReceipt.id }}
            onClick={() => setOnlineReceiptModalOpen(false)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-accent px-3 py-2.5 text-xs font-bold uppercase tracking-wide text-accent-foreground transition-opacity hover:opacity-90"
          >
            <Receipt className="h-4 w-4" />
            View in My Bets
          </Link>
          <button
            type="button"
            onClick={() => setOnlineReceiptModalOpen(false)}
            className="rounded-md border border-border px-3 py-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Done
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );

  const receiptDialog = cashierReceipt && (
    <Dialog open={receiptModalOpen} onOpenChange={setReceiptModalOpen}>
      <DialogContent className="max-w-md border-border bg-card text-card-foreground print:border-0 print:shadow-none">
        <DialogHeader className="print:hidden">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-[#60a5fa]" />
            <DialogTitle className="font-display text-base font-bold uppercase tracking-wide">
              Booking Ready for Cashier
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground">
            Take this booking code to any SMARTBET cashier counter to pay and print your official
            ticket.
          </DialogDescription>
        </DialogHeader>

        <div
          id="kiosk-cashier-receipt"
          className="rounded-lg border border-border bg-background p-4 text-foreground print:border-0 print:bg-white print:text-black"
        >
          <div className="flex items-center justify-between border-b border-dashed border-border pb-2.5">
            <div>
              <p className="font-display text-sm font-bold uppercase tracking-wider">SMARTBET</p>
              <p className="text-[11px] text-muted-foreground print:text-neutral-600">
                {cashierReceipt.terminalId} · Cashier Booking Voucher
              </p>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground print:text-neutral-600">
              {cashierReceipt.bookedAt}
            </span>
          </div>

          <div className="my-3 rounded-md border border-border bg-card px-3 py-3 text-center print:border-neutral-300 print:bg-white">
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground print:text-neutral-600">
              Booking Code
            </p>
            <div className="mt-1 flex items-center justify-center gap-2">
              <span className="font-mono text-2xl font-black tracking-[0.18em] text-foreground print:text-black">
                {cashierReceipt.code}
              </span>
              <button
                type="button"
                aria-label="Copy booking code"
                onClick={() => {
                  navigator.clipboard?.writeText(cashierReceipt.code);
                  toast.success("Booking code copied");
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-border text-muted-foreground hover:text-foreground print:hidden"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2 text-foreground print:text-black">
              <BookingBarcode code={cashierReceipt.code} />
            </div>
          </div>

          <div className="max-h-44 space-y-1.5 overflow-y-auto border-y border-dashed border-border py-2.5 text-xs print:max-h-none">
            {cashierReceipt.selections.map((s) => (
              <div key={s.id} className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{s.match}</p>
                  <p className="text-[11px] text-muted-foreground print:text-neutral-600">
                    {s.market} ·{" "}
                    <span className="font-bold text-foreground print:text-black">{s.pick}</span>
                  </p>
                </div>
                <span className="shrink-0 font-mono font-bold tabular-nums">
                  {s.odds.toFixed(2)}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-2.5 space-y-1 text-xs">
            <div className="flex justify-between text-muted-foreground print:text-neutral-700">
              <span>Selections</span>
              <span className="font-bold tabular-nums text-foreground print:text-black">
                {cashierReceipt.selections.length}
              </span>
            </div>
            <div className="flex justify-between text-muted-foreground print:text-neutral-700">
              <span>Intended Stake</span>
              <span className="font-bold tabular-nums text-foreground print:text-black">
                {formatUgx(cashierReceipt.stake)}
              </span>
            </div>
            <div className="flex justify-between text-muted-foreground print:text-neutral-700">
              <span>Total Odds</span>
              <span className="font-bold tabular-nums text-foreground print:text-black">
                {cashierReceipt.totalOdds.toFixed(2)}
              </span>
            </div>
            {cashierReceipt.bonusPercent > 0 && (
              <div className="flex justify-between text-muted-foreground print:text-neutral-700">
                <span>Multi-bet Boost ({cashierReceipt.bonusPercent}%)</span>
                <span className="font-bold tabular-nums text-foreground print:text-black">
                  +{formatUgx(cashierReceipt.bonusAmount)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-border pt-1.5 font-bold">
              <span>Estimated Payout</span>
              <span className="font-mono text-sm font-black tabular-nums text-accent print:text-black">
                {formatUgx(cashierReceipt.totalReturnWithBonus)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <ButtonPrintButton />
          <button
            type="button"
            onClick={() => {
              clear();
              setBookingCode(null);
              setReceiptModalOpen(false);
            }}
            className="flex-1 rounded-md bg-accent px-3 py-2.5 text-xs font-bold uppercase tracking-wide text-accent-foreground transition-opacity hover:opacity-90"
          >
            Clear &amp; Next Player
          </button>
          <button
            type="button"
            onClick={() => setReceiptModalOpen(false)}
            className="rounded-md border border-border px-3 py-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Keep Slip
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );

  if (!selections.length) {
    return (
      <>
        <div className="flex h-full flex-col justify-between p-4 text-center">
          <div className="flex flex-col items-center justify-center gap-2 py-8">
            <Ticket className="h-8 w-8 text-muted-foreground" />
            <p className={isKiosk ? "text-sm font-bold" : "text-[0.75rem] font-bold"}>
              {isKiosk ? "Kiosk bet slip is empty" : "Your bet slip is empty"}
            </p>
            <p
              className={
                isKiosk ? "text-xs text-muted-foreground" : "text-[0.65rem] text-muted-foreground"
              }
            >
              {isKiosk
                ? isAuthenticated
                  ? "Tap any odds to play from your online account or book a ticket for the cashier."
                  : "Tap any odds to book a cashier voucher, or log in to place bets in your online account."
                : "Tap any odds to add a selection, or load a saved booking code."}
            </p>
            {isKiosk && lastReceipt && (
              <button
                type="button"
                onClick={() => {
                  setCashierReceipt(lastReceipt);
                  setReceiptModalOpen(true);
                }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary/80 px-3 py-2 text-xs font-bold text-secondary-foreground transition-colors hover:border-accent/60 hover:bg-secondary"
              >
                <Printer className="h-3.5 w-3.5 text-accent" />
                View Last Code ({lastReceipt.code})
              </button>
            )}
            {isAuthenticated ? (
              <Link
                to="/my-bets"
                className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary/80 px-3 py-2 text-xs font-bold text-secondary-foreground transition-all hover:border-accent/60 hover:bg-secondary hover:text-foreground"
              >
                <Receipt className="h-3.5 w-3.5 text-accent" />
                View my bets
              </Link>
            ) : isKiosk ? (
              <Link
                to="/auth"
                search={{ tab: "login" }}
                className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary/80 px-3 py-2 text-xs font-bold text-secondary-foreground transition-all hover:border-accent/60 hover:bg-secondary hover:text-foreground"
              >
                <LogIn className="h-3.5 w-3.5 text-accent" />
                Login to play online
              </Link>
            ) : null}
          </div>

          {/* Load Booking Code Widget */}
          <div className="rounded-lg border border-border bg-secondary/40 p-3 text-left">
            <label
              htmlFor={isKiosk ? "kiosk-empty-slip-code" : "empty-slip-code"}
              className={`mb-1.5 block font-bold uppercase tracking-wider text-muted-foreground ${
                isKiosk ? "text-xs" : "text-[0.65rem]"
              }`}
            >
              Load Booking Code
            </label>
            <div className="flex gap-1.5">
              <input
                id={isKiosk ? "kiosk-empty-slip-code" : "empty-slip-code"}
                type="text"
                value={inputCode}
                onChange={(e) => setInputCode(e.target.value.toUpperCase())}
                placeholder="e.g. SB7HQ21"
                className="min-w-0 flex-1 rounded border border-input bg-card px-2.5 py-1.5 font-mono text-xs uppercase tracking-wider outline-none focus:ring-1 focus:ring-accent"
              />
              <button
                type="button"
                disabled={loadingCode || !inputCode.trim()}
                onClick={() => handleLoadCode(inputCode)}
                className="rounded bg-primary dark:bg-accent px-3 py-1.5 text-xs font-bold uppercase text-primary-foreground dark:text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {loadingCode ? "Loading..." : "Load"}
              </button>
            </div>
          </div>
        </div>
        {receiptDialog}
        {onlineReceiptDialog}
      </>
    );
  }

  return (
    <>
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <p className={isKiosk ? "text-xs font-bold" : "text-[0.7rem] font-bold"}>
            {selections.length} selections
          </p>
          <button
            type="button"
            onClick={clear}
            className={`inline-flex items-center gap-1 font-semibold text-muted-foreground hover:text-destructive ${
              isKiosk ? "text-xs" : "text-[0.6rem]"
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear all
          </button>
        </div>

        <div className="flex-1 overflow-y-auto hover-scrollbar">
          {selections.map((s) => (
            <div key={s.id} className="flex items-start gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0 flex-1">
                <p
                  className={
                    isKiosk ? "truncate text-xs font-bold" : "truncate text-[0.7rem] font-bold"
                  }
                >
                  {s.match}
                </p>
                <p
                  className={
                    isKiosk
                      ? "text-xs text-muted-foreground"
                      : "text-[0.6rem] text-muted-foreground"
                  }
                >
                  {s.market} · <span className="font-semibold text-foreground">{s.pick}</span>
                </p>
              </div>
              <span
                className={
                  isKiosk
                    ? "text-xs font-bold tabular-nums"
                    : "text-[0.7rem] font-bold tabular-nums"
                }
              >
                {s.odds.toFixed(2)}
              </span>
              <button type="button" aria-label="Remove selection" onClick={() => remove(s.id)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-3 border-t border-border bg-card px-4 py-3">
          <div className="flex gap-2">
            {quickStakes.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setStake(v)}
                className={`flex-1 rounded-md font-bold tabular-nums transition-colors ${
                  isKiosk ? "py-2 text-xs" : "py-1.5 text-[0.6rem]"
                } ${
                  stake === v
                    ? "bg-odds-active text-odds-active-foreground"
                    : "bg-secondary text-secondary-foreground"
                }`}
              >
                {v / 1000}k
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <label
              className={`flex items-center justify-between gap-3 rounded-md border px-3 py-2 ${
                stake < settings.MinStake || stake > settings.MaxStake
                  ? "border-destructive/60 bg-destructive/10"
                  : "border-input"
              }`}
            >
              <span
                className={`font-semibold text-muted-foreground ${
                  isKiosk ? "text-xs" : "text-[0.6rem]"
                }`}
              >
                Stake (UGX)
              </span>
              <input
                type="number"
                min={settings.MinStake}
                max={settings.MaxStake}
                step={500}
                value={stake}
                onChange={(e) => setStake(Number(e.target.value))}
                className={`w-28 bg-transparent text-right font-bold tabular-nums outline-none ${
                  isKiosk ? "text-sm" : "text-[0.7rem]"
                }`}
              />
            </label>
            {stake < settings.MinStake && (
              <p
                className={`font-semibold text-destructive ${isKiosk ? "text-xs" : "text-[0.55rem]"}`}
              >
                Min stake is {formatUgx(settings.MinStake)}
              </p>
            )}
            {stake > settings.MaxStake && (
              <p
                className={`font-semibold text-destructive ${isKiosk ? "text-xs" : "text-[0.55rem]"}`}
              >
                Max stake is {formatUgx(settings.MaxStake)}
              </p>
            )}
            {totalReturnWithBonus > settings.MaxPayOut && (
              <p
                className={`font-semibold text-destructive ${isKiosk ? "text-xs" : "text-[0.55rem]"}`}
              >
                Max payout limit is {formatUgx(settings.MaxPayOut)}
              </p>
            )}
          </div>

          <div
            className={`flex items-center justify-between font-semibold text-muted-foreground ${
              isKiosk ? "text-xs" : "text-[0.6rem]"
            }`}
          >
            <span>Total odds</span>
            <span
              className={`font-bold tabular-nums text-foreground ${isKiosk ? "text-sm" : "text-[0.7rem]"}`}
            >
              {totalOdds.toFixed(2)}
            </span>
          </div>
          <div
            className={`flex items-center justify-between font-semibold text-muted-foreground ${
              isKiosk ? "text-xs" : "text-[0.6rem]"
            }`}
          >
            <span>Potential win</span>
            <span
              className={`font-bold tabular-nums text-foreground ${isKiosk ? "text-sm" : "text-[0.7rem]"}`}
            >
              {formatUgx(potentialWin)}
            </span>
          </div>

          {bonusPercent > 0 && (
            <div
              className={`flex items-center justify-between font-semibold text-amber-500 ${
                isKiosk ? "text-xs" : "text-[0.6rem]"
              }`}
            >
              <span>Multi-bet Boost ({bonusPercent}%)</span>
              <span
                className={`font-bold tabular-nums text-amber-500 ${isKiosk ? "text-sm" : "text-[0.7rem]"}`}
              >
                +{formatUgx(bonusAmount)}
              </span>
            </div>
          )}

          <div
            className={`flex items-center justify-between border-t border-border pt-1 font-bold text-muted-foreground ${
              isKiosk ? "text-xs" : "text-[0.6rem]"
            }`}
          >
            <span>Total Return</span>
            <span
              className={`font-black tabular-nums text-accent ${isKiosk ? "text-base" : "text-[0.75rem]"}`}
            >
              {formatUgx(totalReturnWithBonus)}
            </span>
          </div>

          {bookingCode && (
            <div className="flex items-center justify-between rounded-md bg-secondary px-3 py-2">
              <span className="font-display text-[0.8rem] font-bold tracking-widest text-primary dark:text-accent">
                {bookingCode}
              </span>
              <div className="flex items-center gap-2">
                {isKiosk && cashierReceipt && (
                  <button
                    type="button"
                    onClick={() => setReceiptModalOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-bold uppercase text-accent hover:opacity-80"
                  >
                    <Printer className="h-3.5 w-3.5" /> Slip
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(bookingCode);
                    toast.success("Booking code copied to clipboard");
                  }}
                  className={`inline-flex items-center gap-1 font-bold uppercase hover:opacity-80 ${
                    isKiosk ? "text-xs" : "text-[0.6rem]"
                  }`}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
              </div>
            </div>
          )}

          {rgBlocked && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-left text-[11px] leading-snug text-destructive"
            >
              <p className="font-semibold">{rgBetCheck.reason}</p>
              <Link
                to="/responsible-gaming"
                className="mt-1 inline-block font-bold underline underline-offset-2"
              >
                Review limits &amp; self-exclusion
              </Link>
            </div>
          )}

          {isKiosk ? (
            <div className="space-y-2">
              {isAuthenticated ? (
                <>
                  <button
                    type="button"
                    disabled={
                      actionPending ||
                      loading ||
                      rgBlocked ||
                      stake < settings.MinStake ||
                      stake > settings.MaxStake ||
                      totalReturnWithBonus > settings.MaxPayOut
                    }
                    onClick={handleKioskPlaceOnlineBet}
                    className="flex w-full items-center justify-center gap-2 rounded-md bg-accent py-2.5 text-xs font-bold uppercase tracking-wide text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    <Receipt className="h-4 w-4" />
                    {actionPending ? "Submitting bet..." : "Place Bet (Online Account)"}
                  </button>
                  <button
                    type="button"
                    disabled={actionPending || loading}
                    onClick={handleKioskBookForCashier}
                    className="flex w-full items-center justify-center gap-2 rounded-md border border-input bg-secondary/50 py-2.5 text-xs font-bold uppercase tracking-wide text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                  >
                    <Printer className="h-4 w-4" />
                    {actionPending ? "Creating booking..." : "Book for Cashier"}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={actionPending || loading}
                    onClick={handleKioskBookForCashier}
                    className="flex w-full items-center justify-center gap-2 rounded-md bg-accent py-2.5 text-xs font-bold uppercase tracking-wide text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    <Printer className="h-4 w-4" />
                    {actionPending ? "Creating booking..." : "Book for Cashier"}
                  </button>
                  <Link
                    to="/auth"
                    search={{ tab: "login" }}
                    className="flex w-full items-center justify-center gap-2 rounded-md border border-input py-2.5 text-xs font-bold uppercase tracking-wide text-foreground transition-colors hover:bg-muted"
                  >
                    <LogIn className="h-4 w-4 text-accent" />
                    Login to Play &amp; Keep Receipt
                  </Link>
                </>
              )}
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={actionPending || loading}
                onClick={async () => {
                  setActionPending(true);
                  try {
                    const code = await createBookingAsync();
                    setBookingCode(code);
                    navigator.clipboard?.writeText(code);
                    toast.success(`Booking code ${code} created and copied!`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Failed to book slip");
                  } finally {
                    setActionPending(false);
                  }
                }}
                className="w-full rounded-md border border-input py-2.5 text-[0.6rem] font-bold uppercase tracking-wide transition-colors hover:bg-muted disabled:opacity-50"
              >
                {actionPending ? "Generating..." : "Create booking code"}
              </button>

              <button
                type="button"
                disabled={
                  actionPending ||
                  loading ||
                  rgBlocked ||
                  stake < settings.MinStake ||
                  stake > settings.MaxStake ||
                  totalReturnWithBonus > settings.MaxPayOut
                }
                onClick={async () => {
                  setActionPending(true);
                  try {
                    const bet = await placeBetAsync();
                    setBookingCode(null);
                    toast.success(`Bet placed successfully! Ticket: ${bet.code}`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Bet placement failed");
                  } finally {
                    setActionPending(false);
                  }
                }}
                className="w-full rounded-md bg-accent py-3 text-[0.7rem] font-bold uppercase tracking-wide text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {actionPending ? "Submitting bet..." : "Place bet"}
              </button>
            </>
          )}
        </div>
      </div>
      {receiptDialog}
      {onlineReceiptDialog}
    </>
  );
}

function ButtonPrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-3 py-2.5 text-xs font-bold uppercase tracking-wide text-secondary-foreground transition-colors hover:bg-muted"
    >
      <Printer className="h-4 w-4" />
      Print Slip
    </button>
  );
}

export function BetSlip({ slot = "route" }: { slot?: "route" | "kiosk" }) {
  const { selections, open, setOpen, potentialWin, totalOdds } = useBetSlip();
  const { isKioskLayout } = useKiosk();
  const { isAuthenticated, user } = useAuth();

  // In kiosk layout, hide route-level slips so only the dedicated right pane renders.
  if (slot === "route" && isKioskLayout) {
    return null;
  }

  if (slot === "kiosk") {
    return (
      <aside
        aria-label="Kiosk bet slip"
        className="no-scrollbar flex h-full min-w-0 flex-col overflow-hidden rounded-md border border-border bg-card shadow-[var(--shadow-card)]"
      >
        <div className="flex items-center justify-between border-b border-white/15 bg-[linear-gradient(105deg,#2b5885_0%,#1c3d61_50%,#0b1d33_100%)] px-4 py-2.5 text-white">
          <span className="font-display text-sm font-bold uppercase tracking-wide text-white">
            Bet Slip
          </span>
          <span className="max-w-[260px] truncate font-mono text-xs font-semibold text-white/80">
            {isAuthenticated ? user?.name || user?.email || "Online Account" : "Guest · Cashier"}
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <SlipBody isKiosk />
        </div>
      </aside>
    );
  }

  return (
    <>
      {/* Desktop docked slip */}
      <aside className="no-scrollbar hidden h-full min-w-0 flex-col overflow-y-auto rounded-md border border-border bg-card shadow-[var(--shadow-card)] md:flex">
        <div className="min-h-0 flex-1">
          <SlipBody />
        </div>
      </aside>

      {/* Mobile floating bar */}
      {selections.length > 0 && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed inset-x-3 bottom-16 z-40 flex items-center justify-between gap-3 rounded-lg bg-accent px-4 py-3 text-accent-foreground shadow-[var(--shadow-lift)] md:hidden"
        >
          <span className="text-[0.7rem] font-bold">
            {selections.length} selection{selections.length > 1 ? "s" : ""}
          </span>
          <span className="flex items-center gap-3 text-[0.7rem] font-bold tabular-nums">
            <span className="opacity-80">@ {totalOdds.toFixed(2)}</span>
            {formatUgx(potentialWin)}
          </span>
        </button>
      )}

      {/* Mobile fullscreen slip */}
      {open && (
        <div className="fixed inset-0 z-50 flex flex-col bg-card md:hidden">
          <div className="flex items-center justify-between brand-gradient px-4 py-3 text-surface-foreground">
            <span className="font-display text-[0.7rem] font-bold uppercase tracking-wide">
              Bet slip
            </span>
            <button type="button" aria-label="Close bet slip" onClick={() => setOpen(false)}>
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto hover-scrollbar">
            <SlipBody />
          </div>
        </div>
      )}
    </>
  );
}

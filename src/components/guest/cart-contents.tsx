"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, Loader2, Minus, Pencil, Plus, ShoppingBag, Tag, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { BottleIcon } from "@/components/shared/bottle-icon";
import { TooltipIconButton } from "@/components/shared/tooltip-icon-button";
import { AnimatedMoney } from "@/components/fx/animated-money";
import { useGuest } from "@/context/guest-context";
import { menuService } from "@/features/menu/services";
import { ordersService } from "@/features/ordering/services";
import { promotionsService } from "@/features/hospitality/promotions-service";
import { computeFeeLines, feeLabel } from "@/features/ordering/fees";
import { cartHappyHourDiscount } from "@/lib/happy-hour";
import { suggestUpsells, upsellSettingsFrom } from "@/lib/upsell";
import { formatMoney } from "@/features/shared/format";
import { useLastCall } from "@/lib/use-last-call";
import { cn } from "@/features/shared/utils";
import { orderLineSubtotal } from "@/lib/order-line";
import type { HappyHourRule, MenuCategory, MenuItem, Promotion } from "@/lib/types";

/** Cart line list + tip selector + submit. Shared by the bottom sheet and /guest/cart. */
export function CartContents({ onSubmitted }: { onSubmitted?: () => void }) {
  const router = useRouter();
  const {
    table,
    venue,
    guestName,
    sessionId,
    cart,
    cartSubtotal,
    updateQuantity,
    removeLine,
    addToCart,
    clearCart,
    setLastOrderId,
  } = useGuest();
  const tipPresets = venue?.tipPresets ?? [15, 20];
  const [tipPct, setTipPct] = useState<number>(venue?.defaultTipPct ?? 15);
  const [customTip, setCustomTip] = useState(false);
  const [customTipPct, setCustomTipPct] = useState(15);
  const [submitting, setSubmitting] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [promoLoading, setPromoLoading] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<Promotion | null>(null);
  const [happyHourRules, setHappyHourRules] = useState<HappyHourRule[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [menuCategories, setMenuCategories] = useState<MenuCategory[]>([]);
  const lastCallActive = useLastCall();

  useEffect(() => {
    menuService.listHappyHourRules().then(setHappyHourRules);
    Promise.all([menuService.listItems(), menuService.listCategories()])
      .then(([items, categories]) => {
        setMenuItems(items);
        setMenuCategories(categories);
      })
      .catch(() => {
        // Suggestions are optional; the cart works without them.
      });
  }, []);

  const upsells = useMemo(
    () => suggestUpsells(cart, menuItems, menuCategories, upsellSettingsFrom(venue?.slaThresholds)),
    [cart, menuItems, menuCategories, venue],
  );

  // Preview of the discount the order service will apply — same computation.
  const happyHourDiscount = useMemo(
    () =>
      cartHappyHourDiscount(
        happyHourRules,
        cart.map((line) => ({
          unitPrice: line.menuItem.price,
          quantity: line.quantity,
          categoryId: line.menuItem.categoryId,
          addOns: line.modifiers,
        })),
        new Date(),
      ).discount,
    [cart, happyHourRules],
  );

  const promoDiscount = useMemo(() => {
    if (!appliedPromo) return 0;
    if (appliedPromo.type === "percentage") {
      return Math.round(cartSubtotal * appliedPromo.value) / 100;
    }
    return Math.min(appliedPromo.value, cartSubtotal);
  }, [appliedPromo, cartSubtotal]);

  const afterDiscounts = cartSubtotal - happyHourDiscount - promoDiscount;

  // Snapshot taken at QR landing (see findTableByQrSlug) — fee edits made mid-session
  // won't retroactively apply to an already-open guest cart.
  const feeLines = useMemo(
    () => (venue ? computeFeeLines(afterDiscounts, venue) : []),
    [afterDiscounts, venue],
  );
  const serviceFee = useMemo(
    () => Math.round(feeLines.reduce((sum, l) => sum + l.amount, 0) * 100) / 100,
    [feeLines],
  );
  const effectiveTipPct = customTip ? customTipPct : tipPct;
  const tip = useMemo(
    () => Math.round(cartSubtotal * effectiveTipPct) / 100,
    [cartSubtotal, effectiveTipPct],
  );
  const total = afterDiscounts + serviceFee + tip;

  async function handleApplyPromo() {
    if (!promoInput.trim()) return;
    setPromoLoading(true);
    try {
      const promo = await promotionsService.validateCode(promoInput);
      if (!promo) {
        toast.error("Invalid or expired promo code");
        return;
      }
      setAppliedPromo(promo);
      setPromoInput("");
      toast.success(`${promo.name} applied!`);
    } catch {
      toast.error("Could not validate promo code");
    } finally {
      setPromoLoading(false);
    }
  }

  async function handleSubmit() {
    if (!table) return;
    setSubmitting(true);
    try {
      const order = await ordersService.submitOrder({
        tableId: table.tableId,
        tableCode: table.tableCode,
        zoneId: table.zoneId,
        zoneName: table.zoneName,
        guestName,
        sessionId: sessionId ?? undefined,
        lines: cart,
        tip,
        promoCode: appliedPromo?.code,
        promoDiscount: promoDiscount || undefined,
        promoId: appliedPromo?.id,
      });
      setLastOrderId(order.id);
      clearCart();
      toast.success(`Order ${order.code} sent to the team!`);
      onSubmitted?.();
      setPlacing(true);
      setTimeout(() => router.push("/guest/orders"), 900);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not submit your order. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (placing) return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm animate-fade-in">
      <div className="flex flex-col items-center gap-4 animate-pop-in">
        <CheckCircle2 className="h-16 w-16 text-primary" />
        <p className="text-xl font-semibold">Order sent!</p>
        <p className="text-muted-foreground">Taking you to your orders...</p>
      </div>
    </div>
  );

  if (cart.length === 0) {
    return (
      <EmptyState
        icon={ShoppingBag}
        title="Your cart is empty"
        description="Add something from the menu to get the night started."
        action={
          <Button asChild>
            <Link href="/guest/menu">Browse menu</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <ul className="space-y-3 stagger-children">
        {cart.map((line) => {
          return (
            <li key={line.lineId} className="flex gap-3 rounded-xl border p-3">
              <BottleIcon icon={line.menuItem.icon} className="size-11" />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="truncate text-sm font-medium">{line.menuItem.name}</p>
                  <p className="shrink-0 text-sm font-semibold tabular-nums">
                    {formatMoney(orderLineSubtotal(line.menuItem.price, line.quantity, line.modifiers))}
                  </p>
                </div>
                {line.modifiers.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {line.modifiers.map((modifier) => `${modifier.quantity}× ${modifier.optionName}`).join(", ")}
                  </p>
                )}
                {line.note && <p className="text-xs italic text-muted-foreground">“{line.note}”</p>}
                <div className="mt-2 flex items-center justify-between">
                  <div className="flex items-center gap-1 rounded-md border">
                    <TooltipIconButton
                      tooltip="Decrease"
                      variant="ghost"
                      className="size-9"
                      onClick={() => updateQuantity(line.lineId, line.quantity - 1)}
                    >
                      <Minus className="size-3.5" />
                    </TooltipIconButton>
                    <span key={line.quantity} className="w-6 text-center text-sm font-medium tabular-nums animate-pop-in">
                      {line.quantity}
                    </span>
                    <TooltipIconButton
                      tooltip="Increase"
                      variant="ghost"
                      className="size-9"
                      onClick={() => updateQuantity(line.lineId, line.quantity + 1)}
                    >
                      <Plus className="size-3.5" />
                    </TooltipIconButton>
                  </div>
                  <ConfirmDialog
                    trigger={
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                        aria-label="Remove item"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    }
                    title={`Remove ${line.menuItem.name}?`}
                    description="It comes out of your cart — you can always add it back from the menu."
                    confirmLabel="Remove"
                    destructive
                    onConfirm={() => removeLine(line.lineId)}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {upsells.length > 0 && !lastCallActive && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Goes well with your order</p>
          <ul className="flex flex-col gap-2">
            {upsells.map(({ item, reason }) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-lg border px-3 py-2"
              >
                <BottleIcon icon={item.icon} className="size-8" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {reason === "water"
                      ? "Stay hydrated between rounds"
                      : reason === "mixer"
                        ? "Pairs with your spirit"
                        : "Popular with the table"}
                    {" · "}
                    <span className="tabular-nums">{formatMoney(item.price)}</span>
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9"
                  aria-label={`Add ${item.name}`}
                  onClick={() => {
                    addToCart(item, 1, []);
                    toast.success(`${item.name} added`);
                  }}
                >
                  <Plus className="size-4" />
                  Add
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-2">
        <p className="text-sm font-medium">Add a tip for the team</p>
        <div className="grid grid-cols-3 gap-2">
          {tipPresets.map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => { setTipPct(pct); setCustomTip(false); }}
              className={cn(
                "rounded-lg border py-2.5 text-sm font-semibold transition-colors",
                !customTip && tipPct === pct
                  ? "border-primary bg-primary/15 text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {pct}%
            </button>
          ))}
          <button
            type="button"
            onClick={() => setCustomTip(true)}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg border py-2.5 text-sm font-semibold transition-colors",
              customTip
                ? "border-primary bg-primary/15 text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Pencil className="size-3.5" />
            Custom
          </button>
        </div>
        {customTip && (
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-md border">
              <TooltipIconButton
                tooltip="Decrease tip"
                variant="ghost"
                className="size-9"
                onClick={() => setCustomTipPct((prev) => Math.max(0, prev - 1))}
              >
                <Minus className="size-3.5" />
              </TooltipIconButton>
              <span className="w-10 text-center text-sm font-semibold tabular-nums">
                {customTipPct}%
              </span>
              <TooltipIconButton
                tooltip="Increase tip"
                variant="ghost"
                className="size-9"
                onClick={() => setCustomTipPct((prev) => prev + 1)}
              >
                <Plus className="size-3.5" />
              </TooltipIconButton>
            </div>
            <span className="text-sm text-muted-foreground tabular-nums">
              {formatMoney(tip)}
            </span>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Promo code</p>
        {appliedPromo ? (
          <div key={appliedPromo.code} className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
            <Tag className="size-4 text-primary" />
            <span className="flex-1 text-sm font-medium">{appliedPromo.code}</span>
            <span className="text-sm text-primary tabular-nums">-{formatMoney(promoDiscount)}</span>
            <TooltipIconButton
              tooltip="Remove promo code"
              variant="ghost"
              className="size-6"
              onClick={() => setAppliedPromo(null)}
            >
              <X className="size-3.5" />
            </TooltipIconButton>
          </div>
        ) : (
          <div className="flex gap-2">
            <Input
              value={promoInput}
              onChange={(e) => setPromoInput(e.target.value)}
              placeholder="Enter code"
              className="h-9 uppercase"
              onKeyDown={(e) => e.key === "Enter" && handleApplyPromo()}
            />
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={handleApplyPromo}
              disabled={promoLoading || !promoInput.trim()}
            >
              {promoLoading ? <Loader2 className="size-4 animate-spin" /> : "Apply"}
            </Button>
          </div>
        )}
      </div>

      <Separator />

      <div className="space-y-1.5 text-sm">
        <div className="flex justify-between text-muted-foreground">
          <span>Subtotal</span>
          <span className="tabular-nums">{formatMoney(cartSubtotal)}</span>
        </div>
        {happyHourDiscount > 0 && (
          <div className="flex justify-between text-primary">
            <span>Happy hour</span>
            <span className="tabular-nums">-{formatMoney(happyHourDiscount)}</span>
          </div>
        )}
        {promoDiscount > 0 && (
          <div className="flex justify-between text-primary">
            <span>{appliedPromo?.name ?? "Promo"}</span>
            <span className="tabular-nums">-{formatMoney(promoDiscount)}</span>
          </div>
        )}
        {feeLines.map((line) => (
          <div key={line.fee.id} className="flex justify-between text-muted-foreground">
            <span>
              {line.fee.name} ({feeLabel(line.fee)})
            </span>
            <span className="tabular-nums">{formatMoney(line.amount)}</span>
          </div>
        ))}
        <div className="flex justify-between text-muted-foreground">
          <span>Tip</span>
          <AnimatedMoney value={tip} />
        </div>
        <div className="flex justify-between pt-1 text-base font-semibold">
          <span>Total</span>
          <AnimatedMoney value={total} />
        </div>
      </div>

      {lastCallActive && (
        <p className="text-center text-sm text-muted-foreground">
          Kitchen&apos;s closed for the night — thanks for being here! You can still browse your
          order history below.
        </p>
      )}

      {/* No payment step by design (ARD AD-12): the app computes what is owed
          and never collects it. Guests settle with the venue. */}
      <ConfirmDialog
        title="Place this order?"
        description={`${formatMoney(total)} total including fees and tip — the bar starts on it right away.`}
        confirmLabel={`Place order · ${formatMoney(total)}`}
        onConfirm={handleSubmit}
        trigger={
      <Button size="lg" className="h-12 w-full glow-primary" disabled={submitting || lastCallActive}>
        {submitting && <Loader2 className="size-4 animate-spin" />}
        {submitting
          ? "Sending order…"
          : lastCallActive
            ? "Last call — ordering closed"
            : `Place order · ${formatMoney(total)}`}
      </Button>
        }
      />
    </div>
  );
}

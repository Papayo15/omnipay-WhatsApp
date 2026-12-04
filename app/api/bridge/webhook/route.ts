// POST /api/bridge/webhook
//
// Receives all Bridge.xyz webhook events.
// Bridge fires events for: virtual_account.deposit_received, transfer.payment_processed,
// transfer.undeliverable, transfer.returned, kyc.approved, etc.
//
// After a successful payment:
//   1. Verifies HMAC-SHA256 signature (X-Bridge-Signature header)
//   2. Updates order state machine
//   3. Sends WhatsApp admin alert
//   4. Sends SMS receipt to sender's phone (via Twilio, if configured)
//   5. Generates signed receipt URL for the comprobante page

import { NextRequest, NextResponse }            from "next/server";
import { getRedis }                             from "@/lib/redis";
import { verifyBridgeWebhook, parseWebhookEvent } from "@/providers/bridge/webhooks";
import { mapTransferStatus }                    from "@/providers/bridge/transfers";
import { updateOrder, getOrderAsync, createOrder } from "@/lib/order-state";
import { sendAdminWhatsApp }                    from "@/lib/notify";
import { buildReceiptURL }                      from "@/lib/link";
import { sendWhatsAppMessage, sendWhatsAppTemplate, templateLanguageCode } from "@/lib/whatsapp";
import { getWaTranslator, localeFromPhone, type WaLocale } from "@/lib/wa-i18n";
import { takePendingTransfer, isWithinMessageWindow, getPhoneForEmail } from "@/lib/wa-identity";
import { beginRecipientCollection, beginRecipientCollectionB2B } from "@/lib/wa-flow";
import { getCountry }                           from "@/constants/countries";
import { getCustomer }                          from "@/providers/bridge/customers";

// Node.js runtime required — redis package uses Node TCP sockets (incompatible with Edge)
export const runtime = "nodejs";

// In-process fallback for dedup when REDIS_URL is not set (dev/local)
const processedEventIdsFallback = new Set<string>();

async function markEventProcessed(eventId: string): Promise<boolean> {
  if (process.env.REDIS_URL) {
    try {
      const redis = await getRedis();
      const result = await redis.set(`wh:${eventId}`, "1", { NX: true, EX: 86400 });
      return result === "OK"; // true = new event, false = duplicate
    } catch (e) {
      console.error("[bridge/webhook] Redis error:", (e as Error).message);
      // Redis unreachable — fall through to in-memory fallback
    }
  }

  // In-memory fallback (single instance only — acceptable in dev)
  if (processedEventIdsFallback.has(eventId)) return false;
  processedEventIdsFallback.add(eventId);
  if (processedEventIdsFallback.size > 5000) {
    const first = processedEventIdsFallback.values().next().value;
    if (first) processedEventIdsFallback.delete(first);
  }
  return true;
}

export async function POST(req: NextRequest): Promise<Response> {
  const rawBody  = await req.text();
  // Confirmado en logs reales (9 reintentos reales de Bridge sandbox, 2026-09-19): el
  // header de verdad es "x-webhook-signature", no "x-bridge-signature" como asumía este
  // código — nunca se había recibido un webhook real hasta anoche para notarlo.
  const sigHeader = req.headers.get("x-webhook-signature");

  // Verify signature
  let valid: boolean;
  try {
    valid = await verifyBridgeWebhook(rawBody, sigHeader);
  } catch (e) {
    const err = e as Error;
    console.error("[bridge/webhook] Signature config error:", err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
  if (!valid) {
    console.warn("[bridge/webhook] Invalid signature");
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event;
  try { event = parseWebhookEvent(rawBody); }
  catch { return NextResponse.json({ error: "Malformed JSON" }, { status: 400 }); }

  const { type, data } = event;
  console.log(`[bridge/webhook] event=${type} id=${event.id}`);

  // Deduplicate — Bridge may retry events on 5xx or timeout
  if (event.id) {
    const isNew = await markEventProcessed(event.id);
    if (!isNew) {
      console.log(`[bridge/webhook] duplicate event ${event.id} — skipping`);
      return NextResponse.json({ received: true });
    }
  }

  // ── KYC link events — sin manejar hasta ahora ─────────────────────────────
  // Nuestra suscripción de webhook SÍ incluye la categoría "kyc_link" (confirmado en la
  // suscripción real), pero nunca logueábamos nada de estos eventos — cero visibilidad de
  // qué manda Bridge cuando Persona termina. Solo log por ahora: confirmado con Bridge que
  // la sincronización Persona→customer record es automática (no requiere que nosotros
  // reenviemos nada), así que esto es observabilidad, no una acción pendiente.
  if (type.startsWith("kyc_link.")) {
    console.log(`[bridge/webhook] kyc_link event: ${JSON.stringify(data).slice(0, 1000)}`);
  }

  // ── RFI (Request For Information) — Bridge pide un dato más para aprobar ───
  // Antes esto solo llegaba por correo/Slack/dashboard de Bridge, sin que nos enteráramos
  // en el momento — exactamente el tipo de cosa que dejó atorado al cliente de producción
  // que encontramos hace semanas (le faltaba fecha de nacimiento/tax ID y nadie se enteró).
  // state: "on_developer" = Bridge espera que NOSOTROS le demos algo (lo que de verdad
  // necesita acción); "on_bridge" = ya se lo dimos y lo están revisando; "closed" = resuelto.
  // Por ahora: alerta inmediata al admin (para resolverlo en el dashboard de Bridge, igual
  // que ya hacíamos por correo, pero al instante) + aviso genérico al cliente por WhatsApp
  // si lo podemos ubicar — pedirle el dato exacto en el chat y mandarlo de vuelta a Bridge
  // via POST /rfis/{id}/responses es un paso futuro, no esta tanda.
  if (type.startsWith("rfi.")) {
    const rfiId       = String(data.id ?? "");
    const state        = String(data.state ?? "");
    const category     = String(data.category ?? "");
    const customerId   = String(data.customer_id ?? "");
    const deadline      = String(data.deadline ?? "");
    const items = (data.requested_items as Array<{ content?: string }> | undefined) ?? [];
    const itemsSummary  = items.map(i => i.content).filter(Boolean).join(" | ").slice(0, 300);

    console.log(`[bridge/webhook] rfi event type=${type} id=${rfiId} state=${state} customer=${customerId}`);

    if (state === "on_developer") {
      await sendAdminWhatsApp(
        `⚠️ OmniPay — Bridge pide más información (RFI)\n` +
        `Categoría: ${category}\n` +
        `Cliente: ${customerId}\n` +
        (deadline ? `Fecha límite: ${deadline}\n` : "") +
        (itemsSummary ? `Piden: ${itemsSummary}\n` : "") +
        `Resuelve en el dashboard de Bridge → Support → RFIs.`,
      );

      // Mejor esfuerzo: avisarle al cliente real que algo falta, sin pedirle el dato
      // específico todavía (eso requeriría parsear cada tipo de requested_item y mandar
      // la respuesta de vuelta a Bridge — pendiente para una próxima vuelta).
      try {
        const customer = await getCustomer(customerId);
        const waId = customer.email ? await getPhoneForEmail(customer.email) : null;
        if (waId && await isWithinMessageWindow(waId)) {
          const locale = localeFromPhone(waId);
          const t = await getWaTranslator(locale);
          await sendWhatsAppMessage(waId, t("rfi_pending_notice"));
        }
      } catch (e) {
        console.error("[bridge/webhook] rfi customer lookup failed:", (e as Error).message);
      }
    }
  }

  // ── Liquidation address drain completed ───────────────────────────────────

  if (type === "liquidation_address.drain_completed") {
    const liqAddrId = String(data.liquidation_address_id ?? data.id ?? "");
    const orderId   = String(data.developer_reference ?? "");
    const resolvedOrder = orderId.startsWith("OP-") ? orderId : null;

    if (resolvedOrder) {
      updateOrder(resolvedOrder, { status: "COMPLETED", completedAt: Date.now() });
      await handleCompletion(resolvedOrder, data);
    } else if (liqAddrId) {
      console.log(`[bridge/webhook] drain_completed for liq_addr ${liqAddrId} — no OP- reference`);
    }
  }

  // ── Transfer events ────────────────────────────────────────────────────────

  if (type.startsWith("transfer.")) {
    const transferId = String(data.id ?? "");
    const reference  = String(data.developer_reference ?? "");
    const orderId    = reference.startsWith("OP-") ? reference : null;

    if (orderId) {
      const order = await getOrderAsync(orderId);
      if (order) {
        const bridgeStatus = String(data.status ?? "") as Parameters<typeof mapTransferStatus>[0];
        const mapped = mapTransferStatus(bridgeStatus);

        if (mapped === "COMPLETED") {
          updateOrder(orderId, {
            status:      "COMPLETED",
            transferId,
            completedAt: Date.now(),
          });
          await handleCompletion(orderId, data);
        } else if (mapped === "FAILED") {
          updateOrder(orderId, {
            status:       "FAILED",
            errorMessage: String(data.failure_reason ?? type),
          });
          await sendAdminWhatsApp(
            `🚨 OmniPay — Transfer FALLIDA\n` +
            `Orden: ${orderId}\n` +
            `Receptor: ${order?.recipientName ?? "?"} · ${order?.destinationCountry ?? "?"}\n` +
            `Monto: $${order?.amount?.toFixed(2) ?? "?"} USD\n` +
            `Motivo: ${data.failure_reason ?? type}`,
          );
        } else if (mapped === "PROCESSING") {
          updateOrder(orderId, { status: "PROCESSING_ONCHAIN" });
        }
      }
    }
  }

  // ── Virtual Account deposit received ──────────────────────────────────────

  if (type === "virtual_account.deposit_received") {
    const vaId      = String(data.virtual_account_id ?? data.id ?? "");
    const reference = String(data.developer_reference ?? "");

    // Case 1: active OP- order exists → first-time deposit, advance state.
    // No email aquí — Bridge ya le manda su propio correo de confirmación de depósito al
    // remitente directamente. Mandar el nuestro además era correo duplicado y gastaba cupo
    // de Resend en algo que Bridge ya cubre; Resend queda solo para el código OTP de
    // verificación de correo (app/api/whatsapp/webhook/route.ts, requestEmailOtp).
    if (reference.startsWith("OP-")) {
      const order = await getOrderAsync(reference);
      if (order && order.status === "PENDING_PAYIN") {
        updateOrder(reference, { status: "LIQUIDATING_FIAT" });
      }
    }

    // Case 2: "Efecto Memoria" — recurring / unsolicited deposit
    // Sender transferred directly from their bank without going through OmniPay.
    // Auto-create a tracking order so the payment is processed correctly.
    else if (vaId && process.env.REDIS_URL) {
      try {
        const redis   = await getRedis();
        const metaStr = await redis.get(`va:${vaId}`);
        if (metaStr) {
          const vaMeta = JSON.parse(metaStr) as {
            liq_addr_id:         string;
            destination_country: string;
            target_currency:     string;
            source_currency:     string;
          };
          const newOrderId = `OP-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          createOrder(newOrderId, {
            orderType:          "p2p",
            destinationCountry: vaMeta.destination_country,
            targetCurrency:     vaMeta.target_currency,
            recipientName:      "OmniPay Transfer",  // no name stored — privacy policy
            recipientAccount:   vaMeta.liq_addr_id,
            payInProvider:      "bridge-va",
            payOutProvider:     "bridge-liq",
          });
          updateOrder(newOrderId, { status: "LIQUIDATING_FIAT" });
          await sendAdminWhatsApp(
            `🔄 OmniPay — Depósito recurrente (Efecto Memoria)\n` +
            `VA: ${vaId}\n` +
            `Orden auto-creada: ${newOrderId}\n` +
            `País: ${vaMeta.destination_country} · ${vaMeta.target_currency}`,
          );
          console.log(`[bridge/webhook] Efecto Memoria: auto-order ${newOrderId} for VA ${vaId}`);
        } else {
          console.warn(`[bridge/webhook] deposit_received VA ${vaId} — no Redis metadata found`);
        }
      } catch (e) {
        console.error("[bridge/webhook] Efecto Memoria Redis lookup failed:", (e as Error).message);
      }
    }
  }

  // ── Customer status updated ───────────────────────────────────────────────
  // Bridge sends customer.updated.status_transitioned on any status change.
  // customer.updated fires on non-status field updates; handle both to be safe.
  // deposits_restricted: inbound blocked, outbound allowed (Bridge RFI) — Sept 17, 2026 deadline.
  if (type === "customer.updated.status_transitioned" || type === "customer.updated") {
    const customerId = String(data.id ?? "");
    const status     = String(data.status ?? "");
    const email      = String(data.email ?? "");

    console.log(`[bridge/webhook] customer.updated id=${customerId} status=${status}`);

    if (status === "deposits_restricted") {
      await sendAdminWhatsApp(
        `⚠️ OmniPay — Cliente con depósitos restringidos\n` +
        `ID: ${customerId}\n` +
        (email ? `Email: ${email}\n` : "") +
        `Nuevos depósitos serán auto-devueltos. Puede seguir retirando fondos existentes.`,
      );
    } else if (status === "paused") {
      await sendAdminWhatsApp(
        `⏸️ OmniPay — Cuenta pausada por Bridge\n` +
        `ID: ${customerId}\n` +
        (email ? `Email: ${email}\n` : "") +
        `Cuenta bajo revisión temporal por Bridge.`,
      );
    } else if (status === "offboarded") {
      await sendAdminWhatsApp(
        `🚫 OmniPay — Cliente dado de baja por Bridge\n` +
        `ID: ${customerId}\n` +
        (email ? `Email: ${email}\n` : "") +
        `Cuenta permanentemente cerrada.`,
      );
    } else if ((status === "active" || status === "approved") && email) {
      // (El "spei/pix/cop se quedan en incomplete" ya se resuelve en app/api/bridge/send —
      // mismo simulate_kyc_approval que YA usaban checkout/pay/b2b/invite, justo antes de
      // mover el dinero. No repetido aquí — no vale la pena un segundo camino para lo mismo.)
      // Módulo 2 — proactive WhatsApp confirmation once Bridge approves a customer that
      // came from the WhatsApp bot's KYC link. Only fires if we have a pending transfer
      // for this email (set in app/api/whatsapp/webhook/route.ts when the kyc_needed
      // message was sent) — silently no-ops for customers that didn't come from WhatsApp,
      // or if the pending window (23h59m, see lib/wa-identity.ts) already expired.
      try {
        // GETDEL atómico — no GET + DEL por separado. Bridge dispara customer.updated
        // varias veces EN PARALELO (no una tras otra) durante la misma aprobación; con
        // GET+DEL, dos invocaciones concurrentes podían leer "pending" != null antes de que
        // cualquiera lo borrara, y las dos mandaban el aviso (confirmado en vivo: llegó 3
        // veces seguidas sin que el usuario hiciera nada). Con GETDEL solo una invocación
        // puede "ganar" el valor.
        const pending = await takePendingTransfer(email);
        if (pending) {
          const locale = (pending.locale as WaLocale) ?? "en";
          const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://omnipay.solutions";
          const destCurrency = getCountry(pending.country)?.currency ?? pending.country;
          const link = `${appUrl}/enviar?email=${encodeURIComponent(email)}&currency=${pending.currency}&country=${pending.country}&amount=${pending.amount}`;
          // Business-initiated — Bridge fires this whenever it fires. Si el usuario sigue
          // dentro de su ventana de servicio de 24h (nos escribió hace poco, ej. aprobación
          // en 5 min mientras seguía en el chat), retomamos el chat mismo — mismo flujo que
          // un usuario ya aprobado (pide nombre del destinatario ahí, no un link a /enviar).
          // Si ya pasaron las 24h, la plantilla aprobada (kyc_approved_notification) es
          // obligatoria — texto libre fallaría en silencio, y el link a /enviar precargado
          // sigue siendo el fallback (cambiar esto requiere reaprobar la plantilla en Meta).
          if (await isWithinMessageWindow(pending.waId)) {
            const t = await getWaTranslator(locale);
            // La notificación "amount/currency/country/link" es la MISMA plantilla/texto
            // libre para ambos casos (P2P y B2B) — no hay una plantilla aprobada por Meta
            // específica para B2B todavía, y el texto genérico ("ya puedes completar tu
            // envío") funciona igual para una empresa. Lo que sí cambia es a qué flujo de
            // chat se reanuda después.
            await sendWhatsAppMessage(pending.waId, t("kyc_approved_notification", {
              amount: pending.amount, currency: pending.currency, country: destCurrency, link,
            }));
            if (pending.isB2B && pending.businessName) {
              await beginRecipientCollectionB2B(
                pending.waId, locale, t, pending.amount, pending.currency, pending.country, email, pending.businessName,
              );
            } else {
              await beginRecipientCollection(
                pending.waId, locale, t, pending.amount, pending.currency, pending.country, email,
              );
            }
          } else {
            await sendWhatsAppTemplate(pending.waId, "kyc_approved_notification", templateLanguageCode(locale), [
              String(pending.amount), pending.currency, destCurrency, link,
            ]);
          }
        }
      } catch (e) {
        console.error("[bridge/webhook] WhatsApp approval notification failed:", (e as Error).message);
      }
    }
  }

  return NextResponse.json({ received: true });
}

// ── Helpers ────────────────────────────────────────────────────────────────

export async function handleCompletion(orderId: string, data: Record<string, unknown>) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://omnipay.solutions";
  const secret = process.env.LINK_SECRET ?? "";
  // getOrderAsync falls back to Redis — works across Vercel instances
  const order  = await getOrderAsync(orderId);

  // Build signed receipt URL
  let receiptUrl = `${appUrl}/resultado?order_id=${orderId}`;
  try {
    const receipt = await buildReceiptURL(
      {
        id:  orderId,
        a:   Number(data.amount ?? 0),
        c:   String(data.currency ?? "USD").toUpperCase(),
        n:   order?.recipientName ?? "OmniPay Transfer",
        ts:  Date.now(),
        tt:  order?.orderType === "b2b-bridge" ? "bridge-b2b" : "bridge",
      },
      appUrl,
      secret,
    );
    receiptUrl = receipt;
  } catch { /* use fallback URL */ }

  // WhatsApp admin alert
  const destAmount = (data as { receipt?: { destination_amount?: string; destination_currency?: string } })
    ?.receipt?.destination_amount;
  const destCurrency = (data as { receipt?: { destination_currency?: string } })?.receipt?.destination_currency;

  const tipoLabel = order?.orderType === "b2b-bridge" ? "B2B Wire" : "P2P";
  const fechaHora = new Date(order?.completedAt ?? Date.now())
    .toLocaleString("es-MX", { timeZone: "America/Mexico_City", hour12: false });
  await sendAdminWhatsApp(
    `✅ OmniPay — Pago COMPLETADO [${tipoLabel}]\n` +
    `Orden: ${orderId}\n` +
    `Fecha: ${fechaHora}\n` +
    (order?.recipientEmail ? `Receptor: ${order.recipientEmail} · ${order?.destinationCountry ?? "?"}\n` : `País: ${order?.destinationCountry ?? "?"}\n`) +
    (order?.amount    ? `Depositó: $${order.amount.toFixed(2)} USD\n`                                                              : "") +
    (destAmount       ? `Recibió: ${Number(destAmount).toLocaleString("es-MX")} ${(destCurrency ?? "").toUpperCase()}\n`          : "") +
    (order?.senderEmail ? `Emisor: ${order.senderEmail}\n`                                                                        : "") +
    `Comprobante: ${receiptUrl}`,
  );

  // Sin correo de "pago completado" aquí — Bridge ya le manda al cliente su propio
  // comprobante de la transferencia directamente. El nuestro era correo duplicado sobre
  // algo que Bridge ya cubre; Resend queda solo para el código OTP de verificación de
  // correo (app/api/whatsapp/webhook/route.ts, requestEmailOtp).

  // Módulo 3 — referral code IS the referrer's waId (see lib/referral.ts) — direct lookup,
  // no referral table. Fires once, when the REFERRED sender's transfer completes.
  if (order?.referralCode) {
    try {
      const referrerLocale = localeFromPhone(order.referralCode);
      // Igual que el aviso de KYC arriba: texto libre si el referidor sigue dentro de su
      // ventana de 24h, plantilla aprobada si no (la recompensa puede llegar días después).
      if (await isWithinMessageWindow(order.referralCode)) {
        const tw = await getWaTranslator(referrerLocale);
        await sendWhatsAppMessage(order.referralCode, tw("referral_reward"));
      } else {
        await sendWhatsAppTemplate(order.referralCode, "referral_reward", templateLanguageCode(referrerLocale));
      }
    } catch (e) {
      console.error("[bridge/webhook] Referral reward notification failed:", (e as Error).message);
    }
  }
}

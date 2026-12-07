import { NextResponse } from "next/server";
import { botPackageSchema, isFromBot, saveBotPackage } from "@/lib/bot-lvt";
import { unreadableParts } from "@/lib/schemas/bot-lvt";

const MAX_BYTES = 1024 * 1024;

/** Recebe os dados da família enviados pelo bot do Discord. A assinatura (LVT_CHAVE) faz o papel do login. */
export async function POST(request: Request) {
  const key = process.env.LVT_CHAVE?.trim();
  if (!key) return NextResponse.json({ error: "LVT_CHAVE não configurada" }, { status: 503 });
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return NextResponse.json({ error: "Envio grande demais" }, { status: 413 });

  // a assinatura é sobre o corpo cru, antes de converter o JSON
  const body = new Uint8Array(await request.arrayBuffer());
  if (!isFromBot(key, request.headers.get("x-lvt-timestamp"), request.headers.get("x-lvt-assinatura"), body)) {
    return NextResponse.json({ error: "Assinatura inválida" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const parsed = botPackageSchema.safeParse(json);
  if (!parsed.success) {
    console.error("Envio do bot LVT em formato inesperado:", parsed.error.issues.map((i) => i.path.join(".")).join(", "));
    return NextResponse.json({ error: "Formato inesperado" }, { status: 400 });
  }

  const unreadable = unreadableParts(parsed.data.dados);
  if (unreadable.length) console.error("Bot LVT mudou o formato destas partes (não aparecem no painel):", unreadable.join(", "));

  await saveBotPackage(parsed.data);
  return new Response(null, { status: 204 });
}

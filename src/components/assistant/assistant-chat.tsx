"use client";

/* eslint-disable @next/next/no-img-element -- prévia de imagens privadas */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { AiChatIcon, CheckIcon, ImagePlusIcon, Loader2Icon, SendIcon, Trash2Icon, XIcon } from "@/components/icons";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { confirmAssistantAction } from "@/lib/ai/actions";
import type { PendingAction } from "@/lib/ai/action-keys";
import type { CardOutcome, ChatAttachment } from "@/lib/ai/assistant";
import { MAX_IMAGE_BYTES, uploadUrl } from "@/lib/images";
import { sendFile } from "@/lib/upload-client";
import { cn } from "@/lib/utils";
import { SpotPicker } from "./spot-picker";

type CardState = { status: "aberto" | "salvando" | "feito" | "cancelado"; error?: string; message?: string; href?: string; spot?: { x: number; y: number } };
type Msg = { role: "user" | "assistant"; content: string; pending?: PendingAction[]; model?: string | null; error?: boolean; attachments?: ChatAttachment[] };

const STORAGE_KEY = "leviata-assistente";
const MAX_ATTACHMENTS = 8;
const OUTCOME = { aberto: "aguardando", salvando: "aguardando", feito: "confirmado", cancelado: "cancelado" } as const satisfies Record<CardState["status"], CardOutcome["status"]>;

function load(): { messages: Msg[]; cards: Record<string, CardState> } {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { messages: Msg[]; cards: Record<string, CardState> };
      // a página recarregou no meio de um "Confirmar": não dá para saber se salvou
      for (const c of Object.values(saved.cards)) if (c.status === "salvando") Object.assign(c, { status: "aberto", error: "A página recarregou antes da resposta. Confira se já foi salvo antes de confirmar de novo." });
      return saved;
    }
  } catch {
    /* sem storage: começa vazio */
  }
  return { messages: [], cards: {} };
}

/** Ponto do mapa: o que o membro clicou ou o que o assistente sugeriu. */
function spotOf(action: PendingAction, state: CardState) {
  if (state.spot) return state.spot;
  const { x, y } = action.fields;
  return x && y ? { x: Number(x), y: Number(y) } : null;
}

function ActionCard({ action, state, onConfirm, onCancel, onSpot }: { action: PendingAction; state: CardState; onConfirm: () => void; onCancel: () => void; onSpot: (s: { x: number; y: number }) => void }) {
  const [first, ...rest] = action.lines;
  const open = state.status === "aberto" || state.status === "salvando";
  const spot = action.pick ? spotOf(action, state) : null;
  return (
    <div data-testid="assistant-action" className={cn("flex flex-col gap-3 rounded-md border bg-grey-800 p-4", action.danger ? "border-danger-base/60" : "border-cyan-mid/40")}>
      <div className="flex max-h-80 flex-col gap-1 overflow-y-auto wrap-anywhere">
        <span className={cn("type-label", action.danger ? "text-danger-light" : "text-cyan-light")}>{action.title}</span>
        {first && <p className="text-base font-bold text-grey-100">{first}</p>}
        {rest.map((l, i) => (
          <p key={i} className="text-sm whitespace-pre-line text-grey-300">
            {l}
          </p>
        ))}
      </div>
      {open && action.pick && <SpotPicker map={action.pick} value={spot} onChange={onSpot} />}
      {state.status === "feito" ? (
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-success">
          <CheckIcon className="size-4" /> {state.message ?? "Feito"}
          {state.href && (
            <Link href={state.href} className="inline-flex min-h-8 items-center px-1 text-cyan-light underline underline-offset-4">
              Abrir
            </Link>
          )}
        </p>
      ) : state.status === "cancelado" ? (
        <p className="text-sm text-muted-foreground">Cancelado</p>
      ) : (
        <>
          {state.error && <p className="text-sm text-danger-light">{state.error}</p>}
          <div className="flex gap-2">
            <Button size="sm" variant={action.danger ? "destructive" : "default"} onClick={onConfirm} disabled={state.status === "salvando" || Boolean(action.pick && !spot)}>
              {state.status === "salvando" ? <Loader2Icon className="animate-spin" /> : <CheckIcon />} Confirmar
            </Button>
            <Button size="sm" variant="ghost" onClick={onCancel} disabled={state.status === "salvando"}>
              Cancelar
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function Thumbs({ items, onRemove }: { items: ChatAttachment[]; onRemove?: (id: string) => void }) {
  return (
    <ul className="flex flex-wrap gap-2 py-1">
      {items.map((a) => (
        <li key={a.id} className="relative">
          <img src={uploadUrl(a.id)} alt={a.name} className="size-16 rounded-md object-cover" />
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(a.id)}
              aria-label={`Remover ${a.name}`}
              className="absolute -top-2 -right-2 flex size-7 items-center justify-center rounded-full bg-grey-950 text-grey-100 hover:bg-danger-base"
            >
              <XIcon className="size-4" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Botão flutuante + painel lateral do assistente de IA. */
export function AssistantChat({ enabled, suggestions }: { enabled: boolean; suggestions: string[] }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [uploading, setUploading] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const pathname = usePathname();
  const router = useRouter();
  const endRef = useRef<HTMLDivElement>(null);
  const restored = useRef(false);

  // conversa guardada só nesta aba (some ao fechar o navegador)
  useEffect(() => {
    const saved = load();
    setMessages(saved.messages);
    setCards(saved.cards);
    restored.current = true;
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ messages: messages.slice(-40), cards }));
    } catch {
      /* ignora */
    }
  }, [messages, cards]);
  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, loading, open]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || loading || uploading) return;
    const next: Msg[] = [...messages, { role: "user", content, ...(attachments.length && { attachments }) }];
    // o modelo só recebe o texto da conversa: conta também o que foi confirmado ou cancelado
    const outcomes: CardOutcome[] = messages
      .flatMap((m) => m.pending ?? [])
      .slice(-20)
      .map((p) => ({ title: `${p.title}: ${p.lines[0] ?? ""}`.slice(0, 200), status: OUTCOME[cards[p.id]?.status ?? "aberto"] }));
    setMessages(next);
    setInput("");
    setAttachments([]);
    setLoading(true);
    try {
      const res = await fetch("/api/assistente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          page: pathname,
          cards: outcomes,
          messages: next
            .filter((m) => !m.error)
            .slice(-20)
            .map(({ role, content, attachments }) => ({ role, content: content.slice(0, 8000), attachments })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "O assistente não respondeu");
      setMessages((m) => [...m, { role: "assistant", content: data.reply, pending: data.pending, model: data.model }]);
    } catch (err) {
      setMessages((m) => [...m, { role: "assistant", content: err instanceof Error ? err.message : "Falha no assistente", error: true }]);
    } finally {
      setLoading(false);
    }
  }

  async function confirm(p: PendingAction) {
    const spot = p.pick ? spotOf(p, cards[p.id] ?? { status: "aberto" }) : null;
    const set = (state: CardState) => setCards((c) => ({ ...c, [p.id]: { ...state, spot: spot ?? undefined } }));
    set({ status: "salvando" });
    try {
      const r = await confirmAssistantAction(p.action, spot ? { ...p.fields, x: String(spot.x), y: String(spot.y) } : p.fields, p.target);
      if (!r.ok) return set({ status: "aberto", error: r.error });
      set({ status: "feito", message: r.message, href: r.href });
      if (r.message) toast.success(r.message);
      router.refresh();
    } catch {
      set({ status: "aberto", error: "Não deu para confirmar. Confira se já foi salvo e tente de novo." });
    }
  }

  /** Cartões que dá para confirmar juntos: os que apagam algo ou pedem um ponto no mapa são um a um. */
  const batch = (list: PendingAction[]) => list.filter((p) => !p.danger && !p.pick && (cards[p.id]?.status ?? "aberto") === "aberto");

  async function confirmAll(list: PendingAction[]) {
    for (const p of list) await confirm(p);
  }

  async function attach(files: File[]) {
    const room = MAX_ATTACHMENTS - attachments.length;
    if (files.length > room) toast.error(`Máximo de ${MAX_ATTACHMENTS} imagens por mensagem`);
    for (const file of files.slice(0, room)) {
      if (file.size > MAX_IMAGE_BYTES) {
        toast.error(`${file.name}: imagem muito grande (máximo 8 MB)`);
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const [{ id, name }, size] = await Promise.all([sendFile(file), createImageBitmap(file).catch(() => null)]);
        setAttachments((a) => [...a, { id, name, width: size?.width ?? 0, height: size?.height ?? 0 }]);
      } catch (err) {
        toast.error(`${file.name}: ${err instanceof Error ? err.message : "falha no upload"}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  function clear() {
    setMessages([]);
    setCards({});
  }

  const lastModel = [...messages].reverse().find((m) => m.model)?.model;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button size="lg" className="fixed right-5 bottom-5 z-40 rounded-full shadow-[0_8px_28px_-6px_rgba(6,212,236,0.55)] max-sm:size-14 max-sm:p-0" aria-label="Abrir o assistente">
            <AiChatIcon className="size-5" />
            <span className="max-sm:sr-only">Assistente</span>
          </Button>
        }
      />
      <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md" data-testid="assistant-panel">
        <SheetHeader className="border-b border-border px-5 py-4">
          <SheetTitle className="flex items-center gap-2">
            <AiChatIcon className="size-5 text-cyan-light" /> Assistente
          </SheetTitle>
          <SheetDescription>Consulta, cria, edita e apaga o que o seu cargo permite. Nada muda antes de você confirmar.</SheetDescription>
        </SheetHeader>

        <div
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4"
          aria-live="polite"
          // abriu um link do painel: fecha o chat para não cobrir a página (a conversa continua guardada)
          onClick={(e) => {
            if (!e.ctrlKey && !e.metaKey && (e.target as HTMLElement).closest('a[href^="/"]')) setOpen(false);
          }}
        >
          {!enabled ? (
            <p className="rounded-md bg-warning-low px-4 py-3 text-sm text-warning">O assistente ainda não foi configurado. Avise a liderança.</p>
          ) : messages.length === 0 ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">Pergunte qualquer coisa do painel ou peça para fazer algo. Exemplos:</p>
              <div className="flex flex-col gap-2">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="min-h-10 rounded-md bg-grey-800 px-3 py-2 text-left text-sm text-grey-200 transition-colors hover:bg-grey-700"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, i) => (
              <div key={i} className={cn("flex flex-col gap-2", m.role === "user" ? "items-end" : "items-start")} data-testid={`assistant-msg-${m.role}`}>
                <div
                  className={cn(
                    "max-w-[90%] rounded-2xl px-4 py-2.5 text-sm wrap-anywhere",
                    m.role === "user" ? "rounded-br-sm bg-primary text-primary-foreground" : m.error ? "bg-danger-low text-danger-light" : "rounded-bl-sm bg-grey-800 text-grey-100",
                  )}
                >
                  {m.role === "assistant" && !m.error ? <Markdown images={false} className="text-sm [&_p]:my-1">{m.content}</Markdown> : <p className="whitespace-pre-wrap">{m.content}</p>}
                  {m.attachments && <Thumbs items={m.attachments} />}
                </div>
                {m.pending?.map((p) => (
                  <div key={p.id} className="w-full">
                    <ActionCard
                      action={p}
                      state={cards[p.id] ?? { status: "aberto" }}
                      onConfirm={() => confirm(p)}
                      onCancel={() => setCards((c) => ({ ...c, [p.id]: { status: "cancelado" } }))}
                      onSpot={(spot) => setCards((c) => ({ ...c, [p.id]: { ...(c[p.id] ?? { status: "aberto" }), spot } }))}
                    />
                  </div>
                ))}
                {m.pending && batch(m.pending).length > 1 && (
                  <Button size="sm" variant="secondary" onClick={() => confirmAll(batch(m.pending!))} disabled={m.pending.some((p) => cards[p.id]?.status === "salvando")}>
                    <CheckIcon /> Confirmar todos ({batch(m.pending).length})
                  </Button>
                )}
              </div>
            ))
          )}
          {loading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" /> Pensando…
            </p>
          )}
          <div ref={endRef} />
        </div>

        <form
          className="flex flex-col gap-2 border-t border-border px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          {(attachments.length > 0 || uploading > 0) && (
            <div className="flex flex-wrap items-center gap-2">
              <Thumbs items={attachments} onRemove={(id) => setAttachments((a) => a.filter((x) => x.id !== id))} />
              {uploading > 0 && (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2Icon className="size-4 animate-spin" /> Enviando imagem…
                </span>
              )}
            </div>
          )}
          <div className="flex items-end gap-2">
            <Button type="button" variant="ghost" size="icon-lg" disabled={!enabled || uploading > 0} aria-label="Anexar imagem" onClick={() => fileRef.current?.click()}>
              <ImagePlusIcon />
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-label="Imagens para o assistente"
              onChange={(e) => {
                void attach(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
                if (!files.length) return;
                e.preventDefault();
                void attach(files);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
              rows={2}
              maxLength={2000}
              disabled={!enabled}
              aria-label="Mensagem para o assistente"
              placeholder="Pergunte ou peça algo…"
              className="min-h-12 flex-1 resize-none rounded-md bg-input px-3 py-2.5 text-base text-grey-100 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <Button type="submit" size="icon-lg" disabled={!enabled || loading || uploading > 0 || !input.trim()} aria-label="Enviar">
              <SendIcon />
            </Button>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{lastModel ? `IA grátis · ${lastModel}` : "IA grátis · pode errar, confira antes de confirmar"}</span>
            {messages.length > 0 && (
              <button type="button" onClick={clear} className="inline-flex min-h-8 items-center gap-1 rounded px-1.5 hover:text-grey-200">
                <Trash2Icon className="size-3.5" /> Limpar conversa
              </button>
            )}
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}


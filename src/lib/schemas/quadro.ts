import { z } from "zod";
import { BOARD_KIND } from "@/lib/board";

const str = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === "string" ? v : undefined;
};

/** Id de cartão do quadro: "<tipo>:<id>" com um tipo conhecido. */
export const boardNodeIdSchema = z
  .string()
  .max(80)
  .refine((v) => /^[a-z]+:[A-Za-z0-9_-]+$/.test(v) && v.slice(0, v.indexOf(":")) in BOARD_KIND, "Cartão inválido");

const coord = z.number().finite().min(-100_000).max(100_000);
export const boardPointSchema = z.object({ x: coord, y: coord });

export const boardMovesSchema = z
  .array(z.object({ id: boardNodeIdSchema, x: coord, y: coord }))
  .min(1)
  .max(500);

export const boardNoteSchema = z.object({
  text: z.string().trim().min(3, "Escreva a pista (pelo menos 3 letras)").max(1000, "A pista pode ter até 1000 caracteres"),
});
export const parseBoardNoteForm = (fd: FormData) => boardNoteSchema.parse({ text: str(fd, "text") ?? "" });

export const boardLinkSchema = z
  .object({
    toId: boardNodeIdSchema.or(z.literal("").transform(() => null)),
    label: z.string().trim().max(80, "A legenda pode ter até 80 caracteres").transform((v) => v || null),
  })
  .refine((v) => v.toId !== null, { message: "Escolha o cartão do outro lado do barbante", path: ["toId"] });
export const parseBoardLinkForm = (fd: FormData) => {
  const data = boardLinkSchema.parse({ toId: str(fd, "toId") ?? "", label: str(fd, "label") ?? "" });
  return { toId: data.toId as string, label: data.label };
};

import { z } from "zod";
import { optionalText } from "@/lib/schemas/content";

const str = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === "string" ? v : undefined;
};

/** Os dois mapas do setor (o valor do enum e a chave de permissão de cada um). */
export const PROPULSION_MAPS = {
  MODULACAO: { perm: "modulacao", path: "/propulsao/modulacao" },
  TATICO: { perm: "tatico", path: "/propulsao/mapa-tatico" },
} as const;
export type PropulsionMapKey = keyof typeof PROPULSION_MAPS;

export const TACTICAL_KINDS = ["FUGA", "BECO", "PISTA", "OUTRO"] as const;

const position = {
  x: z.coerce.number({ error: "Posição inválida" }).finite().min(0, "Fora do mapa"),
  y: z.coerce.number({ error: "Posição inválida" }).finite().min(0, "Fora do mapa"),
  imageIds: z.array(z.string()).max(6, "Máximo de 6 fotos"),
};

/** Região do mapa de modulação: nome do lugar + nome da call na rádio + foto. */
export const regionPinSchema = z.object({
  title: z.string().trim().min(2, "Nome da região muito curto").max(80),
  callName: z.string().trim().min(1, "Informe o nome da call usado na rádio").max(60),
  notes: optionalText(2000),
  ...position,
});

/** Marcação do mapa tático: ponto de fuga, beco, pista de corrida… */
export const tacticalPinSchema = z.object({
  title: z.string().trim().min(2, "Nome muito curto").max(80),
  kind: z.enum(TACTICAL_KINDS, { error: "Tipo inválido" }),
  notes: optionalText(4000),
  ...position,
});

export function parsePropulsionPinForm(map: PropulsionMapKey, fd: FormData) {
  const base = {
    title: str(fd, "title"),
    notes: str(fd, "notes"),
    x: str(fd, "x"),
    y: str(fd, "y"),
    imageIds: fd.getAll("imageIds").map(String).filter(Boolean),
  };
  if (map === "MODULACAO") {
    const d = regionPinSchema.parse({ ...base, callName: str(fd, "callName") ?? "" });
    return { ...d, kind: "REGIAO" as const };
  }
  const d = tacticalPinSchema.parse({ ...base, kind: str(fd, "kind") ?? "OUTRO" });
  return { ...d, callName: null };
}

// ---------------- Pilotos ----------------
export const pilotProfileSchema = z.object({
  role: z.enum(["P1", "P2"], { error: "Função inválida" }).nullable(),
  strengths: optionalText(2000),
  difficulties: optionalText(2000),
  focus: optionalText(2000),
});

export function parsePilotProfileForm(fd: FormData) {
  return pilotProfileSchema.parse({
    role: str(fd, "role") || null,
    strengths: str(fd, "strengths"),
    difficulties: str(fd, "difficulties"),
    focus: str(fd, "focus"),
  });
}

export const pilotFeedbackSchema = z.object({
  text: z.string().trim().min(3, "Escreva o feedback").max(4000),
});

export function parsePilotFeedbackForm(fd: FormData) {
  return pilotFeedbackSchema.parse({ text: str(fd, "text") ?? "" });
}

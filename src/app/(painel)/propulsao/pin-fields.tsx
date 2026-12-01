import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, NativeSelect } from "@/components/forms/fields";
import { ImageInput } from "@/components/forms/image-input";
import { TACTICAL_KIND } from "@/lib/labels";
import type { PropulsionKind } from "@/generated/prisma/client";

export type PropulsionPinData = {
  id: string;
  title: string;
  kind: PropulsionKind;
  callName: string | null;
  notes: string | null;
  x: number;
  y: number;
  imageIds: string[];
};

export function PropulsionPinFields({ variant, pin, x, y }: { variant: "MODULACAO" | "TATICO"; pin?: PropulsionPinData; x: number; y: number }) {
  return (
    <div className="flex flex-col gap-4">
      <input type="hidden" name="x" value={Math.round(x)} />
      <input type="hidden" name="y" value={Math.round(y)} />
      {variant === "MODULACAO" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Região" htmlFor="pp-title">
            <Input id="pp-title" name="title" required defaultValue={pin?.title} placeholder="Ex.: Praça do cubo" autoComplete="off" />
          </Field>
          <Field label="Call na rádio" htmlFor="pp-call" hint="Como a região é chamada na modulação">
            <Input id="pp-call" name="callName" required defaultValue={pin?.callName ?? ""} placeholder="Ex.: Cubo" autoComplete="off" spellCheck={false} />
          </Field>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
          <Field label="Nome" htmlFor="pp-title">
            <Input id="pp-title" name="title" required defaultValue={pin?.title} placeholder="Ex.: Beco atrás do mercado" autoComplete="off" />
          </Field>
          <Field label="Tipo" htmlFor="pp-kind">
            <NativeSelect id="pp-kind" name="kind" defaultValue={pin && pin.kind !== "REGIAO" ? pin.kind : "FUGA"}>
              {Object.entries(TACTICAL_KIND).map(([v, { label }]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      )}
      <Field label="Observações" htmlFor="pp-notes">
        <Textarea
          id="pp-notes"
          name="notes"
          rows={3}
          defaultValue={pin?.notes ?? ""}
          placeholder={variant === "MODULACAO" ? "Pontos de referência, como reconhecer…" : "Por onde entrar, onde despistar, cuidados…"}
        />
      </Field>
      <Field label={variant === "MODULACAO" ? "Foto do local" : "Fotos"}>
        <ImageInput name="imageIds" multiple max={6} defaultIds={pin?.imageIds ?? []} label="Adicionar foto" />
      </Field>
    </div>
  );
}

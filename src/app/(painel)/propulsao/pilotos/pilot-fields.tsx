import { Textarea } from "@/components/ui/textarea";
import { Field, NativeSelect } from "@/components/forms/fields";
import { PILOT_ROLE } from "@/lib/labels";
import type { PilotProfile } from "@/generated/prisma/client";

/** Campos da ficha do piloto. Na criação, `members` traz quem pode ganhar ficha. */
export function PilotFields({ profile, members }: { profile?: PilotProfile; members?: { id: string; rpName: string }[] }) {
  return (
    <>
      {members && (
        <Field label="Piloto" htmlFor="pf-member">
          <NativeSelect id="pf-member" name="memberId" required defaultValue="">
            <option value="" disabled>
              Escolha o membro
            </option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.rpName}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      <Field label="Função" htmlFor="pf-role">
        <NativeSelect id="pf-role" name="role" defaultValue={profile?.role ?? ""}>
          <option value="">Ainda não definida</option>
          {Object.entries(PILOT_ROLE).map(([v, r]) => (
            <option key={v} value={v}>
              {`${r.label} · ${r.description}`}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Pontos fortes" htmlFor="pf-strengths">
        <Textarea id="pf-strengths" name="strengths" rows={3} defaultValue={profile?.strengths ?? ""} placeholder="Ex.: curva fechada, fuga em beco, calma na rádio…" />
      </Field>
      <Field label="Dificuldades" htmlFor="pf-difficulties">
        <Textarea id="pf-difficulties" name="difficulties" rows={3} defaultValue={profile?.difficulties ?? ""} placeholder="Ex.: perde o carro na reta, demora a passar a call…" />
      </Field>
      <Field label="Foco dos treinos" htmlFor="pf-focus">
        <Textarea id="pf-focus" name="focus" rows={2} defaultValue={profile?.focus ?? ""} placeholder="Ex.: treinar fuga pelo porto, decorar as calls do centro…" />
      </Field>
    </>
  );
}

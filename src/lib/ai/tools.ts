import "server-only";
import { z } from "zod";
import type { Viewer } from "@/lib/session";
import { CITY_TOOLS } from "./catalog/cidade";
import { COMMS_TOOLS } from "./catalog/comunicacao";
import { ECONOMY_TOOLS } from "./catalog/economia";
import { FAC_TOOLS } from "./catalog/fac";
import { OPS_TOOLS } from "./catalog/operacoes";
import { ASSISTANT_AREAS, type AssistantArea } from "./guide";
import { canUse, type AssistantTool } from "./kit";
import type { ToolSpec } from "./providers";

export type { AssistantTool } from "./kit";

/** Tudo que o assistente sabe fazer. Ação nova no painel = ferramenta nova no catálogo da área + linha em `actions.ts`. */
export const TOOLS: AssistantTool[] = [...FAC_TOOLS, ...OPS_TOOLS, ...ECONOMY_TOOLS, ...CITY_TOOLS, ...COMMS_TOOLS];

/** Ferramentas que este membro pode usar. */
export function toolsFor(viewer: Pick<Viewer, "can">) {
  return TOOLS.filter((t) => canUse(viewer, t.perm));
}

/** Áreas com pelo menos uma ferramenta liberada, na ordem do guia. */
export function areasOf(tools: AssistantTool[]) {
  return ASSISTANT_AREAS.filter((a) => tools.some((t) => t.area === a));
}

export const OPEN_AREAS = "abrir_areas";
/** Ferramenta que libera as das outras áreas no meio da conversa. */
export function openAreasSpec(areas: readonly AssistantArea[]): ToolSpec {
  return {
    type: "function",
    function: {
      name: OPEN_AREAS,
      description: "Libera as ferramentas (consultar e fazer) de outras áreas do painel. Chame quando a ferramenta de que precisa não está na lista.",
      parameters: { type: "object", properties: { areas: { type: "array", items: { type: "string", enum: [...areas] } } }, required: ["areas"], additionalProperties: false },
    },
  };
}

export function toolSpecs(tools: AssistantTool[]): ToolSpec[] {
  return tools.map((t) => {
    const { $schema: _s, ...parameters } = z.toJSONSchema(t.schema, { target: "draft-7" }) as Record<string, unknown>;
    void _s;
    return { type: "function", function: { name: t.name, description: t.description, parameters } };
  });
}

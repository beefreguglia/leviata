-- Informações da Investigativa (dez/2026): o que cada facção vende e pessoas das facções.
-- Pode rodar de novo: não repete o "Vende" na descrição nem duplica fichas (compara o nome sem maiúscula).

-- O que cada facção vende: entra na descrição (acrescenta se já houver texto).
UPDATE "Faction" f
SET "description" = CASE WHEN coalesce(f."description", '') = '' THEN v.texto ELSE f."description" || E'\n\n' || v.texto END,
    "updatedAt" = now()
FROM (VALUES
  ('echo', '**Vende:** colete, attach e seringa de crack.'),
  ('vagos', '**Vende:** Parafal e AUG.'),
  ('vexy', E'**Vende:** Scar, attachs, Five-seven e M1911.\n\n**Fuzis (em ordem):** 1. AK · 2. TAR21 · 3. V36 · 4. Zigzauer.'),
  ('famillies', '**Vende:** munição, celular hacker, M1911, M1922 e Desert.'),
  ('void', '**Vende:** munição, ATI e attachs.'),
  ('caos', '**Vende:** sub e colete.'),
  ('cartel', '**Vende:** munição e Glock.'),
  ('ruptura', '**Vende:** seringa e munição.'),
  ('black', '**Vende:** M16.')
) AS v(nome, texto)
WHERE lower(f."name") = v.nome
  AND position('**Vende:**' in coalesce(f."description", '')) = 0;

-- 01 da Void (só se ainda estiver em branco)
UPDATE "Faction" SET "leader" = 'Hanna', "updatedAt" = now()
WHERE lower("name") = 'void' AND coalesce("leader", '') = '';

-- Fichas do dossiê ligadas à facção
INSERT INTO "Dossier" ("id", "name", "notes", "factionId", "imageIds", "updatedAt")
SELECT gen_random_uuid()::text, v.nome, v.nota, f."id", '{}', now()
FROM (VALUES
  ('void', 'HANNA', '01 da Void.'),
  ('void', 'CLARA MUNIZ', NULL),
  ('void', 'SUE', NULL),
  ('void', 'JIN CLARCK', NULL),
  ('famillies', 'DARA', '01 da Famillies.'),
  ('famillies', 'NAOMI', NULL),
  ('famillies', 'KAZAF', NULL),
  ('cartel', 'ELLA', '02 do Cartel.'),
  ('cartel', 'FELIPE', NULL),
  ('cartel', 'GUTS', 'Mecânico do Cartel.'),
  ('ruptura', 'BRUNO', NULL),
  ('ruptura', 'AURORA', NULL),
  ('ruptura', 'GUILHERME', NULL)
) AS v(fac, nome, nota)
JOIN "Faction" f ON lower(f."name") = v.fac
WHERE NOT EXISTS (SELECT 1 FROM "Dossier" d WHERE lower(d."name") = lower(v.nome));

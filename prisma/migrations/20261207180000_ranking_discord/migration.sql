-- Ranking (dados do bot do Discord): todo mundo que acessa o painel vê;
-- os valores em R$ ficam com quem cuida do baú.
UPDATE "Rank" SET "permissions" = "permissions" || ARRAY['ranking.ver']::text[] WHERE 'painel.ver' = ANY("permissions") AND NOT ('ranking.ver' = ANY("permissions"));
UPDATE "Sector" SET "permissions" = "permissions" || ARRAY['ranking.ver']::text[] WHERE 'painel.ver' = ANY("permissions") AND NOT ('ranking.ver' = ANY("permissions"));
UPDATE "Management" SET "permissions" = "permissions" || ARRAY['ranking.ver']::text[] WHERE 'painel.ver' = ANY("permissions") AND NOT ('ranking.ver' = ANY("permissions"));
UPDATE "Rank" SET "permissions" = "permissions" || ARRAY['ranking.valores']::text[] WHERE "permissions" && ARRAY['bau.criar', 'bau.editar', 'bau.apagar']::text[] AND NOT ('ranking.valores' = ANY("permissions"));
UPDATE "Sector" SET "permissions" = "permissions" || ARRAY['ranking.valores']::text[] WHERE "permissions" && ARRAY['bau.criar', 'bau.editar', 'bau.apagar']::text[] AND NOT ('ranking.valores' = ANY("permissions"));
UPDATE "Management" SET "permissions" = "permissions" || ARRAY['ranking.valores']::text[] WHERE "permissions" && ARRAY['bau.criar', 'bau.editar', 'bau.apagar']::text[] AND NOT ('ranking.valores' = ANY("permissions"));

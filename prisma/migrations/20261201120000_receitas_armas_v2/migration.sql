-- Receitas atualizadas pela planilha da gerência (dez/2026): Munição de Rifle nova,
-- Munição de Pistola, Ati FX45 e Pente Estendido com os materiais revisados.
-- Pode rodar de novo: refaz os insumos dessas quatro receitas sem duplicar nada.
INSERT INTO "Item" ("id", "name", "isIllegal")
SELECT gen_random_uuid()::text, v.name, v.ilegal FROM (VALUES
  ('Munição de Rifle', true),
  ('Estojo de Munição: SMG', false),
  ('Ponta de Bala', false),
  ('Frasco de Pólvora', false),
  ('Real Sujo', true),
  ('Peças de Arma Leve', false),
  ('Kit de Pistola Compacta', false),
  ('Parafusos Pequenos', false),
  ('Caixa de Aperfeiçoamento: Pistola', false),
  ('Vidro', false),
  ('Borracha', false),
  ('Plástico', false),
  ('Fita Isolante', false),
  ('Fita Adesiva', false),
  ('Componentes Eletrônicos', false)
) AS v(name, ilegal)
WHERE NOT EXISTS (SELECT 1 FROM "Item" x WHERE lower(x."name") = lower(v.name))
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "Recipe" ("id", "outputQty", "notes", "outputItemId", "updatedAt")
SELECT gen_random_uuid()::text, 250, NULL, i."id", now()
FROM "Item" i
WHERE lower(i."name") = lower('Munição de Rifle')
  AND NOT EXISTS (SELECT 1 FROM "Recipe" r WHERE r."outputItemId" = i."id");

DELETE FROM "RecipeInput" x
USING "Recipe" r, "Item" o
WHERE x."recipeId" = r."id" AND r."outputItemId" = o."id"
  AND lower(o."name") IN (lower('Munição de Pistola'), lower('Munição de Rifle'), lower('Ati FX45'), lower('Pente Estendido'));

INSERT INTO "RecipeInput" ("id", "quantity", "recipeId", "itemId")
SELECT gen_random_uuid()::text, v.qty, r."id", m."id" FROM (VALUES
  ('Munição de Pistola', 'Estojo de Munição: SMG', 250),
  ('Munição de Pistola', 'Frasco de Pólvora', 24),
  ('Munição de Pistola', 'Real Sujo', 400),
  ('Munição de Rifle', 'Estojo de Munição: SMG', 250),
  ('Munição de Rifle', 'Ponta de Bala', 250),
  ('Munição de Rifle', 'Frasco de Pólvora', 30),
  ('Munição de Rifle', 'Real Sujo', 400),
  ('Ati FX45', 'Peças de Arma Leve', 1),
  ('Ati FX45', 'Kit de Pistola Compacta', 1),
  ('Ati FX45', 'Frasco de Pólvora', 1),
  ('Ati FX45', 'Parafusos Pequenos', 1),
  ('Ati FX45', 'Caixa de Aperfeiçoamento: Pistola', 1),
  ('Ati FX45', 'Real Sujo', 1000),
  ('Pente Estendido', 'Borracha', 7),
  ('Pente Estendido', 'Plástico', 4),
  ('Pente Estendido', 'Vidro', 4),
  ('Pente Estendido', 'Fita Isolante', 2),
  ('Pente Estendido', 'Fita Adesiva', 2),
  ('Pente Estendido', 'Componentes Eletrônicos', 1),
  ('Pente Estendido', 'Real Sujo', 50)
) AS v(output, material, qty)
JOIN "Item" o ON lower(o."name") = lower(v.output)
JOIN "Recipe" r ON r."outputItemId" = o."id"
JOIN "Item" m ON lower(m."name") = lower(v.material)
ON CONFLICT ("recipeId", "itemId") DO NOTHING;

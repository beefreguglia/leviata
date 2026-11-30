-- Receitas de armas, munições e acessórios (planilha da gerência, nov/2026).
-- Idempotente: não duplica itens pelo nome e não mexe em receita que já existe.
INSERT INTO "Item" ("id", "name", "isIllegal")
SELECT gen_random_uuid()::text, v.name, v.ilegal FROM (VALUES
  ('AMT 380', true),
  ('Empunhadura', true),
  ('HK P7M10', true),
  ('Lanterna Tatica', true),
  ('Mira Holográfica', true),
  ('Munição de Pistola', true),
  ('Pente Estendido', true),
  ('Silenciador', true),
  ('Ati FX45', true),
  ('Munição de Sub', true),
  ('Alumínio', false),
  ('Bateria AA', false),
  ('Bateria AA+', false),
  ('Borracha', false),
  ('Caixa de Aperfeiçoamento: Pistola', false),
  ('Cobre', false),
  ('Componentes Eletrônicos', false),
  ('Estojo de Munição', false),
  ('Estojo de Munição: SMG', false),
  ('Fita Adesiva', false),
  ('Fita Isolante', false),
  ('Frasco de Pólvora', false),
  ('Garrafa Vazia', false),
  ('Gatilho', false),
  ('Kit de Pistola Compacta', false),
  ('Parafusos Pequenos', false),
  ('Pasta de Dente', false),
  ('Peças de Arma Leve', false),
  ('Plástico', false),
  ('Ponta de Bala', false),
  ('Real Sujo', true),
  ('Sucata de Metal', false),
  ('Vidro', false)
) AS v(name, ilegal)
WHERE NOT EXISTS (SELECT 1 FROM "Item" x WHERE lower(x."name") = lower(v.name))
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "Recipe" ("id", "outputQty", "notes", "outputItemId", "updatedAt")
SELECT gen_random_uuid()::text, v.qty, v.notes, i."id", now() FROM (VALUES
  ('AMT 380', 1, 'Peso 2,25 kg · Economia R$ 22.250 · Raridade Comum'),
  ('Empunhadura', 1, 'Peso 1,00 kg · Economia R$ 1.225'),
  ('HK P7M10', 1, 'Peso 3,25 kg · Economia R$ 23.250 · Raridade Raro'),
  ('Lanterna Tatica', 1, 'Peso 1,00 kg · Economia R$ 1.250'),
  ('Mira Holográfica', 1, 'Peso 1,00 kg · Economia R$ 1.185'),
  ('Munição de Pistola', 250, 'Peso 2,50 kg · Economia R$ 60'),
  ('Pente Estendido', 1, 'Peso 1,00 kg · Economia R$ 3.250'),
  ('Silenciador', 1, 'Peso 1,00 kg · Economia R$ 3.250'),
  ('Ati FX45', 1, 'Peso 2,75 kg · Economia R$ 35.000 · Raridade Épico'),
  ('Munição de Sub', 250, 'Peso 2,50 kg · Economia R$ 80')
) AS v(name, qty, notes)
JOIN "Item" i ON lower(i."name") = lower(v.name)
WHERE NOT EXISTS (SELECT 1 FROM "Recipe" r WHERE r."outputItemId" = i."id");

-- Insumos só nas receitas que ainda não têm nenhum (as criadas acima).
INSERT INTO "RecipeInput" ("id", "quantity", "recipeId", "itemId")
SELECT gen_random_uuid()::text, v.qty, r."id", m."id" FROM (VALUES
  ('AMT 380', 'Real Sujo', 500),
  ('AMT 380', 'Peças de Arma Leve', 1),
  ('AMT 380', 'Sucata de Metal', 50),
  ('Empunhadura', 'Real Sujo', 50),
  ('Empunhadura', 'Plástico', 15),
  ('Empunhadura', 'Borracha', 15),
  ('Empunhadura', 'Fita Adesiva', 3),
  ('HK P7M10', 'Real Sujo', 1000),
  ('HK P7M10', 'Peças de Arma Leve', 1),
  ('HK P7M10', 'Sucata de Metal', 100),
  ('HK P7M10', 'Gatilho', 1),
  ('Lanterna Tatica', 'Bateria AA', 1),
  ('Lanterna Tatica', 'Real Sujo', 50),
  ('Lanterna Tatica', 'Vidro', 10),
  ('Lanterna Tatica', 'Fita Isolante', 1),
  ('Lanterna Tatica', 'Plástico', 10),
  ('Mira Holográfica', 'Bateria AA+', 1),
  ('Mira Holográfica', 'Real Sujo', 50),
  ('Mira Holográfica', 'Vidro', 10),
  ('Mira Holográfica', 'Plástico', 10),
  ('Mira Holográfica', 'Fita Adesiva', 1),
  ('Munição de Pistola', 'Estojo de Munição', 250),
  ('Munição de Pistola', 'Real Sujo', 250),
  ('Munição de Pistola', 'Frasco de Pólvora', 24),
  ('Pente Estendido', 'Alumínio', 4),
  ('Pente Estendido', 'Real Sujo', 50),
  ('Pente Estendido', 'Componentes Eletrônicos', 1),
  ('Pente Estendido', 'Fita Isolante', 2),
  ('Pente Estendido', 'Plástico', 4),
  ('Pente Estendido', 'Borracha', 7),
  ('Pente Estendido', 'Fita Adesiva', 2),
  ('Silenciador', 'Cobre', 1),
  ('Silenciador', 'Real Sujo', 50),
  ('Silenciador', 'Componentes Eletrônicos', 1),
  ('Silenciador', 'Garrafa Vazia', 1),
  ('Silenciador', 'Fita Isolante', 1),
  ('Silenciador', 'Plástico', 1),
  ('Silenciador', 'Fita Adesiva', 1),
  ('Silenciador', 'Pasta de Dente', 2),
  ('Ati FX45', 'Kit de Pistola Compacta', 1),
  ('Ati FX45', 'Real Sujo', 2000),
  ('Ati FX45', 'Peças de Arma Leve', 1),
  ('Ati FX45', 'Parafusos Pequenos', 1),
  ('Ati FX45', 'Gatilho', 1),
  ('Ati FX45', 'Caixa de Aperfeiçoamento: Pistola', 1),
  ('Munição de Sub', 'Estojo de Munição: SMG', 250),
  ('Munição de Sub', 'Ponta de Bala', 250),
  ('Munição de Sub', 'Real Sujo', 400),
  ('Munição de Sub', 'Frasco de Pólvora', 30)
) AS v(output, material, qty)
JOIN "Item" o ON lower(o."name") = lower(v.output)
JOIN "Recipe" r ON r."outputItemId" = o."id"
JOIN "Item" m ON lower(m."name") = lower(v.material)
WHERE NOT EXISTS (SELECT 1 FROM "RecipeInput" x WHERE x."recipeId" = r."id")
ON CONFLICT ("recipeId", "itemId") DO NOTHING;

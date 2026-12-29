-- CreateTable
CREATE TABLE "targets" (
    "id" SERIAL NOT NULL,
    "siren" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "entite" TEXT NOT NULL,
    "chiffre_affaires" INTEGER,
    "effectif" INTEGER,
    "naf" TEXT,
    "region" TEXT,
    "resultat_net" INTEGER,
    "effectif_source" TEXT,
    "effectif_fetched_at" TIMESTAMP(3),
    "resultat_net_source" TEXT,
    "resultat_net_fetched_at" TIMESTAMP(3),
    "last_enrichment_status" TEXT,
    "last_enrichment_at" TIMESTAMP(3),
    "last_enrichment_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scoring_params" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "poids_chiffre_affaires" INTEGER NOT NULL DEFAULT 30,
    "poids_effectif" INTEGER NOT NULL DEFAULT 20,
    "poids_naf" INTEGER NOT NULL DEFAULT 25,
    "poids_region" INTEGER NOT NULL DEFAULT 15,
    "poids_resultat_net" INTEGER NOT NULL DEFAULT 10,
    "ca_min" INTEGER NOT NULL DEFAULT 500000,
    "ca_max" INTEGER NOT NULL DEFAULT 2000000,
    "effectif_min" INTEGER NOT NULL DEFAULT 5,
    "effectif_max" INTEGER NOT NULL DEFAULT 30,
    "naf_prefixes" JSONB NOT NULL DEFAULT '["62", "63"]',
    "region_cible" TEXT NOT NULL DEFAULT 'Grand Est',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scoring_params_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "score_calculations" (
    "id" SERIAL NOT NULL,
    "target_id" INTEGER NOT NULL,
    "score" INTEGER,
    "completeness" INTEGER NOT NULL,
    "inputs" JSONB NOT NULL,
    "params" JSONB NOT NULL,
    "details" JSONB NOT NULL,
    "unavailable_criteria" JSONB NOT NULL,
    "trigger" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "score_calculations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "targets_siren_key" ON "targets"("siren");

-- CreateIndex
CREATE INDEX "targets_entite_idx" ON "targets"("entite");

-- CreateIndex
CREATE INDEX "score_calculations_target_id_created_at_idx" ON "score_calculations"("target_id", "created_at");

-- AddForeignKey
ALTER TABLE "score_calculations" ADD CONSTRAINT "score_calculations_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "targets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

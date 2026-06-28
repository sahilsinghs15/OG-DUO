import { MigrationInterface, QueryRunner } from "typeorm";

export class Migration1782593119316 implements MigrationInterface {
    name = 'Migration1782593119316'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "leaderboard_snapshots" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "periodType" character varying(16) NOT NULL, "periodKey" character varying(32) NOT NULL, "rank" integer NOT NULL, "duoId" uuid NOT NULL, "score" double precision NOT NULL, "capturedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_da13dd4f20492c08690d403dfa6" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_lbs_period" ON "leaderboard_snapshots" ("periodType", "periodKey") `);
        await queryRunner.query(`CREATE TABLE "leaderboard_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "duoId" uuid NOT NULL, "points" integer NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_f217b47eb5bcff4c22eb39c492c" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_lblog_created" ON "leaderboard_logs" ("createdAt") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_lblog_created"`);
        await queryRunner.query(`DROP TABLE "leaderboard_logs"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_lbs_period"`);
        await queryRunner.query(`DROP TABLE "leaderboard_snapshots"`);
    }

}

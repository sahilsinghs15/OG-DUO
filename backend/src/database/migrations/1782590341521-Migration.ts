import { MigrationInterface, QueryRunner } from "typeorm";

export class Migration1782590341521 implements MigrationInterface {
    name = 'Migration1782590341521'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "duos" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userOneId" uuid NOT NULL, "userTwoId" uuid NOT NULL, "synergyScore" double precision NOT NULL DEFAULT '0', "streakCount" integer NOT NULL DEFAULT '0', "lastInteractionTimestamp" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_duos_canonical_pair" CHECK ("userOneId" < "userTwoId"), CONSTRAINT "PK_fda5c14afe35009e9d00d2e8ec1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_duos_user_two" ON "duos" ("userTwoId") `);
        await queryRunner.query(`CREATE INDEX "IDX_duos_user_one" ON "duos" ("userOneId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_duos_pair" ON "duos" ("userOneId", "userTwoId") `);
        await queryRunner.query(`ALTER TABLE "duos" ADD CONSTRAINT "FK_b68d23bfe950c0da382a81227ee" FOREIGN KEY ("userOneId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "duos" ADD CONSTRAINT "FK_c635527096b7792bfd3d9270d17" FOREIGN KEY ("userTwoId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "duos" DROP CONSTRAINT "FK_c635527096b7792bfd3d9270d17"`);
        await queryRunner.query(`ALTER TABLE "duos" DROP CONSTRAINT "FK_b68d23bfe950c0da382a81227ee"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_duos_pair"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_duos_user_one"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_duos_user_two"`);
        await queryRunner.query(`DROP TABLE "duos"`);
    }

}

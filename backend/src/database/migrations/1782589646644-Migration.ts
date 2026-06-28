import { MigrationInterface, QueryRunner } from "typeorm";

export class Migration1782589646644 implements MigrationInterface {
    name = 'Migration1782589646644'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "googleSub" character varying(255) NOT NULL, "email" character varying(320) NOT NULL, "displayName" character varying(120) NOT NULL, "avatarUrl" text, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_980a19e1db3caa55d366a4e216" ON "users" ("googleSub") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_97672ac88f789774dd47f7c8be" ON "users" ("email") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_97672ac88f789774dd47f7c8be"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_980a19e1db3caa55d366a4e216"`);
        await queryRunner.query(`DROP TABLE "users"`);
    }

}

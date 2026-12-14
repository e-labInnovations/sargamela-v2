import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "event_settings" ADD COLUMN "live_screen_show_slides_intro" boolean DEFAULT true;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_show_slides_flash" boolean DEFAULT true;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_show_slides_scoreboard" boolean DEFAULT true;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_show_slides_tables" boolean DEFAULT true;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_show_slides_ad" boolean DEFAULT true;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_slide_seconds_intro" numeric DEFAULT 6 NOT NULL;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_slide_seconds_flash" numeric DEFAULT 8 NOT NULL;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_slide_seconds_scoreboard" numeric DEFAULT 12 NOT NULL;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_slide_seconds_table" numeric DEFAULT 12 NOT NULL;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_slide_seconds_ad" numeric DEFAULT 8 NOT NULL;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_items_per_page" numeric DEFAULT 6 NOT NULL;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_announce_results" boolean DEFAULT true;
  ALTER TABLE "event_settings" ADD COLUMN "live_screen_announce_seconds" numeric DEFAULT 10 NOT NULL;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "event_settings" DROP COLUMN "live_screen_show_slides_intro";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_show_slides_flash";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_show_slides_scoreboard";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_show_slides_tables";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_show_slides_ad";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_slide_seconds_intro";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_slide_seconds_flash";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_slide_seconds_scoreboard";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_slide_seconds_table";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_slide_seconds_ad";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_items_per_page";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_announce_results";
  ALTER TABLE "event_settings" DROP COLUMN "live_screen_announce_seconds";`)
}

import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/**
 * Tenancy: one tenant = one Sargamela event (`events`).
 *
 * 1. Schema (generated): `events`, `event_settings`, `event_seo` (+ array tables), nullable
 *    `tenant_id` on the scoped collections, per-event unique slugs.
 * 2. Data move (hand-written, SQL only): create the first event, assign every existing
 *    participant / category / item / page (and page version) to it, then copy the legacy
 *    `settings` / `seo` global rows into `event_settings` / `event_seo` for that event.
 * 3. `tenant_id` becomes NOT NULL where the plugin always validates it.
 *
 * The copy uses SQL, not `payload.findGlobal`: migrations run with the current config and the
 * legacy globals are removed from the config later, while their tables stay until a later
 * migration drops them.
 */

type DB = MigrateUpArgs['db']
type Logger = MigrateUpArgs['payload']['logger']
type Row = Record<string, unknown>
type Column = { dataType: string; default: null | string; notNull: boolean; udtName: string }

const FIRST_EVENT = { name: 'Sargamela 2026-27', slug: 'sargamela-2026-27' } as const

/** Tables whose existing rows all belong to the first event. Column = the tenant column. */
const SCOPED_TABLES = [
  { table: 'participants', column: 'tenant_id', notNull: true },
  { table: 'competition_categories', column: 'tenant_id', notNull: true },
  { table: 'competition_items', column: 'tenant_id', notNull: true },
  // Pages have autosaved drafts, which skip field validation, so the plugin cannot guarantee
  // a tenant on every write. Backfilled but left nullable.
  { table: 'pages', column: 'tenant_id', notNull: false },
  { table: '_pages_v', column: 'version_tenant_id', notNull: false },
] as const

/** Legacy global -> event collection, with the array / hasMany-select child tables of each. */
const GLOBAL_COPIES = [
  {
    from: 'settings',
    to: 'event_settings',
    children: [
      { from: 'settings_grade_system', to: 'event_settings_grade_system', parent: '_parent_id' },
      { from: 'settings_program_files', to: 'event_settings_program_files', parent: '_parent_id' },
      { from: 'settings_social_links', to: 'event_settings_social_links', parent: '_parent_id' },
      { from: 'settings_ticker_news', to: 'event_settings_ticker_news', parent: '_parent_id' },
    ],
  },
  {
    from: 'seo',
    to: 'event_seo',
    children: [{ from: 'seo_robots', to: 'event_seo_robots', parent: 'parent_id' }],
  },
] as const

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`

const query = async (db: DB, text: string): Promise<Row[]> =>
  ((await db.execute(sql.raw(text))) as unknown as { rows: Row[] }).rows

const columnsOf = async (db: DB, table: string): Promise<Map<string, Column>> => {
  const rows = await query(
    db,
    `SELECT column_name, data_type, udt_name, is_nullable, column_default FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = '${table.replace(/'/g, "''")}'`,
  )
  return new Map(
    rows.map((r) => [
      String(r.column_name),
      {
        dataType: String(r.data_type),
        default: r.column_default == null ? null : String(r.column_default),
        notNull: r.is_nullable === 'NO',
        udtName: String(r.udt_name),
      },
    ]),
  )
}

/**
 * INSERT INTO `to` SELECT ... FROM `from`, over the columns both tables share.
 * Integer (serial) `id`s are re-generated, string array-row `id`s are kept. `set` overrides
 * columns with fixed integer values (new parent id / tenant id). Enum columns are cast to the
 * target enum through text; a NULL going into a NOT NULL column with a default gets the
 * default. Returns the number of rows copied.
 */
const copyRows = async ({
  db,
  from,
  logger,
  set,
  to,
  where,
}: {
  db: DB
  from: string
  logger: Logger
  set: Record<string, number>
  to: string
  where: string
}): Promise<number> => {
  const source = await columnsOf(db, from)
  const target = await columnsOf(db, to)
  if (source.size === 0) throw new Error(`tenancy migration: table ${from} not found`)
  if (target.size === 0) throw new Error(`tenancy migration: table ${to} not found`)

  const shared = [...source.keys()].filter((name) => {
    if (!target.has(name) || name in set) return false
    if (name === 'id' && target.get(name)!.dataType === 'integer') return false
    return true
  })
  const skipped = [...source.keys()].filter(
    (name) => !target.has(name) && !(name === 'id' || name in set),
  )
  if (skipped.length > 0) {
    // Fail loudly: silently dropping legacy data on prod is worse than a failed deploy.
    throw new Error(`tenancy migration: ${from} columns missing in ${to}: ${skipped.join(', ')}`)
  }

  const targetCols = [...shared, ...Object.keys(set)].map(ident)
  const selectExprs = [
    ...shared.map((name) => {
      const col = target.get(name)!
      const value =
        col.dataType === 'USER-DEFINED'
          ? `${ident(name)}::text::${ident(col.udtName)}`
          : ident(name)
      // Global tables allow NULL where collection tables don't (e.g. `updated_at`): fall back
      // to the target column's own default.
      return col.notNull && col.default ? `COALESCE(${value}, ${col.default})` : value
    }),
    ...Object.values(set).map((value) => String(Number(value))),
  ]

  const [{ count }] = await query(
    db,
    `WITH inserted AS (
       INSERT INTO ${ident(to)} (${targetCols.join(', ')})
       SELECT ${selectExprs.join(', ')} FROM ${ident(from)} WHERE ${where}
       RETURNING 1
     ) SELECT count(*)::int AS count FROM inserted`,
  )
  logger.info(`tenancy migration: copied ${String(count)} row(s) ${from} -> ${to}`)
  return Number(count)
}

const moveExistingData = async (db: DB, logger: Logger) => {
  const [event] = await query(
    db,
    `INSERT INTO "events" ("name", "slug", "is_active", "locked")
     VALUES ('${FIRST_EVENT.name}', '${FIRST_EVENT.slug}', true, false)
     RETURNING "id"`,
  )
  const eventId = Number(event!.id)
  logger.info(`tenancy migration: created event ${FIRST_EVENT.slug} (id ${eventId})`)

  for (const { table, column } of SCOPED_TABLES) {
    const [{ count }] = await query(
      db,
      `WITH updated AS (UPDATE ${ident(table)} SET ${ident(column)} = ${eventId} RETURNING 1)
       SELECT count(*)::int AS count FROM updated`,
    )
    logger.info(`tenancy migration: assigned ${String(count)} ${table} row(s) to the event`)
  }

  for (const global of GLOBAL_COPIES) {
    // Any other child table (e.g. `_rels` / `_locales` from a field added later) would be data
    // this migration does not copy: stop instead of losing it.
    const known = new Set<string>(global.children.map((child) => child.from))
    const unknown = (
      await query(
        db,
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = current_schema() AND table_name LIKE '${global.from}\\_%'`,
      )
    )
      .map((r) => String(r.table_name))
      .filter((name) => !known.has(name))
    if (unknown.length > 0) {
      throw new Error(`tenancy migration: uncopied ${global.from} tables: ${unknown.join(', ')}`)
    }

    const legacy = await query(
      db,
      `SELECT "id" FROM ${ident(global.from)} ORDER BY "updated_at" DESC NULLS LAST, "id" DESC`,
    )
    if (legacy.length === 0) {
      logger.info(`tenancy migration: no ${global.from} data to copy`)
      continue
    }
    if (legacy.length > 1) {
      logger.warn(
        `tenancy migration: ${global.from} has ${legacy.length} rows; copying the latest (id ${String(legacy[0]!.id)})`,
      )
    }
    const legacyId = Number(legacy[0]!.id)

    await copyRows({
      db,
      from: global.from,
      logger,
      set: { tenant_id: eventId },
      to: global.to,
      where: `"id" = ${legacyId}`,
    })
    const [created] = await query(
      db,
      `SELECT "id" FROM ${ident(global.to)} WHERE "tenant_id" = ${eventId}`,
    )
    const newId = Number(created!.id)

    for (const child of global.children) {
      await copyRows({
        db,
        from: child.from,
        logger,
        set: { [child.parent]: newId },
        to: child.to,
        where: `${ident(child.parent)} = ${legacyId}`,
      })
    }
  }

  for (const { table, column, notNull } of [
    ...SCOPED_TABLES,
    { table: 'event_settings', column: 'tenant_id', notNull: true },
    { table: 'event_seo', column: 'tenant_id', notNull: true },
  ]) {
    if (notNull) {
      await db.execute(
        sql.raw(`ALTER TABLE ${ident(table)} ALTER COLUMN ${ident(column)} SET NOT NULL`),
      )
    }
  }
}

export async function up({ db, payload }: MigrateUpArgs): Promise<void> {
  // Generated schema change. Every new tenant column is nullable here; the data move fills it.
  await db.execute(sql`
   CREATE TYPE "public"."enum_event_settings_social_links_platform" AS ENUM('facebook', 'twitter', 'instagram', 'youtube', 'website');
  CREATE TYPE "public"."enum_event_settings_fest_status" AS ENUM('upcoming', 'live', 'completed');
  CREATE TYPE "public"."enum_event_seo_robots" AS ENUM('index', 'noindex', 'follow', 'nofollow');
  CREATE TYPE "public"."enum_event_seo_twitter_card" AS ENUM('summary_large_image', 'summary');
  CREATE TABLE "events_domains" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"domain" varchar NOT NULL
  );
  
  CREATE TABLE "events" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar NOT NULL,
  	"slug" varchar NOT NULL,
  	"is_active" boolean DEFAULT false,
  	"locked" boolean DEFAULT false,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "event_settings_ticker_news" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar NOT NULL
  );
  
  CREATE TABLE "event_settings_grade_system" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"key" varchar NOT NULL,
  	"grade" varchar NOT NULL,
  	"group_points" numeric DEFAULT 1 NOT NULL,
  	"individual_points" numeric DEFAULT 1 NOT NULL
  );
  
  CREATE TABLE "event_settings_social_links" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"platform" "enum_event_settings_social_links_platform" NOT NULL,
  	"url" varchar NOT NULL
  );
  
  CREATE TABLE "event_settings_program_files" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"title" varchar NOT NULL,
  	"file_id" integer NOT NULL
  );
  
  CREATE TABLE "event_settings" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"fest_name" varchar DEFAULT 'Sargamela 2025' NOT NULL,
  	"fest_description" varchar,
  	"participant_label_singular_en" varchar DEFAULT 'Madrasa' NOT NULL,
  	"participant_label_singular_ml" varchar DEFAULT 'മദ്രസ' NOT NULL,
  	"participant_label_plural_en" varchar DEFAULT 'Madrasas' NOT NULL,
  	"participant_label_plural_ml" varchar DEFAULT 'മദ്രസകൾ' NOT NULL,
  	"fest_date" timestamp(3) with time zone,
  	"fest_status" "enum_event_settings_fest_status" DEFAULT 'upcoming' NOT NULL,
  	"fest_logo_id" integer,
  	"organization_logo_id" integer,
  	"fest_banner_id" integer,
  	"intro_slide_top_label" varchar DEFAULT 'ഫറോക്ക് മണ്ഡലം' NOT NULL,
  	"intro_slide_title_line1" varchar DEFAULT 'മദ്രസ' NOT NULL,
  	"intro_slide_title_line2" varchar DEFAULT 'സർഗ്ഗമേള' NOT NULL,
  	"intro_slide_title_line3" varchar DEFAULT '2025' NOT NULL,
  	"intro_slide_bottom_text" varchar DEFAULT 'Live Updates' NOT NULL,
  	"flash_news" varchar,
  	"ad_image_url_id" integer,
  	"points_system_first_place_group_item" numeric DEFAULT 10 NOT NULL,
  	"points_system_first_place_individual_item" numeric DEFAULT 5 NOT NULL,
  	"points_system_second_place_group_item" numeric DEFAULT 5 NOT NULL,
  	"points_system_second_place_individual_item" numeric DEFAULT 2 NOT NULL,
  	"points_system_third_place_group_item" numeric DEFAULT 1 NOT NULL,
  	"points_system_third_place_individual_item" numeric DEFAULT 1 NOT NULL,
  	"show_points_on_scoreboard" boolean DEFAULT true,
  	"organizer_name" varchar,
  	"contact_email" varchar,
  	"contact_phone" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "event_seo_robots" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_event_seo_robots",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "event_seo" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"site_name" varchar DEFAULT 'Sargamela 2025' NOT NULL,
  	"site_description" varchar DEFAULT 'Live scoring and updates for Sargamela 2025' NOT NULL,
  	"site_keywords" varchar,
  	"site_url" varchar NOT NULL,
  	"favicon_id" integer,
  	"favicon_svg_id" integer,
  	"og_image_id" integer NOT NULL,
  	"apple_touch_icon_id" integer,
  	"og_title" varchar,
  	"og_description" varchar,
  	"twitter_card" "enum_event_seo_twitter_card" DEFAULT 'summary_large_image',
  	"twitter_handle" varchar,
  	"twitter_site" varchar,
  	"theme_color" varchar DEFAULT '#dc2626',
  	"google_site_verification" varchar,
  	"custom_head_scripts" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  DROP INDEX "pages_slug_idx";
  DROP INDEX "competition_categories_slug_idx";
  ALTER TABLE "pages" ADD COLUMN "tenant_id" integer;
  ALTER TABLE "_pages_v" ADD COLUMN "version_tenant_id" integer;
  ALTER TABLE "participants" ADD COLUMN "tenant_id" integer;
  ALTER TABLE "competition_categories" ADD COLUMN "tenant_id" integer;
  ALTER TABLE "competition_items" ADD COLUMN "tenant_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "events_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "event_settings_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "event_seo_id" integer;
  ALTER TABLE "events_domains" ADD CONSTRAINT "events_domains_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "event_settings_ticker_news" ADD CONSTRAINT "event_settings_ticker_news_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."event_settings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "event_settings_grade_system" ADD CONSTRAINT "event_settings_grade_system_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."event_settings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "event_settings_social_links" ADD CONSTRAINT "event_settings_social_links_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."event_settings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "event_settings_program_files" ADD CONSTRAINT "event_settings_program_files_file_id_media_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "event_settings_program_files" ADD CONSTRAINT "event_settings_program_files_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."event_settings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "event_settings" ADD CONSTRAINT "event_settings_tenant_id_events_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "event_settings" ADD CONSTRAINT "event_settings_fest_logo_id_media_id_fk" FOREIGN KEY ("fest_logo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "event_settings" ADD CONSTRAINT "event_settings_organization_logo_id_media_id_fk" FOREIGN KEY ("organization_logo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "event_settings" ADD CONSTRAINT "event_settings_fest_banner_id_media_id_fk" FOREIGN KEY ("fest_banner_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "event_settings" ADD CONSTRAINT "event_settings_ad_image_url_id_media_id_fk" FOREIGN KEY ("ad_image_url_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "event_seo_robots" ADD CONSTRAINT "event_seo_robots_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."event_seo"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "event_seo" ADD CONSTRAINT "event_seo_tenant_id_events_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "event_seo" ADD CONSTRAINT "event_seo_favicon_id_media_id_fk" FOREIGN KEY ("favicon_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "event_seo" ADD CONSTRAINT "event_seo_favicon_svg_id_media_id_fk" FOREIGN KEY ("favicon_svg_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "event_seo" ADD CONSTRAINT "event_seo_og_image_id_media_id_fk" FOREIGN KEY ("og_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "event_seo" ADD CONSTRAINT "event_seo_apple_touch_icon_id_media_id_fk" FOREIGN KEY ("apple_touch_icon_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "events_domains_order_idx" ON "events_domains" USING btree ("_order");
  CREATE INDEX "events_domains_parent_id_idx" ON "events_domains" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "events_slug_idx" ON "events" USING btree ("slug");
  CREATE INDEX "events_updated_at_idx" ON "events" USING btree ("updated_at");
  CREATE INDEX "events_created_at_idx" ON "events" USING btree ("created_at");
  CREATE INDEX "event_settings_ticker_news_order_idx" ON "event_settings_ticker_news" USING btree ("_order");
  CREATE INDEX "event_settings_ticker_news_parent_id_idx" ON "event_settings_ticker_news" USING btree ("_parent_id");
  CREATE INDEX "event_settings_grade_system_order_idx" ON "event_settings_grade_system" USING btree ("_order");
  CREATE INDEX "event_settings_grade_system_parent_id_idx" ON "event_settings_grade_system" USING btree ("_parent_id");
  CREATE INDEX "event_settings_social_links_order_idx" ON "event_settings_social_links" USING btree ("_order");
  CREATE INDEX "event_settings_social_links_parent_id_idx" ON "event_settings_social_links" USING btree ("_parent_id");
  CREATE INDEX "event_settings_program_files_order_idx" ON "event_settings_program_files" USING btree ("_order");
  CREATE INDEX "event_settings_program_files_parent_id_idx" ON "event_settings_program_files" USING btree ("_parent_id");
  CREATE INDEX "event_settings_program_files_file_idx" ON "event_settings_program_files" USING btree ("file_id");
  CREATE UNIQUE INDEX "event_settings_tenant_idx" ON "event_settings" USING btree ("tenant_id");
  CREATE INDEX "event_settings_fest_logo_idx" ON "event_settings" USING btree ("fest_logo_id");
  CREATE INDEX "event_settings_organization_logo_idx" ON "event_settings" USING btree ("organization_logo_id");
  CREATE INDEX "event_settings_fest_banner_idx" ON "event_settings" USING btree ("fest_banner_id");
  CREATE INDEX "event_settings_ad_image_url_idx" ON "event_settings" USING btree ("ad_image_url_id");
  CREATE INDEX "event_settings_updated_at_idx" ON "event_settings" USING btree ("updated_at");
  CREATE INDEX "event_settings_created_at_idx" ON "event_settings" USING btree ("created_at");
  CREATE INDEX "event_seo_robots_order_idx" ON "event_seo_robots" USING btree ("order");
  CREATE INDEX "event_seo_robots_parent_idx" ON "event_seo_robots" USING btree ("parent_id");
  CREATE UNIQUE INDEX "event_seo_tenant_idx" ON "event_seo" USING btree ("tenant_id");
  CREATE INDEX "event_seo_favicon_idx" ON "event_seo" USING btree ("favicon_id");
  CREATE INDEX "event_seo_favicon_svg_idx" ON "event_seo" USING btree ("favicon_svg_id");
  CREATE INDEX "event_seo_og_image_idx" ON "event_seo" USING btree ("og_image_id");
  CREATE INDEX "event_seo_apple_touch_icon_idx" ON "event_seo" USING btree ("apple_touch_icon_id");
  CREATE INDEX "event_seo_updated_at_idx" ON "event_seo" USING btree ("updated_at");
  CREATE INDEX "event_seo_created_at_idx" ON "event_seo" USING btree ("created_at");
  ALTER TABLE "pages" ADD CONSTRAINT "pages_tenant_id_events_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_pages_v" ADD CONSTRAINT "_pages_v_version_tenant_id_events_id_fk" FOREIGN KEY ("version_tenant_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "participants" ADD CONSTRAINT "participants_tenant_id_events_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "competition_categories" ADD CONSTRAINT "competition_categories_tenant_id_events_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "competition_items" ADD CONSTRAINT "competition_items_tenant_id_events_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_events_fk" FOREIGN KEY ("events_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_event_settings_fk" FOREIGN KEY ("event_settings_id") REFERENCES "public"."event_settings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_event_seo_fk" FOREIGN KEY ("event_seo_id") REFERENCES "public"."event_seo"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "pages_tenant_idx" ON "pages" USING btree ("tenant_id");
  CREATE UNIQUE INDEX "tenant_slug_idx" ON "pages" USING btree ("tenant_id","slug");
  CREATE INDEX "_pages_v_version_version_tenant_idx" ON "_pages_v" USING btree ("version_tenant_id");
  CREATE INDEX "version_tenant_version_slug_idx" ON "_pages_v" USING btree ("version_tenant_id","version_slug");
  CREATE INDEX "participants_tenant_idx" ON "participants" USING btree ("tenant_id");
  CREATE INDEX "competition_categories_tenant_idx" ON "competition_categories" USING btree ("tenant_id");
  CREATE UNIQUE INDEX "tenant_slug_1_idx" ON "competition_categories" USING btree ("tenant_id","slug");
  CREATE INDEX "competition_items_tenant_idx" ON "competition_items" USING btree ("tenant_id");
  CREATE INDEX "payload_locked_documents_rels_events_id_idx" ON "payload_locked_documents_rels" USING btree ("events_id");
  CREATE INDEX "payload_locked_documents_rels_event_settings_id_idx" ON "payload_locked_documents_rels" USING btree ("event_settings_id");
  CREATE INDEX "payload_locked_documents_rels_event_seo_id_idx" ON "payload_locked_documents_rels" USING btree ("event_seo_id");
  CREATE INDEX "pages_slug_idx" ON "pages" USING btree ("slug");
  CREATE INDEX "competition_categories_slug_idx" ON "competition_categories" USING btree ("slug");`)

  await moveExistingData(db, payload.logger)
}

/**
 * Drops everything `up` added. The legacy `settings` / `seo` globals were never changed, so
 * the site's old data is intact; edits made to `eventSettings` / `eventSeo` after `up` are lost.
 *
 * Restoring the old table-wide unique slug indexes only works while every slug is unique across
 * the whole table, i.e. with a single event. `down` refuses to run otherwise (delete or merge
 * the other events' data first).
 */
export async function down({ db }: MigrateDownArgs): Promise<void> {
  const [{ count: events }] = await query(db, `SELECT count(*)::int AS count FROM "events"`)
  if (Number(events) > 1) {
    throw new Error(
      `tenancy down: ${String(events)} events exist; down requires a single event (slugs must be unique table-wide)`,
    )
  }
  for (const table of ['pages', 'competition_categories']) {
    const dupes = await query(
      db,
      `SELECT "slug" FROM ${ident(table)} WHERE "slug" IS NOT NULL GROUP BY "slug" HAVING count(*) > 1`,
    )
    if (dupes.length > 0) {
      throw new Error(
        `tenancy down: duplicate ${table} slugs (${dupes.map((d) => String(d.slug)).join(', ')}); fix them first`,
      )
    }
  }

  await db.execute(sql`
   ALTER TABLE "events_domains" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "events" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "event_settings_ticker_news" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "event_settings_grade_system" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "event_settings_social_links" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "event_settings_program_files" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "event_settings" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "event_seo_robots" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "event_seo" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "events_domains" CASCADE;
  DROP TABLE "events" CASCADE;
  DROP TABLE "event_settings_ticker_news" CASCADE;
  DROP TABLE "event_settings_grade_system" CASCADE;
  DROP TABLE "event_settings_social_links" CASCADE;
  DROP TABLE "event_settings_program_files" CASCADE;
  DROP TABLE "event_settings" CASCADE;
  DROP TABLE "event_seo_robots" CASCADE;
  DROP TABLE "event_seo" CASCADE;
  ALTER TABLE "pages" DROP CONSTRAINT IF EXISTS "pages_tenant_id_events_id_fk";
  ALTER TABLE "_pages_v" DROP CONSTRAINT IF EXISTS "_pages_v_version_tenant_id_events_id_fk";
  ALTER TABLE "participants" DROP CONSTRAINT IF EXISTS "participants_tenant_id_events_id_fk";
  ALTER TABLE "competition_categories" DROP CONSTRAINT IF EXISTS "competition_categories_tenant_id_events_id_fk";
  ALTER TABLE "competition_items" DROP CONSTRAINT IF EXISTS "competition_items_tenant_id_events_id_fk";
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_events_fk";
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_event_settings_fk";
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_event_seo_fk";
  DROP INDEX IF EXISTS "pages_tenant_idx";
  DROP INDEX IF EXISTS "tenant_slug_idx";
  DROP INDEX IF EXISTS "_pages_v_version_version_tenant_idx";
  DROP INDEX IF EXISTS "version_tenant_version_slug_idx";
  DROP INDEX IF EXISTS "participants_tenant_idx";
  DROP INDEX IF EXISTS "competition_categories_tenant_idx";
  DROP INDEX IF EXISTS "tenant_slug_1_idx";
  DROP INDEX IF EXISTS "competition_items_tenant_idx";
  DROP INDEX IF EXISTS "payload_locked_documents_rels_events_id_idx";
  DROP INDEX IF EXISTS "payload_locked_documents_rels_event_settings_id_idx";
  DROP INDEX IF EXISTS "payload_locked_documents_rels_event_seo_id_idx";
  DROP INDEX IF EXISTS "pages_slug_idx";
  DROP INDEX IF EXISTS "competition_categories_slug_idx";
  CREATE UNIQUE INDEX "pages_slug_idx" ON "pages" USING btree ("slug");
  CREATE UNIQUE INDEX "competition_categories_slug_idx" ON "competition_categories" USING btree ("slug");
  ALTER TABLE "pages" DROP COLUMN "tenant_id";
  ALTER TABLE "_pages_v" DROP COLUMN "version_tenant_id";
  ALTER TABLE "participants" DROP COLUMN "tenant_id";
  ALTER TABLE "competition_categories" DROP COLUMN "tenant_id";
  ALTER TABLE "competition_items" DROP COLUMN "tenant_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "events_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "event_settings_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "event_seo_id";
  DROP TYPE "public"."enum_event_settings_social_links_platform";
  DROP TYPE "public"."enum_event_settings_fest_status";
  DROP TYPE "public"."enum_event_seo_robots";
  DROP TYPE "public"."enum_event_seo_twitter_card";`)
}

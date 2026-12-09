CREATE TABLE "dose_products" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_year_id" text NOT NULL,
	"name" text NOT NULL,
	"unit" text DEFAULT 'g' NOT NULL,
	"step" double precision DEFAULT 0.1 NOT NULL,
	"psilocybin_mg" double precision NOT NULL,
	"psilocin_mg" double precision DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "doses" (
	"year" integer NOT NULL,
	"member_id" text NOT NULL,
	"product_id" text,
	"product_name" text,
	"unit" text,
	"amount" double precision,
	"tpe_mg" double precision NOT NULL,
	"updated_by_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "doses_year_member_id_pk" PRIMARY KEY("year","member_id")
);
--> statement-breakpoint
CREATE TABLE "supply_bringing" (
	"trip_year_id" text NOT NULL,
	"item_id" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supply_bringing_trip_year_id_item_id_pk" PRIMARY KEY("trip_year_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "supply_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"unit" text,
	"position" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supply_items" (
	"id" text PRIMARY KEY NOT NULL,
	"member_id" text NOT NULL,
	"category_id" text NOT NULL,
	"name" text NOT NULL,
	"default_quantity" integer DEFAULT 1 NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supply_needs" (
	"trip_year_id" text NOT NULL,
	"category_id" text NOT NULL,
	"needed" integer,
	"note" text,
	CONSTRAINT "supply_needs_trip_year_id_category_id_pk" PRIMARY KEY("trip_year_id","category_id")
);
--> statement-breakpoint
ALTER TABLE "dose_products" ADD CONSTRAINT "dose_products_trip_year_id_trip_years_id_fk" FOREIGN KEY ("trip_year_id") REFERENCES "public"."trip_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doses" ADD CONSTRAINT "doses_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doses" ADD CONSTRAINT "doses_product_id_dose_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."dose_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doses" ADD CONSTRAINT "doses_updated_by_id_members_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supply_bringing" ADD CONSTRAINT "supply_bringing_trip_year_id_trip_years_id_fk" FOREIGN KEY ("trip_year_id") REFERENCES "public"."trip_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supply_bringing" ADD CONSTRAINT "supply_bringing_item_id_supply_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."supply_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supply_items" ADD CONSTRAINT "supply_items_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supply_items" ADD CONSTRAINT "supply_items_category_id_supply_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."supply_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supply_needs" ADD CONSTRAINT "supply_needs_trip_year_id_trip_years_id_fk" FOREIGN KEY ("trip_year_id") REFERENCES "public"."trip_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supply_needs" ADD CONSTRAINT "supply_needs_category_id_supply_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."supply_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "supply_categories_kind_name_idx" ON "supply_categories" USING btree ("kind","name");--> statement-breakpoint
CREATE INDEX "supply_items_member_idx" ON "supply_items" USING btree ("member_id");--> statement-breakpoint
INSERT INTO "supply_categories" ("id", "kind", "name", "position") VALUES
  (gen_random_uuid()::text, 'gear', 'Water Filter', 0),
  (gen_random_uuid()::text, 'gear', 'Stove', 1),
  (gen_random_uuid()::text, 'gear', 'Fuel Can', 2),
  (gen_random_uuid()::text, 'gear', 'Table', 3),
  (gen_random_uuid()::text, 'gear', 'Cookware', 4),
  (gen_random_uuid()::text, 'gear', 'Games', 5),
  (gen_random_uuid()::text, 'gear', 'Bear Can', 6),
  (gen_random_uuid()::text, 'food', 'Salami', 0),
  (gen_random_uuid()::text, 'food', 'Cheese', 1);

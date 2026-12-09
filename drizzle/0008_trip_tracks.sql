CREATE TABLE "trip_tracks" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_year_id" text NOT NULL,
	"name" text NOT NULL,
	"data" jsonb NOT NULL,
	"created_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trip_tracks" ADD CONSTRAINT "trip_tracks_trip_year_id_trip_years_id_fk" FOREIGN KEY ("trip_year_id") REFERENCES "public"."trip_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_tracks" ADD CONSTRAINT "trip_tracks_created_by_id_members_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trip_tracks_trip_idx" ON "trip_tracks" USING btree ("trip_year_id");
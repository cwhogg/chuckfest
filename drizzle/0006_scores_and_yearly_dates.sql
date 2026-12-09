CREATE TABLE "past_trip_day_hikes" (
	"id" text PRIMARY KEY NOT NULL,
	"past_trip_id" text NOT NULL,
	"name" text NOT NULL,
	"miles" double precision,
	"gain_ft" integer,
	"high_point_ft" integer,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "blackout_dates" ADD COLUMN "yearly" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "past_trip_day_hikes" ADD CONSTRAINT "past_trip_day_hikes_past_trip_id_past_trips_id_fk" FOREIGN KEY ("past_trip_id") REFERENCES "public"."past_trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "past_trip_day_hikes_trip_idx" ON "past_trip_day_hikes" USING btree ("past_trip_id");--> statement-breakpoint
INSERT INTO "past_trip_day_hikes" ("id", "past_trip_id", "name", "miles", "gain_ft", "position")
SELECT gen_random_uuid()::text, "id", "day_hike_name", "day_hike_miles", "day_hike_gain_ft", 0
FROM "past_trips" WHERE "day_hike_name" IS NOT NULL;

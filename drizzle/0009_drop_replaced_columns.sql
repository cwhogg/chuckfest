DROP TABLE "gear_claims" CASCADE;--> statement-breakpoint
DROP TABLE "gear_items" CASCADE;--> statement-breakpoint
ALTER TABLE "past_trips" DROP COLUMN "difficulty_rating";--> statement-breakpoint
ALTER TABLE "past_trips" DROP COLUMN "day_hike_name";--> statement-breakpoint
ALTER TABLE "past_trips" DROP COLUMN "day_hike_miles";--> statement-breakpoint
ALTER TABLE "past_trips" DROP COLUMN "day_hike_gain_ft";
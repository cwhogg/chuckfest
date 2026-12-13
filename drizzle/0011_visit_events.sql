CREATE TABLE "events" (
	"id" text PRIMARY KEY NOT NULL,
	"member_id" text NOT NULL,
	"kind" text NOT NULL,
	"path" text NOT NULL,
	"label" text,
	"device" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_member_time_idx" ON "events" USING btree ("member_id","created_at");--> statement-breakpoint
CREATE INDEX "events_time_idx" ON "events" USING btree ("created_at");
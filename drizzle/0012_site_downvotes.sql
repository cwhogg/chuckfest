CREATE TABLE "site_downvotes" (
	"trip_year_id" text NOT NULL,
	"member_id" text NOT NULL,
	"site_id" text NOT NULL,
	"note" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_downvotes_trip_year_id_member_id_site_id_pk" PRIMARY KEY("trip_year_id","member_id","site_id")
);
--> statement-breakpoint
ALTER TABLE "site_downvotes" ADD CONSTRAINT "site_downvotes_trip_year_id_trip_years_id_fk" FOREIGN KEY ("trip_year_id") REFERENCES "public"."trip_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_downvotes" ADD CONSTRAINT "site_downvotes_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_downvotes" ADD CONSTRAINT "site_downvotes_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;
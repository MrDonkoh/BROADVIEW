ALTER TABLE "branding_settings" ADD COLUMN "max_client_exposure_ghs" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN "office_reviewed_by_id" text;--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN "office_reviewed_at" timestamp with time zone;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "loans" ADD CONSTRAINT "loans_office_reviewed_by_id_users_id_fk" FOREIGN KEY ("office_reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

CREATE TYPE "public"."pending_signup_status" AS ENUM('awaiting_payment', 'confirmed', 'rejected');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pending_signups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"org_name" text NOT NULL,
	"owner_email" text NOT NULL,
	"plan_code" text NOT NULL,
	"reference" text NOT NULL,
	"owner_username" text NOT NULL,
	"owner_temporary_password" text NOT NULL,
	"status" "pending_signup_status" DEFAULT 'awaiting_payment' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	CONSTRAINT "pending_signups_slug_unique" UNIQUE("slug"),
	CONSTRAINT "pending_signups_reference_unique" UNIQUE("reference")
);

CREATE TABLE IF NOT EXISTS "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text,
	"action_type" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "branding_settings" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"company_display_name" text NOT NULL,
	"logo_url" text,
	"primary_color" text DEFAULT '#1f4e3d' NOT NULL,
	"currency_code" text DEFAULT 'GHS' NOT NULL,
	"receipt_number_prefix" text DEFAULT 'TXN' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "clients" (
	"id" text PRIMARY KEY NOT NULL,
	"client_code" text NOT NULL,
	"full_name" text NOT NULL,
	"ghana_card_number_masked" text,
	"phone" text NOT NULL,
	"trade_sector" text,
	"group_id" text,
	"office_id" text NOT NULL,
	"office_name" text,
	"assigned_officer_id" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clients_client_code_unique" UNIQUE("client_code")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "collections" (
	"id" text PRIMARY KEY NOT NULL,
	"collection_reference" text NOT NULL,
	"loan_id" text NOT NULL,
	"client_id" text NOT NULL,
	"office_id" text NOT NULL,
	"amount_ghs" numeric(14, 2) NOT NULL,
	"payment_channel" text NOT NULL,
	"recorded_by_id" text NOT NULL,
	"collected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'POSTED' NOT NULL,
	CONSTRAINT "collections_collection_reference_unique" UNIQUE("collection_reference")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "groups" (
	"id" text PRIMARY KEY NOT NULL,
	"group_code" text NOT NULL,
	"group_name" text NOT NULL,
	"office_id" text NOT NULL,
	"leader_client_id" text,
	"member_count" integer DEFAULT 0 NOT NULL,
	"meeting_day" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "groups_group_code_unique" UNIQUE("group_code")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "loan_products" (
	"id" text PRIMARY KEY NOT NULL,
	"product_code" text NOT NULL,
	"product_name" text NOT NULL,
	"category" text NOT NULL,
	"min_amount_ghs" numeric(14, 2) NOT NULL,
	"max_amount_ghs" numeric(14, 2) NOT NULL,
	"default_interest_rate_pct" numeric(6, 3) NOT NULL,
	"max_tenure_months" integer NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	CONSTRAINT "loan_products_product_code_unique" UNIQUE("product_code")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "loans" (
	"id" text PRIMARY KEY NOT NULL,
	"loan_reference" text NOT NULL,
	"client_id" text NOT NULL,
	"product_id" text NOT NULL,
	"office_id" text NOT NULL,
	"principal_amount_ghs" numeric(14, 2) NOT NULL,
	"outstanding_balance_ghs" numeric(14, 2) NOT NULL,
	"interest_rate_annual_pct" numeric(6, 3) NOT NULL,
	"tenure_months" integer NOT NULL,
	"status" text DEFAULT 'PENDING_APPROVAL' NOT NULL,
	"disbursed_at" timestamp with time zone,
	"maturity_date" timestamp with time zone,
	CONSTRAINT "loans_loan_reference_unique" UNIQUE("loan_reference")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "offices" (
	"id" text PRIMARY KEY NOT NULL,
	"office_name" text NOT NULL,
	"office_type" text NOT NULL,
	"office_code" text NOT NULL,
	"location" text NOT NULL,
	"parent_office_id" text,
	"office_administrator_id" text,
	"office_administrator_name" text,
	"office_status" text DEFAULT 'ACTIVE' NOT NULL,
	"contact_phone" text,
	"display_order" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"receipt_number" text NOT NULL,
	"collection_id" text NOT NULL,
	"office_id" text NOT NULL,
	"client_id" text NOT NULL,
	"amount_ghs" numeric(14, 2) NOT NULL,
	"issued_by_id" text NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipts_receipt_number_unique" UNIQUE("receipt_number")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "repayment_schedules" (
	"id" text PRIMARY KEY NOT NULL,
	"loan_id" text NOT NULL,
	"installment_number" integer NOT NULL,
	"due_date" timestamp with time zone NOT NULL,
	"principal_due_ghs" numeric(14, 2) NOT NULL,
	"interest_due_ghs" numeric(14, 2) NOT NULL,
	"total_due_ghs" numeric(14, 2) NOT NULL,
	"amount_paid_ghs" numeric(14, 2) DEFAULT '0' NOT NULL,
	"status" text DEFAULT 'UPCOMING' NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "users" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"full_name" text NOT NULL,
	"employee_id" text NOT NULL,
	"office_id" text,
	"office_name" text,
	"position" text,
	"role" text NOT NULL,
	"custom_role_id" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"is_regional_authorizer" boolean DEFAULT false NOT NULL,
	"authorizer_slot" integer,
	"authorizer_title" text,
	"must_change_password" boolean DEFAULT true NOT NULL,
	"password_changed_at" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "clients" ADD CONSTRAINT "clients_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "clients" ADD CONSTRAINT "clients_office_id_offices_id_fk" FOREIGN KEY ("office_id") REFERENCES "public"."offices"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "clients" ADD CONSTRAINT "clients_assigned_officer_id_users_id_fk" FOREIGN KEY ("assigned_officer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "collections" ADD CONSTRAINT "collections_loan_id_loans_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loans"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "collections" ADD CONSTRAINT "collections_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "collections" ADD CONSTRAINT "collections_office_id_offices_id_fk" FOREIGN KEY ("office_id") REFERENCES "public"."offices"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "collections" ADD CONSTRAINT "collections_recorded_by_id_users_id_fk" FOREIGN KEY ("recorded_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "groups" ADD CONSTRAINT "groups_office_id_offices_id_fk" FOREIGN KEY ("office_id") REFERENCES "public"."offices"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "loans" ADD CONSTRAINT "loans_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "loans" ADD CONSTRAINT "loans_product_id_loan_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."loan_products"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "loans" ADD CONSTRAINT "loans_office_id_offices_id_fk" FOREIGN KEY ("office_id") REFERENCES "public"."offices"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "receipts" ADD CONSTRAINT "receipts_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "receipts" ADD CONSTRAINT "receipts_office_id_offices_id_fk" FOREIGN KEY ("office_id") REFERENCES "public"."offices"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "receipts" ADD CONSTRAINT "receipts_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "receipts" ADD CONSTRAINT "receipts_issued_by_id_users_id_fk" FOREIGN KEY ("issued_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "repayment_schedules" ADD CONSTRAINT "repayment_schedules_loan_id_loans_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loans"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "users" ADD CONSTRAINT "users_office_id_offices_id_fk" FOREIGN KEY ("office_id") REFERENCES "public"."offices"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

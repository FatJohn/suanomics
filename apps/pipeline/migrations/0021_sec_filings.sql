CREATE TABLE "sec_filings" (
	"id" serial PRIMARY KEY NOT NULL,
	"cik" text NOT NULL,
	"company_name" text NOT NULL,
	"accession_number" text NOT NULL,
	"form" text NOT NULL,
	"items" jsonb NOT NULL,
	"filing_date" date NOT NULL,
	"accepted_at" timestamp with time zone NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sec_filings_accession_number_unique" UNIQUE("accession_number")
);
--> statement-breakpoint
CREATE INDEX "idx_sec_filings_accepted_at" ON "sec_filings" USING btree ("accepted_at" DESC NULLS LAST);